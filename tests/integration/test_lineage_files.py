"""Published Data Lineage files enforce project rights independently from node visibility."""

from __future__ import annotations

from copy import deepcopy

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.domain.context import demo_admin_context
from foundry_lite.infrastructure import schema as db
from foundry_lite.security.policy import PolicyService
from foundry_lite_api import runtime
from foundry_lite_api.main import app
from sqlalchemy import select

from tests.conftest import prepare_indexed_demo

FILES = "/api/operations/lineage/files"
ITEM = "/api/resources/"
A = "dataset:clean.orders"
B = "dataset:raw.erp_orders"


@pytest.fixture
def api(monkeypatch: pytest.MonkeyPatch, foundry: FoundryLite) -> TestClient:
    monkeypatch.setattr(runtime, "foundry", foundry)
    prepare_indexed_demo(foundry)
    return TestClient(app, headers={"X-User-ID": "author", "X-Tenant-ID": "tenant-demo", "X-Roles": "data_engineer"})


def doc(*ids: str) -> dict:
    return {
        "schemaVersion": 1,
        "branch": "main",
        "pinnedVersionId": None,
        "tab": "logic",
        "state": {
            "ids": list(ids),
            "selected": [ids[-1]],
            "mode": "build",
            "layout": "group",
            "positions": {ids[-1]: {"x": 4.5, "y": -20}},
            "colors": {ids[-1]: "#83d4a9"},
        },
    }


def write(
    api: TestClient,
    path: str,
    key: str,
    data: dict | None = None,
    *,
    method: str = "POST",
    status: int = 200,
    user: str = "author",
) -> dict:
    response = api.request(method, path, json=data, headers={"X-User-ID": user, "Idempotency-Key": key})
    assert response.status_code == status, response.text
    return response.json()


def create_spec(api: TestClient) -> dict:
    pid = write(api, "/api/projects", "project", {"displayName": "Operations"})["project"]["id"]
    fid = write(api, f"/api/projects/{pid}/folders", "folder", {"displayName": "Finance"})["folder"]["id"]
    return {"displayName": "Order flow", "projectId": pid, "folderId": fid, "document": doc(A, B)}


def test_graph_projection_roundtrip_replay_compare_and_swap_and_compass_lifecycle(
    api: TestClient, foundry: FoundryLite
) -> None:
    spec = create_spec(api)
    spec["document"]["branch"] = "audit"
    created = write(api, FILES, "file1", spec)["resource"]
    rid = created["rid"]
    assert created["resourceType"] == "data_lineage" and created["metadata"] == {}
    assert write(api, FILES, "file1", spec)["resource"] == created
    write(api, FILES, "file1", {**spec, "displayName": "changed"}, status=409)
    path = FILES + "/" + rid
    assert api.get(path).json() == {
        "document": spec["document"],
        "resource": created,
        "canEdit": True,
        "hiddenNodeCount": 0,
    }
    assert A not in api.get(ITEM + rid).text and B not in api.get(ITEM + "browser").text
    changed = deepcopy(spec["document"])
    changed["state"]["layout"] = "rows"
    request = {"expectedUpdatedAt": created["updatedAt"], "document": changed}
    updated = write(api, path, "edit", request, method="PUT")["resource"]
    assert updated["updatedAt"] != created["updatedAt"] and updated["rid"] == rid
    assert write(api, path, "edit", request, method="PUT")["resource"] == updated
    write(api, path, "stale", request, method="PUT", status=409)
    write(
        api, path, "branch", {"expectedUpdatedAt": updated["updatedAt"], "document": doc(A)}, method="PUT", status=409
    )
    assert api.get(path).json()["document"] == changed
    write(api, ITEM + rid + "/trash", "archive")
    assert api.get(path).status_code == 409
    write(api, ITEM + rid + "/restore", "restore")
    assert api.get(path).json()["document"] == changed
    with foundry.engine.begin() as conn:
        for table in (db.audit_events, db.outbox_events):
            rows = conn.execute(select(table).where(table.c.event_type.like("lineage.graph.%"))).mappings().all()
            assert sorted(row["event_type"] for row in rows) == ["lineage.graph.created", "lineage.graph.updated"]
            assert "documentHash" in str(rows) and A not in str(rows) and "positions" not in str(rows)


def test_graph_restores_sql_tab_without_including_worksheet_text_or_results(api: TestClient) -> None:
    spec = create_spec(api)
    spec["document"]["tab"] = "sql"
    row = write(api, FILES, "console", spec)["resource"]
    assert api.get(FILES + "/" + row["rid"]).json()["document"] == spec["document"]
    for key, value in (("sql", "SELECT 1"), ("rows", [{"n": 1}])):
        rejected = deepcopy(spec)
        rejected["document"][key] = value
        write(api, FILES, f"private-{key}", rejected, status=400)


