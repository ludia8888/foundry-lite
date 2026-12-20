"""Creation receipts never contain row content or bypass current authorization."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from typing import Any

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.domain.context import RequestContext
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.repositories.runtime_repository import SqlAlchemyRuntimeRepository
from foundry_lite_api import runtime
from foundry_lite_api.main import app
from sqlalchemy import select, update
from sqlalchemy.engine import Connection

from tests.conftest import prepare_indexed_demo

BASE = "/api/object-sets"
HEADERS = {"X-Tenant-ID": "tenant-demo", "X-User-ID": "list-author", "X-Roles": "ops_manager,data_engineer,finance"}
REQUEST = {
    "name": "Private order filter",
    "objectType": "Order",
    "setType": "dynamic",
    "filter": {"op": "eq", "property": "status", "value": "PENDING"},
    "ttlSeconds": 300,
    "visibility": "temporary",
}


@pytest.fixture
def browser(foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    prepare_indexed_demo(foundry)
    monkeypatch.setattr(runtime, "foundry", foundry)
    return TestClient(app, headers=HEADERS)


def save(
    browser: TestClient,
    *,
    key: str = "list-request",
    status: int = 200,
    headers: dict[str, str] | None = None,
    **fields: Any,
) -> dict[str, Any]:
    response = browser.post(BASE, headers={"Idempotency-Key": key, **(headers or {})}, json={**REQUEST, **fields})
    assert response.status_code == status, response.text
    return response.json()


def evidence(foundry: FoundryLite, n: int) -> None:
    with foundry.engine.begin() as conn:
        assert isinstance(conn, Connection)
        for t in [db.audit_events, db.outbox_events]:
            assert len(conn.execute(select(t).where(t.c.event_type == "object_set.created")).all()) == n
        receipts = (
            conn.execute(
                select(db.resource_idempotency_records).where(
                    db.resource_idempotency_records.c.scope == "object_sets.create"
                )
            )
            .mappings()
            .all()
        )
        assert len(receipts) == n
        assert all(x not in str(receipts) for x in ("Private order filter", "PENDING", "O-1001", "customerId"))
        assert len(conn.execute(select(db.object_sets)).all()) == n


def test_retry_recomputes_members_rechecks_authority_and_does_not_extend_expiry(
    browser: TestClient, foundry: FoundryLite
) -> None:
    created = save(browser)
    assert created["objectIds"] == ["O-1001"]
    assert save(browser) == created
    ctx = RequestContext(
        tenant_id="tenant-demo", actor_user_id="list-author", roles=("ops_manager", "data_engineer", "finance")
    )
    order = foundry.objects.get("Order", "O-1001", ctx=ctx)
    foundry.actions.apply(
        "ApproveOrder",
        object_type="Order",
        object_id="O-1001",
        expected_object_version=order["objectVersion"],
        params={"reason": "Inventory confirmed"},
        idempotency_key="list-member-change",
        ctx=ctx,
    )
    second = save(browser)
    assert second["id"] == created["id"]
    assert second["expiresAt"] == created["expiresAt"]
    assert second["objectIds"] == second["items"] == []
    save(browser, status=403, headers={"X-Roles": "viewer"})
    save(browser, status=409, headers={"X-User-ID": "another-actor"})
    save(browser, status=409, ttlSeconds=900)
    save(browser, status=409, name="Changed title")
    save(browser, status=409, filter={"op": "eq", "property": "status", "value": "APPROVED"})
    save(browser, status=400, key=" ")
    save(browser, status=400, key="x" * 201)
    evidence(foundry, 1)
    with foundry.engine.begin() as conn:
        assert isinstance(conn, Connection)
        conn.execute(
            update(db.object_sets)
            .where(db.object_sets.c.id == created["id"])
            .values(expires_at="2000-01-01T00:00:00+00:00")
        )
    save(browser, status=404)
    evidence(foundry, 1)


def test_lost_creation_receipt_never_duplicates_a_static_list(browser: TestClient, foundry: FoundryLite) -> None:
    payload = {"name": "Pinned", "objectType": "Order", "setType": "static", "ids": ["O-1001"], "visibility": "private"}

    def submit() -> dict[str, Any]:
        response = browser.post(BASE, json=payload, headers={"Idempotency-Key": "one-static"})
        assert response.status_code == 200, response.text
        return response.json()

    with ThreadPoolExecutor(max_workers=2) as workers:
        tasks = [workers.submit(submit) for _ in range(2)]
        first, second = [t.result() for t in tasks]
    assert first == second
    assert first["objectIds"] == ["O-1001"]
    evidence(foundry, 1)


def test_creation_rolls_back_before_a_retry_if_the_event_cannot_be_stored(
    browser: TestClient, foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch
) -> None:
    with monkeypatch.context() as patch:
        patch.setattr(SqlAlchemyRuntimeRepository, "insert_outbox_event", lambda *args, **kwargs: False)
        save(browser, status=409)
    evidence(foundry, 0)
    assert save(browser)["objectIds"] == ["O-1001"]
    evidence(foundry, 1)
