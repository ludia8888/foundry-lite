"""Private shortcuts through the real API, including live row grants on reads and retries."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import PermissionDenied
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.repositories.runtime_repository import SqlAlchemyRuntimeRepository
from sqlalchemy import select

from tests.integration.test_sql_objects import _prepare_relations
from tests.integration.test_workshop_versions import api as api
from tests.integration.test_workshop_versions import write

PATH = "/api/workspace/shortcuts"
ADMIN = {"X-Roles": "admin"}
VIEWER = {"X-Roles": "viewer"}
EMPTY = {"version": 0, "appIds": None, "objects": []}
APPS = {"operation": "apps", "expectedVersion": 0, "appIds": ["workshop", "objects"]}


def test_only_the_current_person_can_edit_and_replay_their_pins(api: TestClient, foundry: FoundryLite) -> None:
    assert api.get(PATH).json() == EMPTY
    first = write(api, PATH, "pin", APPS, method="PUT")
    assert first["version"] == 1 and set(first) == {"version", "updatedAt"}
    for other in ({"X-Tenant-ID": "another"}, {"X-User-ID": "bert", **ADMIN}):
        assert api.get(PATH, headers=other).json() == EMPTY
    write(api, PATH, "pin", APPS, method="PUT", headers={"X-User-ID": "bert"}, status=409)
    write(api, PATH, "pin", {**APPS, "appIds": ["objects"]}, method="PUT", status=409)
    write(api, PATH, "stale", APPS, method="PUT", status=409)
    write(api, PATH, "clear", {**APPS, "expectedVersion": 1, "appIds": []}, method="PUT")
    assert write(api, PATH, "pin", APPS, method="PUT") == first
    assert api.get(PATH).json() == {**EMPTY, "version": 2, "appIds": []}
    assert api.get(PATH, headers={"X-Roles": "connector_ingest"}).status_code == 403
    with pytest.raises(PermissionDenied):
        foundry.workspace_navigation.get_shortcuts(ctx=RequestContext(application_id="not-a-user"))


def test_hidden_objects_disappear_and_cannot_be_replayed_but_survive_unrelated_edits(
    api: TestClient, foundry: FoundryLite, tmp_path: Path
) -> None:
    _prepare_relations(foundry, tmp_path)
    hidden = {"objectType": "Left", "objectId": "L2"}
    shown = {"objectType": "Left", "objectId": "L1"}
    command = {"operation": "favorite", "expectedVersion": 0, **hidden}
    write(api, PATH, "private", command, headers=ADMIN, method="PUT")
    write(api, PATH, "visible", {**command, **shown, "expectedVersion": 1}, headers=VIEWER, method="PUT")
    assert api.get(PATH, headers=VIEWER).json()["objects"] == [shown]
    write(api, PATH, "private", command, headers=VIEWER, method="PUT", status=404)
    write(api, PATH, "unknown", {**command, "objectId": "not-a-row"}, headers=VIEWER, method="PUT", status=404)
    write(api, PATH, "pins", {**APPS, "expectedVersion": 2}, headers=VIEWER, method="PUT")
    assert api.get(PATH, headers=ADMIN).json()["objects"] == [shown, hidden]
    write(api, PATH, "remove", {**shown, "operation": "unfavorite", "expectedVersion": 3}, headers=VIEWER, method="PUT")
    assert api.get(PATH, headers=VIEWER).json()["objects"] == []
    assert api.get(PATH, headers=ADMIN).json()["objects"] == [hidden]
    assert api.get(PATH, headers={"X-User-ID": "bert", **ADMIN}).json() == EMPTY
    with foundry.engine.begin() as conn:
        for t in (db.audit_events, db.outbox_events):
            rows = conn.execute(select(t).where(t.c.event_type.like("workspace.shortcuts.%"))).mappings().all()
            assert len(rows) == 4 and "objectId" not in str(rows) and "appIds" not in str(rows)
        records = conn.execute(select(db.resource_idempotency_records)).mappings().all()
        assert "objectId" not in str(records) and "appIds" not in str(records)


def test_shortcut_failure_rolls_back_the_preference_and_request_key(
    api: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    with monkeypatch.context() as patch:
        patch.setattr(SqlAlchemyRuntimeRepository, "insert_outbox_event", lambda *a, **kw: False)
        write(api, PATH, "retry", APPS, method="PUT", status=409)
    assert api.get(PATH).json() == EMPTY
    assert write(api, PATH, "retry", APPS, method="PUT")["version"] == 1


@pytest.mark.parametrize(
    "invalid",
    [
        {"appIds": ["https://invalid.example"]},
        {"appIds": ["objects", "objects"]},
        {"objectId": "x"},
        {"operation": "favorite"},
        {"appIds": None},
        {"expectedVersion": "0"},
        {"actor": "someone-else"},
    ],
)
def test_invalid_shortcuts_do_not_create_state(api: TestClient, invalid: dict) -> None:
    response = api.put(PATH, headers={"Idempotency-Key": "deny"}, json={**APPS, **invalid})
    assert response.status_code in (400, 422)
    assert api.get(PATH).json() == EMPTY