def test_viewer_can_open_but_cannot_replace_and_revocation_prevents_replay(api: TestClient) -> None:
    spec = create_spec(api)
    project = "/api/projects/" + spec["projectId"]
    grant = project + "/grants/user/reader"
    row = write(api, FILES, "create", spec)["resource"]
    path = FILES + "/" + row["rid"]
    headers = {"X-User-ID": "reader"}
    assert api.get(path, headers=headers).status_code == 403
    assert api.get(path, headers={"X-Tenant-ID": "elsewhere"}).status_code == 404
    write(api, grant, "read", {"role": "viewer"}, method="PUT")
    assert api.get(path, headers=headers).json()["canEdit"] is False
    assert api.get(path, headers={**headers, "X-Roles": "viewer"}).status_code == 403
    update = {"document": doc(A), "expectedUpdatedAt": row["updatedAt"]}
    write(api, FILES, "denied", spec, user="reader", status=403)
    write(api, path, "denied-update", update, method="PUT", user="reader", status=403)
    write(api, grant, "edit", {"role": "editor"}, method="PUT")
    write(api, path, "change", update, method="PUT", user="reader")
    write(api, grant, "revoke", method="DELETE")
    write(api, path, "change", update, method="PUT", user="reader", status=403)
    assert api.get(path, headers=headers).status_code == 403


def test_partial_visibility_strips_ids_and_positions_and_disallows_destructive_overwrite(
    api: TestClient,
    foundry: FoundryLite,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    foundry.datasets.create("raw.sensitive_lines", classification="RESTRICTED", ctx=demo_admin_context())
    hidden = "dataset:raw.sensitive_lines"
    spec = create_spec(api)
    spec["document"] = doc(A, hidden)
    row = write(api, FILES, "file1", spec)["resource"]
    path = FILES + "/" + row["rid"]
    monkeypatch.setitem(PolicyService.permission_roles, "dataset:read:restricted", {"admin"})
    visible = api.get(path).json()
    assert not visible["canEdit"] and visible["hiddenNodeCount"] == 1 and hidden not in str(visible)
    state = visible["document"]["state"]
    assert state["ids"] == [A] and not state["selected"] and not state["colors"] and not state["positions"]
    write(api, path, "partial", {"document": doc(A), "expectedUpdatedAt": row["updatedAt"]}, method="PUT", status=403)
    write(api, FILES, "copy", spec, status=403)
    write(api, FILES, "visible", {**spec, "document": doc(A)})
    assert api.get(path, headers={"X-Roles": "admin"}).json()["document"] == spec["document"]


def test_invalid_graphs_unknown_nodes_and_catalog_bypass_are_rejected(api: TestClient) -> None:
    spec = create_spec(api)
    for i, patch in enumerate(
        [
            {"ids": [A, A]},
            {"colors": {A: "url(file:bad)"}},
            {"selected": ["unknown"]},
            {"positions": {A: {"x": True, "y": 1}}},
            {"positions": {A: {"x": 0, "y": 1_000_001}}},
            {"positions": {"unknown": {"x": 0, "y": 0}}},
            {"ids": []},
            {"sql": "select 1"},
            {"mode": []},
        ]
    ):
        bad = deepcopy(spec)
        bad["document"]["state"].update(patch)
        write(api, FILES, f"bad-{i}", bad, status=400)
    write(api, FILES, "unknown", {**spec, "document": doc("dataset:secret.absent")}, status=403)
    write(api, FILES, "invalid-folder", {**spec, "folderId": "unknown"}, status=404)
    write(
        api,
        ITEM + "register",
        "forged",
        {
            "projectId": spec["projectId"],
            "displayName": "test",
            "resourceType": "data_lineage",
            "sourceSurface": "data_lineage",
            "sourceRef": "x",
            "metadata": {"lineageDocument": doc(A)},
        },
        status=400,
    )
    assert api.get(ITEM + "browser").json()["items"] == []


def test_pinned_graph_only_opens_at_the_saved_version(api: TestClient) -> None:
    graph = api.get("/api/operations/lineage/graph").json()
    pin = next(
        row["version"]["id"] for row in graph["datasets"] if row["namespace"] == "clean" and row["name"] == "orders"
    )
    spec = create_spec(api)
    spec["document"]["pinnedVersionId"] = pin
    row = write(api, FILES, "pinned", spec)["resource"]
    opened = api.get(FILES + "/" + row["rid"])
    assert opened.status_code == 200 and opened.json()["document"]["pinnedVersionId"] == pin
    spec["document"]["pinnedVersionId"] = "does-not-exist"
    write(api, FILES, "invalid", spec, status=404)
