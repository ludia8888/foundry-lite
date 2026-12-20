"""Product reads, sampled SQL, build history and lost-update protection for Code Repositories."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.domain.context import demo_admin_context
from foundry_lite.domain.errors import PermissionDenied
from foundry_lite_api import runtime
from foundry_lite_api.main import app

from tests.conftest import DEMO_ROOT, prepare_indexed_demo

BASE = "/api/transforms"
HEADERS = {"X-Tenant-ID": "tenant-demo", "X-User-ID": "editor", "X-Roles": "data_engineer,finance"}
REF = "clean.orders"
SQL = "SELECT order_id, amount FROM {{input('clean.orders')}} ORDER BY order_id"
PAYLOAD = {"sql": SQL, "inputs": {"orders": REF}}
CREATE = {**PAYLOAD, "apiName": "sample_orders", "outputDatasetRef": "reports.orders", "expectedRevision": "absent"}


@pytest.fixture
def browser(monkeypatch: pytest.MonkeyPatch, foundry: FoundryLite) -> TestClient:
    monkeypatch.setattr(runtime, "foundry", foundry)
    prepare_indexed_demo(foundry)
    return TestClient(app, headers=HEADERS)


def test_workspace_opens_the_existing_source_and_verified_build_history(
    browser: TestClient, foundry: FoundryLite
) -> None:
    source = browser.get(BASE + "/clean_orders/source")
    assert source.status_code == 200, source.text
    current = source.json()
    assert "entrypoint" not in source.text and "manifest_uri" not in source.text
    assert current["sql"] == (DEMO_ROOT / "transforms" / "clean_orders.sql").read_text()
    assert current["outputDatasetRef"] == "clean.orders"
    assert set(current["inputs"].values()) == {"raw.erp_orders"}
    first = current["history"][0]
    assert first["revision"] == current["revision"]
    assert first["status"] == "SUCCESS"
    assert first["outputVersionId"]
    assert current["runId"] is None
    selected = browser.get(BASE + "/clean_orders/source", params={"runId": first["runId"]}).json()
    assert selected["runId"] == first["runId"] and selected["sql"] == current["sql"]
    assert browser.get(BASE + "/customer_risk/source", params={"runId": first["runId"]}).status_code == 404
    assert browser.get(BASE + "/clean_orders/source", headers={"X-Tenant-ID": "other"}).status_code == 404
    for role in ("viewer", "data_engineer"):
        denied = browser.get(BASE + "/clean_orders/source", headers={"X-Roles": role})
        assert denied.status_code == 403 and "margin" not in denied.text
    with pytest.raises(PermissionDenied):
        foundry.transforms.get_sql_file("clean_orders", ctx=replace(demo_admin_context(), application_id="app"))


def test_preview_does_not_register_run_or_publish_and_pins_the_actual_input(
    browser: TestClient, foundry: FoundryLite
) -> None:
    before = browser.get(BASE + "/scheduler/due").json()
    versions = browser.get("/api/datasets").json()
    preview = browser.post(BASE + "/sql/preview", json={**PAYLOAD, "sampleRows": 3, "limit": 1})
    assert preview.status_code == 200, preview.text
    data = preview.json()
    assert data["hasMore"] and len(data["rows"]) == 1 and data["rows"][0]["order_id"] == "O-1001"
    sample = data["inputs"][0]
    assert sample["datasetRef"] == REF and sample["sampledRows"] == 3
    assert [c["name"] for c in data["columns"]] == ["order_id", "amount"]
    after = browser.get(BASE + "/scheduler/due").json()
    assert (before["due"], before["skipped"]) == (after["due"], after["skipped"])
    assert versions == browser.get("/api/datasets").json()
    foundry.transforms.run("clean_orders", ctx=demo_admin_context())
    fresh = browser.post(BASE + "/sql/preview", json=PAYLOAD).json()
    assert fresh["inputs"][0]["versionId"] != sample["versionId"]
    previous = browser.post(BASE + "/sql/preview", json={**PAYLOAD, "versions": {REF: sample["versionId"]}})
    assert previous.json()["inputs"][0]["versionId"] == sample["versionId"]


def test_preview_masking_applies_before_sql_renames_values_and_errors_are_safe(browser: TestClient) -> None:
    masked = browser.post(
        BASE + "/sql/preview",
        json={**PAYLOAD, "sql": SQL.replace("order_id, amount", "order_id, margin AS renamed")},
        headers={"X-Roles": "data_engineer"},
    )
    assert masked.status_code == 200, masked.text
    assert {row["renamed"] for row in masked.json()["rows"]} == {"***MASKED***"}
    assert browser.post(BASE + "/sql/preview", headers={"X-Roles": "viewer"}, json=PAYLOAD).status_code == 403
    assert browser.post(BASE + "/sql/preview", headers={"X-Tenant-ID": "other"}, json=PAYLOAD).status_code == 404
    assert browser.post(BASE + "/sql/preview", json={**PAYLOAD, "sampleRows": 1001}).status_code == 422
    assert browser.post(BASE + "/sql/preview", json={**PAYLOAD, "versions": {REF: "missing"}}).status_code == 404
    for query in (
        "SELECT nonexistent FROM {{ input('clean.orders') }}",
        "select * from read_parquet('private-file')",
        "select * from {{ input('other.unknown') }}",
    ):
        error = browser.post(BASE + "/sql/preview", json={**PAYLOAD, "sql": query})
        assert error.status_code in (400, 422), error.text
        assert "private-file" not in error.text and "VALIDATION_FAILED" in error.text
        assert error.headers.get("X-Request-ID")


def test_stale_writes_and_later_run_do_not_silently_replace_source(browser: TestClient) -> None:
    created = browser.post(BASE + "/sql", json=CREATE)
    assert created.status_code == 200, created.text
    revision = created.json()["revision"]
    initial = browser.post(BASE + "/sample_orders/run", params={"expectedRevision": revision})
    assert initial.status_code == 200, initial.text
    assert browser.post(BASE + "/sql", json=CREATE).status_code == 409
    update = browser.post(BASE + "/sql", json={**CREATE, "expectedRevision": revision, "sql": SQL + " limit 1"})
    assert update.status_code == 200, update.text
    next_revision = update.json()["revision"]
    assert next_revision != revision
    late = browser.post(
        BASE + "/sql",
        json={**CREATE, "expectedRevision": revision, "sql": "select 2", "outputDatasetRef": "stale.sideeffect"},
    )
    assert late.status_code == 409
    assert "sideeffect" not in browser.get("/api/datasets").text
    assert browser.post(BASE + "/sample_orders/run", params={"expectedRevision": revision}).status_code == 409
    active = browser.get(BASE + "/sample_orders/source").json()
    assert active["revision"] == next_revision and active["sql"] == SQL + " limit 1"
    assert active["inputs"] == PAYLOAD["inputs"]
    assert len(active["history"]) == 1
    snapshot = browser.get(BASE + "/sample_orders/source", params={"runId": active["history"][0]["runId"]}).json()
    assert snapshot["revision"] == revision and snapshot["sql"] == SQL and snapshot["currentRevision"] == next_revision
    built = browser.post(BASE + "/sample_orders/run", params={"expectedRevision": next_revision})
    assert built.json()["row_count"] == 1


def test_only_one_concurrent_editor_can_publish_a_change(browser: TestClient) -> None:
    revision = browser.post(BASE + "/sql", json=CREATE).json()["revision"]

    def change(limit: int) -> tuple[int, str]:
        sql = SQL + f" limit {limit}"
        response = browser.post(BASE + "/sql", json={**CREATE, "sql": sql, "expectedRevision": revision})
        return response.status_code, sql

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = sorted(pool.map(change, [1, 2]))
    assert [result[0] for result in results] == [200, 409]
    assert browser.get(BASE + "/sample_orders/source").json()["sql"] == results[0][1]
