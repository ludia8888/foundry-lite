"""SQL Studio reads a complete committed view before pagination and re-authorizes every download."""

from __future__ import annotations

import csv
import io
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.domain.context import demo_admin_context
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.repositories.runtime_repository import SqlAlchemyRuntimeRepository
from foundry_lite_api import runtime
from foundry_lite_api.main import app
from sqlalchemy import select
from sqlalchemy.engine import Connection

from tests.conftest import prepare_indexed_demo

PATH = "/api/sql/query"
DOWNLOAD = "/api/sql/download"
PERMISSIONS = "/api/sql/permissions"
USER = {"X-Tenant-ID": "tenant-demo", "X-User-ID": "preview-user", "X-Roles": "viewer"}
ENGINEER = {"X-Roles": "data_engineer"}
APPROVED = {**ENGINEER, "Idempotency-Key": "sql-download-sheet"}
REF = "clean.orders"


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch, foundry: FoundryLite) -> TestClient:
    monkeypatch.setattr(runtime, "foundry", foundry)
    prepare_indexed_demo(foundry)
    return TestClient(app, headers=USER)


@pytest.fixture
def large(foundry: FoundryLite, tmp_path: Path) -> str:
    path = tmp_path / "orders.csv"
    path.write_text("row_number_id,unit\n" + "".join(f"{i},{i}\n" for i in range(12_500)), encoding="utf8")
    foundry.datasets.ensure("raw.lots", ctx=demo_admin_context(), primary_key=["row_number_id"])
    foundry.datasets.upload_csv("raw.lots", path, ctx=demo_admin_context())
    return "raw.lots"


def run(client: TestClient, sql: str, headers: dict[str, str] = ENGINEER, **options: Any) -> dict:
    result = client.post(PATH, json={"sql": sql, **options}, headers=headers)
    assert result.status_code == 200, result.text
    return result.json()


def export_payload(client: TestClient, sql: str, *, limit: int = 1000, headers: dict[str, str] = ENGINEER) -> dict:
    result = run(client, sql, headers, limit=limit)
    versions = {item["datasetRef"]: item["versionId"] for item in result["inputs"]}
    return {"sql": sql, "versions": versions, "limit": limit, "expectedChecksum": result["checksum"]}


def test_default_counts_every_authorized_row_and_explicit_sampling_is_separate(client: TestClient, large: str) -> None:
    sql = "SELECT count(*) AS n, sum(unit) AS total FROM " + large
    full = run(client, sql, USER, limit=1)
    assert full["rows"] == [{"n": 12500, "total": sum(range(12_500))}]
    assert full["inputs"][0]["sampledRows"] == full["inputs"][0]["rowCount"] == 12500
    assert full["sampleRows"] is None and full["hasMore"] is False
    sample = run(client, sql, USER, sampleRows=1000)
    assert sample["rows"] == [{"n": 1000, "total": sum(range(1000))}]
    assert sample["inputs"][0]["sampledRows"] == 1000
    assert full["checksum"] != sample["checksum"]


def test_limits_apply_after_sorting_and_depend_on_the_actor(client: TestClient, large: str) -> None:
    ordered = "SELECT unit FROM " + large + " ORDER BY unit DESC"
    first = run(client, ordered, USER)
    assert first["hasMore"] and len(first["rows"]) == 1000 and first["rows"][0] == {"unit": 12499}
    assert client.post(PATH, json={"sql": ordered, "limit": 1001}).status_code == 403
    extended = run(client, ordered, limit=10_000)
    assert extended["hasMore"] and len(extended["rows"]) == 10000 and extended["rows"][-1] == {"unit": 2500}
    assert client.post(PATH, json={"sql": ordered, "limit": 10_001}, headers=ENGINEER).status_code == 422
    assert client.post(PATH, json={"sql": ordered, "sampleRows": 0}, headers=ENGINEER).status_code == 422


def test_download_permission_is_independent_from_query_and_masking(client: TestClient) -> None:
    viewer = client.get(PERMISSIONS).json()
    assert viewer["canPreview"] and viewer["maxRows"] == 1000
    assert not viewer["canQuery"] and not viewer["canDownload"] and not viewer["canSaveWorksheets"]
    ops = client.get(PERMISSIONS, headers={"X-Roles": "ops_manager"}).json()
    assert ops["canQuery"] and not ops["canDownload"] and ops["maxRows"] == 10_000


