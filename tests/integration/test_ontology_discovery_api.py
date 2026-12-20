"""Discovery preferences, role changes, stale saves and atomic command retries."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.domain.context import demo_admin_context
from foundry_lite.domain.errors import PermissionDenied
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.repositories.runtime_repository import SqlAlchemyRuntimeRepository
from foundry_lite_api import runtime
from foundry_lite_api.main import app
from sqlalchemy import Connection, select

from tests.conftest import prepare_indexed_demo

BASE = "/api/ontology/discover"
GROUP = "/api/ontology/type-groups"
AUTHOR = {"X-Tenant-ID": "tenant-demo", "X-User-ID": "anna", "X-Roles": "data_engineer"}
OTHER = {"X-User-ID": "bert"}
VIEWER = {**OTHER, "X-Roles": "viewer"}
MARKER = "private-group-text"
NEW = {"displayName": "Orders", "description": MARKER, "objectTypes": ["Order", "Customer"], "expectedVersion": 0}
VISIT = {"operation": "view", "objectType": "Order"}
STAR = {"operation": "favoriteObject", "objectType": "Order", "isFavorite": True}


@pytest.fixture
def api(foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setattr(runtime, "foundry", foundry)
    prepare_indexed_demo(foundry)
    return TestClient(app, headers=AUTHOR)


def write(
    api: TestClient,
    path: str,
    key: str,
    payload: dict | None = None,
    *,
    method: str = "PUT",
    headers: dict | None = None,
    status: int = 200,
) -> dict:
    response = api.request(method, path, json=payload, headers={"Idempotency-Key": key, **(headers or {})})
    assert response.status_code == status, response.text
    assert response.headers["X-Request-ID"]
    return response.json()


def project(api: TestClient) -> tuple[dict, str]:
    pid = write(api, "/api/projects", "project", {"displayName": "Team"}, method="POST")["project"]["id"]
    return {**NEW, "projectId": pid}, f"/api/projects/{pid}/grants/user/bert"


def evidence(foundry: FoundryLite, expected: list[str]) -> None:
    with foundry.engine.begin() as conn:
        assert isinstance(conn, Connection)
        for table in (db.audit_events, db.outbox_events):
            rows = conn.execute(select(table).where(table.c.event_type.like("ontology.discovery.%"))).mappings().all()
            assert sorted(r["event_type"] for r in rows) == sorted(
                "ontology.discovery." + action for action in expected
            )
            assert MARKER not in str(rows)
        receipts = conn.execute(select(db.resource_idempotency_records)).mappings().all()
        assert MARKER not in str(receipts)


def test_personal_favorites_recents_settings_replay_and_separation(api: TestClient, foundry: FoundryLite) -> None:
    empty = api.get(BASE)
    assert empty.status_code == 200 and empty.json()["version"] == 0
    assert empty.json()["sections"] == ["recent", "favorites", "groups"]
    evidence(foundry, [])
    first = write(api, BASE, "star", STAR)
    assert first == write(api, BASE, "star", STAR)
    assert set(first) == {"id", "version", "updatedAt"}
    write(api, BASE, "star", {**STAR, "isFavorite": False}, status=409)
    write(api, BASE, "star", STAR, headers=OTHER, status=409)
    assert api.get(BASE, headers=OTHER).json()["favoriteObjects"] == []
    write(api, BASE, "open-1", VISIT)
    write(api, BASE, "open-2", {**VISIT, "objectType": "Customer"})
    write(api, BASE, "open-3", VISIT)
    page = api.get(BASE).json()
    assert page["recentObjects"] == ["Order", "Customer"]
    assert page["favoriteObjects"] == ["Order"] and page["version"] == 4
    new_layout = {
        "operation": "configure",
        "expectedVersion": 4,
        "sections": ["favorites", "recent"],
        "itemsPerSection": 3,
    }
    saved = write(api, BASE, "save", new_layout)
    assert saved == write(api, BASE, "save", new_layout)
    write(api, BASE, "stale", new_layout, status=409)
    assert api.get(BASE).json()["sections"] == ["favorites", "recent"]
    assert api.get(BASE).json()["itemsPerSection"] == 3
    write(api, BASE, "unstar", {**STAR, "isFavorite": False})
    assert api.get(BASE).json()["favoriteObjects"] == []
    evidence(foundry, ["favoriteObject", "view", "view", "view", "configure", "favoriteObject"])


def test_permissions_are_current_even_after_a_receipt_or_a_group_section(api: TestClient) -> None:
    body, grant = project(api)
    group = write(api, GROUP, "group", body, method="POST")
    assert group == write(api, GROUP, "group", body, method="POST")
    gid = group["id"]
    api_path = GROUP + "/" + gid
    star = {"operation": "favoriteGroup", "groupId": gid, "isFavorite": True}
    assert api.get(BASE, headers=OTHER).json()["groups"] == []
    write(api, BASE, "star", star, headers=OTHER, status=404)
    write(api, grant, "viewer", {"role": "viewer"})
    write(api, BASE, "star", star, headers=VIEWER)
    layout = {"operation": "configure", "expectedVersion": 1, "sections": ["group:" + gid], "itemsPerSection": 6}
    write(api, BASE, "layout", layout, headers=VIEWER)
    view = api.get(BASE, headers=VIEWER).json()
    assert view["groups"][0]["canEdit"] is False and view["favoriteGroups"] == [gid]
    assert view["groups"][0]["description"] == MARKER
    update = {**body, "expectedVersion": 1, "objectTypes": ["Order"]}
    write(api, api_path, "change", update, headers=OTHER, status=403)
    write(api, grant, "editor", {"role": "editor"})
    write(api, api_path, "no-role", update, headers=VIEWER, status=403)
    saved = write(api, api_path, "change", update, headers=OTHER)
    assert saved["version"] == 2 and saved["id"] == gid
    assert api.get(BASE).json()["groups"][0]["objectTypes"] == ["Order"]
    assert api.get(BASE).json()["favoriteGroups"] == []
    write(api, grant, "revoke", method="DELETE")
    write(api, api_path, "change", update, headers=OTHER, status=403)
    write(api, BASE, "star", star, headers=VIEWER, status=404)
    write(api, BASE, "layout", layout, headers=VIEWER, status=400)
    restricted = api.get(BASE, headers=OTHER)
    assert MARKER not in restricted.text and gid not in restricted.text
    assert restricted.json()["groups"] == [] and restricted.json()["favoriteGroups"] == []
    assert restricted.json()["sections"] == ["recent", "favorites", "groups"]


def test_stale_group_and_idempotency_races_rollback_with_outbox(
    api: TestClient, foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch
) -> None:
    body, _ = project(api)
    with ThreadPoolExecutor(max_workers=2) as pool:
        created = list(pool.map(lambda _: write(api, GROUP, "first", body, method="POST"), range(2)))
    assert created[0] == created[1]
    assert len(api.get(BASE).json()["groups"]) == 1
    path = GROUP + "/" + created[0]["id"]
    write(api, GROUP, "duplicate", {**body, "displayName": " orders "}, method="POST", status=409)
    change = {**body, "expectedVersion": 1, "displayName": "Updated"}
    with monkeypatch.context() as patch:
        patch.setattr(SqlAlchemyRuntimeRepository, "insert_outbox_event", lambda *a, **kw: False)
        write(api, path, "attempt", change, status=409)
        write(api, BASE, "fav", STAR, status=409)
    home = api.get(BASE).json()
    assert home["groups"][0]["version"] == 1 and home["version"] == 0
    assert not home["favoriteObjects"]
    evidence(foundry, ["group.created"])
    with ThreadPoolExecutor(max_workers=2) as pool:
        attempts = list(pool.map(lambda _: write(api, path, "attempt", change), range(2)))
    assert attempts[0] == attempts[1] and attempts[0]["version"] == 2
    write(api, path, "different", change, status=409)
    write(api, path, "attempt", {**change, "description": "other"}, status=409)
    write(api, BASE, "fav", STAR)
    evidence(foundry, ["group.created", "group.updated", "favoriteObject"])


def test_concurrent_layout_saves_do_not_lose_an_edit(api: TestClient) -> None:
    def save(limit: int) -> int:
        settings = {
            "operation": "configure",
            "expectedVersion": 0,
            "itemsPerSection": limit,
            "sections": ["groups", "recent"],
        }
        return api.put(BASE, json=settings, headers={"Idempotency-Key": "choose-" + str(limit)}).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(pool.map(save, (3, 9)))
    assert sorted(outcomes) == [200, 409]
    state = api.get(BASE).json()
    assert state["itemsPerSection"] == (3, 9)[outcomes.index(200)]
    assert state["version"] == 1


def test_group_validation_and_discovery_reject_untrusted_inputs(api: TestClient, foundry: FoundryLite) -> None:
    assert api.get(BASE, headers={"X-Tenant-ID": "other"}).status_code == 404
    assert api.get(BASE, headers={"X-Roles": "connector_ingest"}).status_code == 403
    assert api.put(BASE, json=STAR).status_code == 422
    assert api.post(GROUP, json={**NEW, "projectId": "p"}).status_code == 422
    with pytest.raises(PermissionDenied):
        foundry.ontology.get_discovery(ctx=replace(demo_admin_context(), application_id="client"))
    write(api, BASE, "invalid", {**VISIT, "actorUserId": "other"}, status=422)
    write(api, BASE, "invalid", {**VISIT, "objectType": "vanished"}, status=404)
    write(api, BASE, "invalid", {**STAR, "objectType": "[LOG] ApproveOrder"}, status=404)
    write(api, BASE, "invalid", {**VISIT, "isFavorite": False}, status=400)
    write(api, BASE, "invalid", {**STAR, "isFavorite": "false"}, status=422)
    config = {"operation": "configure", "expectedVersion": 0, "itemsPerSection": 3}
    write(api, BASE, "invalid", {**config, "sections": []}, status=422)
    for sections in [["missing"], ["recent", "recent"], ["group:unknown"]]:
        write(api, BASE, "invalid", {**config, "sections": sections}, status=400)
    group, _ = project(api)
    write(api, GROUP, "no-group", {**group, "expectedVersion": True}, method="POST", status=422)
    invalid_payloads: list[dict[str, object]] = [
        {"displayName": " "},
        {"objectTypes": ["Order", "Order"]},
        {"expectedVersion": 1},
    ]
    for invalid in invalid_payloads:
        write(api, GROUP, "no-group", {**group, **invalid}, method="POST", status=400)
    write(api, GROUP, "no-group", {**group, "objectTypes": ["gone"]}, method="POST", status=404)
    assert api.get(BASE).json()["groups"] == []
    evidence(foundry, [])
