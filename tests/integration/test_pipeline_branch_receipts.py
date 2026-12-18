"""Browser-facing Pipeline Builder graph saves, replay protection and atomic evidence."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from typing import Any

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.repositories.runtime_repository import SqlAlchemyRuntimeRepository
from foundry_lite_api import runtime
from foundry_lite_api.main import app
from sqlalchemy import select

BASE = "/api/pipelines/branches"
AUTHOR = {"X-Tenant-ID": "tenant-demo", "X-User-ID": "pipeline-author", "X-Roles": "data_engineer"}
CREATE = {"pipelineId": "check_orders", "name": "review-orders"}


@pytest.fixture
def api(foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setattr(runtime, "foundry", foundry)
    return TestClient(app, headers=AUTHOR)


def _post(
    api: TestClient,
    path: str,
    payload: dict[str, Any],
    key: str,
    *,
    status: int = 200,
    headers: dict[str, str] | None = None,
) -> dict[str, Any]:
    response = api.post(path, json=payload, headers={"Idempotency-Key": key, **(headers or {})})
    assert response.status_code == status, response.text
    return response.json()


def _edit(branch: dict[str, Any], dataset: str = "raw.orders") -> dict[str, Any]:
    return {
        "expectedFingerprint": branch["graphFingerprint"],
        "graph": {
            "nodes": [
                {
                    "id": "orders_input",
                    "type": "dataset",
                    "config": {
                        "datasetRef": dataset,
                        "schema": [{"name": "amount", "type": "double", "nullable": True}],
                    },
                }
            ],
            "edges": [],
        },
    }


def _evidence(foundry: FoundryLite, event: str, count: int) -> None:
    with foundry.engine.begin() as conn:
        for table in (db.audit_events, db.outbox_events):
            records = (
                conn.execute(select(table).where(table.c.event_type == "pipeline.branch." + event)).mappings().all()
            )
            assert len(records) == count
            assert "raw.orders" not in str(records)
            assert "retry-save" not in str(records)


def test_pipeline_receipts_are_actor_and_content_bound_and_recheck_write_access(
    api: TestClient, foundry: FoundryLite
) -> None:
    branch = _post(api, BASE, CREATE, "create")
    assert _post(api, BASE, CREATE, "create") == branch
    _post(api, BASE, {**CREATE, "name": "different"}, "create", status=409)
    _post(api, BASE, CREATE, "create", status=409, headers={"X-User-ID": "another-author"})
    _evidence(foundry, "created", 1)
    path = BASE + "/" + branch["id"] + "/graph"
    payload = _edit(branch)
    saved = _post(api, path, payload, "retry-save")
    assert _post(api, path, payload, "retry-save") == saved
    _post(api, path, _edit(branch, "clean.orders"), "retry-save", status=409)
    _post(api, path, payload, "retry-save", status=409, headers={"X-User-ID": "another-author"})
    _post(api, path, payload, "retry-save", status=403, headers={"X-Roles": "viewer"})
    _post(api, path, payload, "retry-save", status=404, headers={"X-Tenant-ID": "other"})
    _post(api, path, payload, "retry-save-other", status=409)
    _post(api, path, payload, "x" * 257, status=400)
    _evidence(foundry, "graph.updated", 1)
    newer = _post(api, path, _edit(saved, "clean.orders"), "save-2")
    _post(api, path, payload, "retry-save", status=409)
    assert api.get(BASE + "/" + branch["id"]).json() == newer
    _evidence(foundry, "graph.updated", 2)


def test_pipeline_receipt_failure_rolls_back_graph_and_audit(
    api: TestClient, foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch
) -> None:
    branch = _post(api, BASE, CREATE, "create")
    path = BASE + "/" + branch["id"] + "/graph"
    with monkeypatch.context() as patch:
        patch.setattr(SqlAlchemyRuntimeRepository, "insert_outbox_event", lambda *args, **kwargs: False)
        _post(api, path, _edit(branch), "retry-save", status=409)
    assert api.get(BASE + "/" + branch["id"]).json() == branch
    _evidence(foundry, "graph.updated", 0)
    assert _post(api, path, _edit(branch), "retry-save")["graphFingerprint"] != branch["graphFingerprint"]
    _evidence(foundry, "graph.updated", 1)


def test_two_requests_for_the_same_pipeline_save_have_one_effect(api: TestClient, foundry: FoundryLite) -> None:
    branch = _post(api, BASE, CREATE, "create")
    path = BASE + "/" + branch["id"] + "/graph"
    payload = _edit(branch)
    with ThreadPoolExecutor(max_workers=2) as workers:
        pending = [
            workers.submit(api.post, path, json=payload, headers={"Idempotency-Key": "retry-save"}) for _ in range(2)
        ]
        responses = [job.result() for job in pending]
    assert {response.status_code for response in responses} <= {200, 409}
    committed = _post(api, path, payload, "retry-save")
    assert committed in [response.json() for response in responses if response.is_success]
    _evidence(foundry, "graph.updated", 1)