def test_unauthorized_download_and_role_changes_cannot_reveal_values(client: TestClient) -> None:
    sql = "SELECT margin AS copy FROM clean.orders ORDER BY order_id"
    payload = export_payload(client, sql)
    assert client.post(DOWNLOAD, json=payload, headers=ENGINEER).status_code == 422
    for restricted in ("ops_manager", "viewer", "connector_ingest"):
        assert client.post(DOWNLOAD, json=payload, headers={**APPROVED, "X-Roles": restricted}).status_code == 403
    result = client.post(DOWNLOAD, json=payload, headers=APPROVED)
    assert result.status_code == 200, result.text
    assert result.json()["csv"].count("***MASKED***") == 3
    assert client.post(DOWNLOAD, json=payload, headers={**APPROVED, "X-Roles": "viewer"}).status_code == 403
    assert client.post(DOWNLOAD, json=payload, headers={**APPROVED, "X-Roles": "finance"}).status_code == 409
    assert client.post(DOWNLOAD, json=payload, headers={**APPROVED, "X-Tenant-ID": "other"}).status_code == 404


def test_export_rechecks_pins_and_exact_result_before_recording(client: TestClient, foundry: FoundryLite) -> None:
    sql = "SELECT order_id, amount FROM clean.orders ORDER BY order_id"
    payload = export_payload(client, sql)
    changes: tuple[dict[str, object], ...] = (
        {"versions": {}},
        {"sql": sql + " DESC"},
        {"expectedChecksum": "b" * 64},
        {"limit": 1},
    )
    for changed in changes:
        assert client.post(DOWNLOAD, json={**payload, **changed}, headers=APPROVED).status_code == 409
    assert client.post(DOWNLOAD, json={**payload, "versions": {REF: "missing"}}, headers=APPROVED).status_code == 404
    foundry.transforms.run("clean_orders", ctx=demo_admin_context())
    first = client.post(DOWNLOAD, json=payload, headers=APPROVED)
    assert first.status_code == 200 and first.json()["rowCount"] == 3
    new = export_payload(client, sql)
    assert new["versions"] != payload["versions"]
    assert client.post(DOWNLOAD, json=new, headers=APPROVED).status_code == 409
    assert client.post(DOWNLOAD, json=payload, headers=APPROVED).json() == first.json()


def test_export_only_downloads_displayed_rows_and_quotes_spreadsheet_content(client: TestClient, large: str) -> None:
    sql = """SELECT unit, '=1+1' AS "+formula", '  @unsafe' AS label, 'comma,quote"' AS punctuation,
        -1 AS negative FROM raw.lots ORDER BY unit DESC"""
    for limit in (3, 10000):
        payload = export_payload(client, sql, limit=limit)
        result = client.post(DOWNLOAD, json=payload, headers={**APPROVED, "Idempotency-Key": str(limit)})
        assert result.status_code == 200, result.text
        parsed = list(csv.reader(io.StringIO(result.json()["csv"])))
        assert len(parsed) - 1 == result.json()["rowCount"] == min(limit, 1000)
        assert parsed[0][1] == "'+formula"
        assert parsed[1] == ["12499", "'=1+1", "'  @unsafe", 'comma,quote"', "-1"]
        assert parsed[-1][0] == str(12500 - min(limit, 1000))


def test_no_csv_without_atomic_proof_and_no_values_in_download_receipts(
    client: TestClient, foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch
) -> None:
    secret = "private-formula-literal"
    sql = f"SELECT '{secret}' AS test, region FROM clean.orders ORDER BY region"
    payload = export_payload(client, sql)
    with monkeypatch.context() as patch:
        patch.setattr(SqlAlchemyRuntimeRepository, "insert_outbox_event", lambda *args, **kw: False)
        denied = client.post(DOWNLOAD, json=payload, headers=APPROVED)
        assert denied.status_code == 409 and secret not in denied.text
    with ThreadPoolExecutor(max_workers=2) as pool:
        attempts = list(pool.map(lambda _: client.post(DOWNLOAD, json=payload, headers=APPROVED), range(2)))
    assert all(item.status_code == 200 and secret in item.json()["csv"] for item in attempts)
    with foundry.engine.begin() as conn:
        assert isinstance(conn, Connection)
        for table in (db.audit_events, db.outbox_events):
            proof = conn.execute(select(table).where(table.c.event_type == "sql.preview.downloaded")).mappings().all()
            assert len(proof) == 1 and secret not in str(proof) and sql not in str(proof)
        receipts = (
            conn.execute(
                select(db.resource_idempotency_records).where(
                    db.resource_idempotency_records.c.scope == "sql.preview.download"
                )
            )
            .mappings()
            .all()
        )
        assert len(receipts) == 1 and secret not in str(receipts) and sql not in str(receipts)
