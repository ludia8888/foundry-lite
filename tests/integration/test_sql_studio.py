"""SQL Studio resolves physical tables and queries projected, masked inputs under the viewer's own policy."""

from __future__ import annotations

from dataclasses import replace

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.domain.context import demo_admin_context
from foundry_lite.domain.errors import PermissionDenied
from foundry_lite_api import runtime
from foundry_lite_api.main import app

from tests.conftest import prepare_indexed_demo

PATH = "/api/sql/query"
HEADERS = {"X-Tenant-ID": "tenant-demo", "X-User-ID": "analyst", "X-Roles": "viewer"}
QUERY = "SELECT order_id, amount FROM clean.orders ORDER BY order_id"
REF = "clean.orders"


@pytest.fixture
def browser(monkeypatch: pytest.MonkeyPatch, foundry: FoundryLite) -> TestClient:
    monkeypatch.setattr(runtime, "foundry", foundry)
    prepare_indexed_demo(foundry)
    return TestClient(app, headers=HEADERS)


def test_named_inputs_join_and_replay_a_pinned_version_without_writing(
    browser: TestClient, foundry: FoundryLite
) -> None:
    sql = """
        WITH first_input AS (SELECT order_id, amount FROM "clean"."orders")
        SELECT a.order_id, a.amount, b.region FROM first_input a
        JOIN raw.erp_orders b ON a.order_id = b.order_id
        ORDER BY a.order_id
    """
    before = browser.get("/api/datasets").json()
    payload = {"sql": sql, "sampleRows": 3, "limit": 1}
    result = browser.post(PATH, json=payload, headers={"X-Roles": "data_engineer"})
    assert result.status_code == 200, result.text
    page = result.json()
    assert page["hasMore"] and len(page["rows"]) == 1
    assert page["rows"][0]["order_id"] == "O-1001"
    pinned = {item["datasetRef"]: item["versionId"] for item in page["inputs"]}
    assert set(pinned) == {REF, "raw.erp_orders"}
    assert all(item["sampledRows"] == 3 for item in page["inputs"])
    assert before == browser.get("/api/datasets").json()
    foundry.transforms.run("clean_orders", ctx=demo_admin_context())
    replay = browser.post(PATH, json={**payload, "versions": pinned}, headers={"X-Roles": "data_engineer"})
    assert replay.json()["inputs"] == page["inputs"] and replay.json()["rows"] == page["rows"]
    assert browser.post(PATH, json={"sql": QUERY}).json()["inputs"][0]["versionId"] != pinned[REF]


def test_worksheet_reader_sees_masked_inputs_even_after_aliasing_or_filtering(browser: TestClient) -> None:
    sql = "SELECT margin AS cost FROM clean.orders WHERE margin = '***MASKED***'"
    result = browser.post(PATH, json={"sql": sql})
    assert result.status_code == 200, result.text
    assert {r["cost"] for r in result.json()["rows"]} == {"***MASKED***"}
    finance = browser.post(
        PATH, json={"sql": "SELECT margin AS cost FROM clean.orders"}, headers={"X-Roles": "finance"}
    )
    assert finance.status_code == 200
    assert any(isinstance(r["cost"], (float, int)) for r in finance.json()["rows"])
    assert browser.post("/api/transforms/sql/preview", json={"sql": "SELECT 1", "inputs": {}}).status_code == 403


def test_read_requires_user_tenant_role_and_version_scope(browser: TestClient, foundry: FoundryLite) -> None:
    for role in ("connector_ingest", "unknown"):
        assert browser.post(PATH, headers={"X-Roles": role}, json={"sql": QUERY}).status_code == 403
    assert browser.post(PATH, headers={"X-Tenant-ID": "other"}, json={"sql": QUERY}).status_code == 404
    assert browser.post(PATH, json={"sql": QUERY, "versions": {REF: "gone"}}).status_code == 404
    # The worksheet can also pin tables used by other statements. An unused pin must not read them.
    one = browser.post(PATH, json={"sql": "SELECT 1 AS n", "versions": {"other.hidden": "gone"}})
    assert one.status_code == 200 and one.json()["inputs"] == []
    with pytest.raises(PermissionDenied):
        foundry.transforms.query_datasets(QUERY, ctx=replace(demo_admin_context(), application_id="client"))
    for invalid in ({"sampleRows": 1001}, {"limit": 0}, {"inputs": {"foo": REF}}):
        assert browser.post(PATH, json={"sql": QUERY, **invalid}).status_code == 422


def test_query_errors_omit_literals_and_leave_data_available_for_retry(browser: TestClient) -> None:
    for sql in (
        "SELECT 'private-test-value' FROM clean.orders; DELETE FROM clean.orders",
        "SELECT * FROM read_csv('private-test-value')",
        "SELECT nonexistent, 'private-test-value' FROM clean.orders",
        "DROP TABLE clean.orders",
        "SELECT * FROM {{ input('clean.orders') }}",
        "WITH RECURSIVE x(i) AS (SELECT 1) SELECT * FROM x",
    ):
        failure = browser.post(PATH, json={"sql": sql})
        assert failure.status_code in (400, 422), failure.text
        assert "private-test-value" not in failure.text
        assert failure.headers.get("X-Request-ID")
    assert browser.post(PATH, json={"sql": QUERY}).status_code == 200
