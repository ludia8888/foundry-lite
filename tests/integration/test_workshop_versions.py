"""Real HTTP, SQLite and catalog contracts for Workshop edits, identities and publication."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import PermissionDenied
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.repositories.runtime_repository import SqlAlchemyRuntimeRepository
from foundry_lite_api import runtime
from foundry_lite_api.main import app
from sqlalchemy import select
from sqlalchemy.engine import Connection

from tests.conftest import prepare_indexed_demo

REF = "orders"
BASE = f"/api/workshop/modules/{REF}"
SAVE = BASE + "/versions"
REGISTER = "/api/resources/register"
AUTHOR = {"X-Tenant-ID": "tenant-demo", "X-User-ID": "anna", "X-Roles": "data_engineer"}
OTHER = {"X-User-ID": "bert", "X-Roles": "viewer"}
MARKER = "private-draft-name"
NOTE = "version-note-never-shared"


@pytest.fixture
def api(foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> TestClient:
    monkeypatch.setenv("FOUNDRY_LITE_HOME", str(tmp_path / "request-runtime"))
    monkeypatch.setattr(runtime, "foundry", foundry)
    return TestClient(app, headers=AUTHOR)


def definition(name: str) -> dict[str, Any]:
    page = {"id": "orders", "name": name, "sections": [{"id": "body", "widgets": []}]}
    return {"name": name, "page": page, "pages": [page], "version": 999, "savedAt": "client-time"}


def save(revision: int = 0, name: str = MARKER) -> dict[str, Any]:
    return {"definition": definition(name), "description": NOTE, "expectedRevision": revision}


def catalog(name: str = "Orders") -> dict[str, Any]:
    metadata = {"kind": "foundry-lite.workshop.app-definition", "schemaVersion": 5, "definition": definition(name)}
    return {
        "resourceType": "workshop_app",
        "sourceSurface": "workshop",
        "sourceRef": REF,
        "operationsPath": "/workshop/orders",
        "displayName": name,
        "metadata": metadata,
    }


def publication(revision: int = 0, name: str = "Orders") -> dict[str, Any]:
    return {**catalog(name), "workshopPublication": {"expectedRevision": revision, "description": NOTE}}


def write(
    api: TestClient,
    path: str,
    key: str,
    body: dict | None = None,
    *,
    headers: dict | None = None,
    method: str = "POST",
    status: int = 200,
) -> dict:
    response = api.request(method, path, json=body, headers={"Idempotency-Key": key, **(headers or {})})
    assert response.status_code == status, response.text
    assert response.headers["X-Request-ID"]
    return response.json()


def project(api: TestClient) -> tuple[str, str]:
    pid = write(api, "/api/projects", "project", {"displayName": "Operations"})["project"]["id"]
    return pid, f"/api/projects/{pid}/grants/user/bert"


def evidence(foundry: FoundryLite, actions: list[str]) -> None:
    with foundry.engine.begin() as conn:
        assert isinstance(conn, Connection)
        for table in (db.audit_events, db.outbox_events):
            rows = conn.execute(select(table).where(table.c.event_type.like("workshop.%"))).mappings().all()
            assert sorted(r["event_type"] for r in rows) == sorted("workshop." + action for action in actions)
            assert MARKER not in str(rows) and NOTE not in str(rows)
        records = conn.execute(select(db.resource_idempotency_records)).mappings().all()
        assert MARKER not in str(records) and NOTE not in str(records)


def _module_header(layout: dict) -> dict:
    settings = {"widthPx": 200, "heightPx": 56, "collapsible": True, "collapsedByDefault": True, "tone": "white"}
    layout["header"] = {"title": MARKER, "visible": True, "module": settings}
    layout["shell"] = {"navigation": "sidebar"}
    return settings


def test_module_header_is_versioned_and_replay_does_not_publish_a_second_version(
    api: TestClient,
    foundry: FoundryLite,
) -> None:
    first = publication()
    layout = first["metadata"]["definition"]
    settings = _module_header(layout)
    result = write(api, REGISTER, "header", first)
    assert result["publishedVersion"] == 1
    assert write(api, REGISTER, "header", first) == result
    assert result["resource"]["metadata"]["definition"]["header"] == layout["header"]
    assert api.get(BASE + "?published=true").json()["definition"]["header"]["module"] == settings
    draft = save(1)
    _module_header(draft["definition"])
    draft["definition"]["header"].update(visible=False, module={**settings, "tone": "navy", "widthPx": 420})
    draft["definition"]["shell"]["navigation"] = "topbar"
    write(api, SAVE, "hidden", draft)
    assert api.get(BASE).json()["definition"]["header"] == draft["definition"]["header"]
    assert api.get(BASE + "?published=true").json()["definition"]["header"] == layout["header"]
    newer = write(api, REGISTER, "next-header", publication(2, "Another title"))
    assert newer["publishedVersion"] == 3
    assert write(api, REGISTER, "header", first) == result
    assert api.get(BASE + "?published=true").json()["definition"]["name"] == "Another title"
    evidence(foundry, ["save_and_publish", "save", "save_and_publish"])


@pytest.mark.parametrize(
    "field,value",
    [
        ("widthPx", 159),
        ("widthPx", 421),
        ("widthPx", True),
        ("heightPx", 39),
        ("heightPx", 145),
        ("heightPx", 55.5),
        ("collapsible", False),
        ("collapsedByDefault", 1),
        ("tone", "url(unsupported)"),
        ("tracking", True),
        ("navigation", "popup"),
        ("title", False),
        ("visible", "yes"),
    ],
)
def test_invalid_header_settings_do_not_replace_the_draft(api: TestClient, field: str, value: object) -> None:
    write(api, REGISTER, "base", publication())
    draft = save(1)
    layout = draft["definition"]
    options = _module_header(layout)
    owner = layout["shell"] if field == "navigation" else layout["header"] if field in ("title", "visible") else options
    owner[field] = value
    write(api, SAVE, "bad-header", draft, status=400)
    state = api.get(BASE).json()
    assert state["revision"] == state["publishedVersion"] == 1
    assert "header" not in state["definition"]


def test_new_draft_is_not_a_publication_and_viewers_never_see_the_head(api: TestClient, foundry: FoundryLite) -> None:
    assert api.get(BASE).json()["headVersion"] == 0
    pid, grant = project(api)
    entry = write(api, SAVE, "draft", {**save(), "projectId": pid})
    assert entry["headVersion"] == 1 and entry["publishedVersion"] is None
    assert "resource" not in entry
    write(api, grant, "share", {"role": "viewer"}, method="PUT")
    assert api.get(BASE, headers=OTHER).status_code == 404
    resource = "/api/resources/" + entry["rid"]
    assert MARKER not in api.get(resource, headers=OTHER).text
    assert MARKER not in api.get("/api/resources", headers=OTHER).text
    created = write(api, REGISTER, "publish", publication(1))
    assert created["resource"]["rid"] == entry["rid"]
    assert created["resource"]["projectId"] == pid
    write(api, SAVE, "draft-3", save(2))
    state = api.get(BASE).json()
    assert state["headVersion"] == 3 and state["publishedVersion"] == 2
    assert state["definition"]["name"] == MARKER
    assert api.get(BASE + "?published=true").json()["definition"]["name"] == "Orders"
    public = api.get(BASE, headers=OTHER).json()
    assert public["definition"]["version"] == public["headVersion"] == 2 and not public["canEdit"]
    assert public["definition"]["savedAt"] != "client-time" and public["versions"] == []
    assert MARKER not in str(public) and NOTE not in str(public)
    assert MARKER not in api.get(resource, headers=OTHER).text
    assert api.get(BASE + "?version=1", headers=OTHER).status_code == 403
    assert api.get(BASE + "?before=4", headers=OTHER).status_code == 403
    write(api, SAVE, "denied", save(3), headers=OTHER, status=403)
    evidence(foundry, ["save", "save_and_publish", "save"])


def test_old_publication_revert_settings_and_description_keep_monotonic_history(api: TestClient) -> None:
    write(api, REGISTER, "first", publication())
    write(api, REGISTER, "second", publication(1, "Shipping"))
    result = write(api, SAVE + "/1/publish", "pick", {"expectedRevision": 2})
    assert result["headVersion"] == 2 and result["publishedVersion"] == 1 and result["revision"] == 3
    write(api, SAVE + "/1/description", "note", {"expectedRevision": 3, "description": "Original"})
    write(api, SAVE + "/2/restore", "restore", {"expectedRevision": 4})
    state = api.get(BASE).json()
    assert state["definition"]["name"] == "Shipping" and state["definition"]["version"] == 3
    assert state["publishedVersion"] == 1
    assert state["versions"][0]["restoredFrom"] == 2 and "2" in state["versions"][0]["description"]
    assert state["versions"][-1]["description"] == "Original"
    assert api.get(BASE + "?version=2").json()["definition"]["version"] == 2
    assert [v["version"] for v in api.get(BASE + "?before=3").json()["versions"]] == [2, 1]
    settings = {"expectedRevision": 5, "autoPublish": True, "promptDescription": True}
    write(api, BASE + "/settings", "prefs", settings)
    assert api.get(BASE + "?published=true").json()["definition"]["name"] == "Orders"
    assert write(api, SAVE, "four", save(6, "Reviewed"))["publishedVersion"] == 4
    write(api, SAVE + "/2/restore", "back", {"expectedRevision": 7})
    final = api.get(BASE + "?published=true").json()
    assert final["promptDescription"] and final["autoPublish"]
    assert final["publishedVersion"] == 5 and final["definition"]["name"] == "Shipping"
    assert final["versions"][0]["restoredFrom"] == 2
    write(api, SAVE + "/55/restore", "missing", {"expectedRevision": 8}, status=404)
    assert api.get(BASE).json()["revision"] == 8


def test_edit_replay_rechecks_the_current_role_and_trash_state(api: TestClient) -> None:
    pid, grant = project(api)
    published = write(api, REGISTER, "public", {**publication(), "projectId": pid})
    rid = published["resource"]["rid"]
    assert api.get(BASE, headers=OTHER).status_code == 403
    write(api, grant, "editor", {"role": "editor"}, method="PUT")
    request = save(1)
    first = write(api, SAVE, "second", request, headers=OTHER)
    assert first == write(api, SAVE, "second", request, headers=OTHER)
    write(api, SAVE, "second", save(1, "new"), headers=OTHER, status=409)
    write(api, SAVE, "second", request, status=409)
    write(api, grant, "downgrade", {"role": "viewer"}, method="PUT")
    write(api, SAVE, "second", request, headers=OTHER, status=403)
    assert MARKER not in api.get(BASE, headers=OTHER).text
    write(api, grant, "revoke", method="DELETE")
    write(api, SAVE, "second", request, headers=OTHER, status=403)
    assert api.get(BASE, headers=OTHER).status_code == 403
    path = f"/api/resources/{rid}"
    write(api, path + "/trash", "trash")
    assert api.get(BASE).status_code == 409
    write(api, REGISTER, "public", {**publication(), "projectId": pid}, status=409)
    write(api, path + "/restore", "restore")
    assert api.get(BASE).json()["definition"]["name"] == MARKER


def test_legacy_catalog_import_keeps_old_version_and_cannot_be_overwritten_outside_editor(api: TestClient) -> None:
    old = catalog("Legacy")
    old["metadata"]["schemaVersion"] = 2
    old["metadata"]["businessSystemDefinitionFingerprint"] = "governed"
    old["metadata"]["definition"]["version"] = 17
    legacy = write(api, REGISTER, "legacy", old)["resource"]
    original = api.get(BASE).json()
    assert original["publishedVersion"] == 17 and original["versions"][0]["editor"] is None
    write(api, SAVE, "migrate", save(original["revision"]))
    state = api.get(BASE).json()
    assert state["rid"] == legacy["rid"]
    assert state["headVersion"] == 18 and state["publishedVersion"] == 17
    assert api.get(BASE + "?version=17").json()["definition"]["name"] == "Legacy"
    assert api.get(BASE + "?published=true").json()["definition"]["name"] == "Legacy"
    write(api, REGISTER, "overwrite", catalog("Reset"), status=409)
    write(api, REGISTER, "change-type", {**catalog(), "resourceType": "dataset"}, status=409)
    error = write(api, REGISTER, "route", {**publication(18), "operationsPath": "/wrong"}, status=400)
    assert error["detail"]["code"] == "VALIDATION_FAILED" and error["detail"]["request_id"]
    assert api.get(BASE).json() == state
    write(api, REGISTER, "publish-legacy", publication(18, "Approved"))
    assert api.get(BASE).json()["publishedVersion"] == 19
    assert api.get(BASE).json()["operatingApplicationId"] == REF


def test_two_editors_same_revision_only_one_version_wins(api: TestClient) -> None:
    pid, grant = project(api)
    write(api, SAVE, "start", {**save(), "projectId": pid})
    write(api, grant, "share", {"role": "editor"}, method="PUT")

    def compete(index: int) -> tuple[int, str]:
        name = "Editor " + str(index)
        headers = {"Idempotency-Key": f"commit-{index}", **(OTHER if index else {})}
        response = api.post(SAVE, json=save(1, name), headers=headers)
        return response.status_code, name

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = sorted(pool.map(compete, range(2)))
    assert [s for s, _ in results] == [200, 409]
    current = api.get(BASE).json()
    assert current["headVersion"] == 2 and current["definition"]["name"] == results[0][1]
    assert len(current["versions"]) == 2
    write(
        api,
        BASE + "/settings",
        "stale",
        {"expectedRevision": 1, "autoPublish": True, "promptDescription": False},
        status=409,
    )
    assert api.get(BASE).json()["publishedVersion"] is None


def test_concurrent_retry_and_outbox_failure_commit_exactly_once(
    api: TestClient,
    foundry: FoundryLite,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    with ThreadPoolExecutor(max_workers=2) as pool:
        initial = list(pool.map(lambda _: write(api, SAVE, "one", save()), range(2)))
    assert initial[0] == initial[1]
    with monkeypatch.context() as patch:
        patch.setattr(SqlAlchemyRuntimeRepository, "insert_outbox_event", lambda *a, **kw: False)
        write(api, REGISTER, "confirm", publication(1), status=409)
    assert api.get(BASE).json()["revision"] == 1
    assert api.get(BASE + "?published=true").status_code == 404
    evidence(foundry, ["save"])
    with ThreadPoolExecutor(max_workers=2) as pool:
        calls = list(pool.map(lambda _: write(api, REGISTER, "confirm", publication(1)), range(2)))
    assert calls[0] == calls[1]
    assert api.get(BASE).json()["publishedVersion"] == 2
    evidence(foundry, ["save", "save_and_publish"])


def test_interactive_sessions_and_tenant_isolation_are_required(api: TestClient, foundry: FoundryLite) -> None:
    write(api, SAVE, "start", save())
    separated = api.get(BASE, headers={"X-Tenant-ID": "tenant-other"}).json()
    assert separated["headVersion"] == 0 and separated["definition"] is None
    assert api.get(BASE + "?version=1", headers={"X-Tenant-ID": "tenant-other"}).status_code == 404
    headers = {"X-Tenant-ID": "tenant-other"}
    other = write(api, SAVE, "start", save(name="Other app"), headers=headers)
    assert other["rid"] != api.get(BASE).json()["rid"]
    assert api.get(BASE, headers=headers).json()["definition"]["name"] == "Other app"
    assert api.get(BASE).json()["definition"]["name"] == MARKER
    with pytest.raises(PermissionDenied):
        foundry.workshop.get_module(REF, ctx=RequestContext(application_id="machine"))
    write(api, SAVE, "mistyped", {**save(1), "expectedRevision": "1"}, status=422)
    assert api.get(BASE).json()["revision"] == 1


def _orders_ui(request: dict, *, output: str = "selected") -> tuple[dict, dict]:
    layout = request.get("metadata", request)["definition"]
    table = {"objectApiName": "Order", "autoSelectFirst": False, "enableMultiSelect": True}
    button = {
        "objectApiName": "Order",
        "actionSource": {"tableId": "inbox", "output": output},
        "actionLayout": "split",
        "invalidActionDisplay": "disabled",
        "successOverlayId": "detail",
    }
    layout["overlays"] = [{"id": "detail", "name": "Details", "sections": []}]
    layout["page"]["sections"][0]["widgets"] = [
        {"id": "inbox", "kind": "objectTable", "config": table},
        {"id": "actions", "kind": "buttonGroup", "config": button},
    ]
    return table, button


def test_checked_and_active_outputs_are_versioned_without_runtime_membership(
    api: TestClient, foundry: FoundryLite
) -> None:
    body = publication()
    _, button = _orders_ui(body)
    receipt = write(api, REGISTER, "publish", body)
    assert write(api, REGISTER, "publish", body) == receipt
    current = api.get(BASE + "?published=true").json()
    config = current["definition"]["page"]["sections"][0]["widgets"][1]["config"]
    assert config == button
    new = save(1)
    table, _ = _orders_ui(new, output="active")
    table["enableMultiSelect"] = False
    write(api, SAVE, "draft", new)
    write(api, SAVE + "/2/publish", "version-2", {"expectedRevision": 2})
    after = api.get(BASE + "?published=true").json()
    assert after["publishedVersion"] == 2
    assert after["definition"]["pages"][0]["sections"][0]["widgets"][1]["config"]["actionSource"]["output"] == "active"
    evidence(foundry, ["save_and_publish", "save", "publish"])


@pytest.mark.parametrize("problem", ["wrong-type", "missing", "single", "other-page", "ambiguous", "missing-overlay"])
def test_invalid_targets_can_be_repaired_in_drafts_but_never_published(
    api: TestClient, foundry: FoundryLite, problem: str
) -> None:
    write(api, REGISTER, "first", publication())
    pending = save(1)
    table, button = _orders_ui(pending)
    layout = pending["definition"]
    widgets = layout["page"]["sections"][0]["widgets"]
    if problem == "wrong-type":
        table["objectApiName"] = "Customer"
    elif problem == "missing":
        widgets.pop(0)
    elif problem == "single":
        table["enableMultiSelect"] = False
    elif problem == "other-page":
        page = {"id": "two", "name": "Two", "sections": [{"id": "another", "widgets": [widgets.pop(0)]}]}
        layout["pages"].append(page)
    elif problem == "ambiguous":
        layout["page"]["sections"].append({"id": "second", "widgets": [widgets[0]]})
    else:
        button["successOverlayId"] = "removed"
    write(api, SAVE, "draft", pending)
    write(api, SAVE + "/2/publish", "bad", {"expectedRevision": 2}, status=400)
    assert api.get(BASE).json()["revision"] == 2
    assert api.get(BASE + "?published=true").json()["publishedVersion"] == 1
    write(api, BASE + "/settings", "auto", {"expectedRevision": 2, "autoPublish": True, "promptDescription": False})
    write(api, SAVE + "/2/restore", "bad-copy", {"expectedRevision": 3}, status=400)
    write(api, SAVE, "bad-save", {**pending, "expectedRevision": 3}, status=400)
    retry = publication(3)
    retry["metadata"]["definition"] = layout
    write(api, REGISTER, "bad-direct", retry, status=400)
    assert api.get(BASE).json()["headVersion"] == 2
    assert api.get(BASE).json()["revision"] == 3
    fixed = publication(3)
    _orders_ui(fixed)
    assert write(api, REGISTER, "bad-direct", fixed)["publishedVersion"] == 3
    evidence(foundry, ["save_and_publish", "save", "settings", "save_and_publish"])


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("actionSource", {"tableId": "inbox", "output": "selected", "objectIds": ["hidden"]}),
        ("actionSource", {"tableId": "inbox", "output": "all"}),
        ("actionSource", {"tableId": [], "output": "selected"}),
        ("actionSource", "inbox"),
        ("invalidActionDisplay", 3),
        ("actionLayout", []),
        ("enableMultiSelect", "false"),
        ("autoSelectFirst", 1),
    ],
)
def test_malformed_selection_contract_does_not_create_a_module(api: TestClient, field: str, value: object) -> None:
    body = save()
    table, button = _orders_ui(body)
    target = table if field in table else button
    target[field] = value
    write(api, SAVE, "bad", body, status=400)
    assert api.get(BASE).json()["headVersion"] == 0


def _inline_ui(data: dict) -> dict:
    _, config = _orders_ui(data)
    layout = data.get("metadata", data)["definition"]
    layout["page"]["sections"][0]["widgets"][1]["kind"] = "actionForm"
    config.pop("actionLayout")
    config.pop("invalidActionDisplay")
    config["actionApiName"] = "RecordOrderReviewNote"
    config["inlineInput"] = {"layout": "table", "canSwitch": False, "allowCsv": True}
    return config


def test_form_input_modes_are_versioned_while_ambiguous_sources_never_publish(
    api: TestClient, foundry: FoundryLite
) -> None:
    body = publication()
    original = _inline_ui(body)
    first = write(api, REGISTER, "new", body)
    assert first == write(api, REGISTER, "new", body)
    saved = api.get(BASE + "?published=true").json()
    assert saved["definition"]["page"]["sections"][0]["widgets"][1]["config"] == original
    draft = save(1)
    broken = _inline_ui(draft)
    broken["actionApiName"] = None
    write(api, SAVE, "draft-edit", draft)
    write(api, SAVE + "/2/publish", "no-action", {"expectedRevision": 2}, status=400)
    assert api.get(BASE + "?published=true").json()["publishedVersion"] == 1
    body = publication(2)
    form = _inline_ui(body)
    form.update(inlineInput=None, actionSource={"output": "active", "tableId": "inbox"})
    assert write(api, REGISTER, "active", body)["publishedVersion"] == 3
    assert api.get(BASE + "?published=true").json()["definition"]["page"]["sections"][0]["widgets"][1]["config"] == form
    evidence(foundry, ["save_and_publish", "save", "save_and_publish"])


@pytest.mark.parametrize(
    "problem", ["wrong-owner", "all", "invalid-mode", "missing", "switch", "upload", "runtime-rows", "unknown-table"]
)
def test_invalid_inline_action_table_never_replaces_a_published_screen(api: TestClient, problem: str) -> None:
    write(api, REGISTER, "original", publication())
    proposal = publication(1)
    config = _inline_ui(proposal)
    settings = config["inlineInput"]
    if problem == "wrong-owner":
        proposal["metadata"]["definition"]["page"]["sections"][0]["widgets"][1]["kind"] = "buttonGroup"
    elif problem == "all":
        config["actionSource"] = None
    elif problem == "invalid-mode":
        settings["layout"] = "sql"
    elif problem == "missing":
        del settings["canSwitch"]
    elif problem == "switch":
        settings["canSwitch"] = 1
    elif problem == "upload":
        settings["allowCsv"] = "true"
    elif problem == "runtime-rows":
        settings["values"] = ["not-layout-data"]
    else:
        config["actionSource"]["tableId"] = "absent"
    write(api, REGISTER, "bad-table", proposal, status=400)
    assert api.get(BASE + "?published=true").json()["publishedVersion"] == 1
    assert api.get(BASE).json()["revision"] == 1


def test_usage_only_links_readable_published_workshop_versions(api: TestClient, foundry: FoundryLite) -> None:
    prepare_indexed_demo(foundry)
    pid, grant = project(api)
    lookup = "/api/ontology/resources/object_type/Order/dependents"

    def linked(headers: dict | None = None) -> list[dict]:
        response = api.get(lookup, headers=headers or {})
        assert response.status_code == 200, response.text
        assert MARKER not in response.text and NOTE not in response.text
        return response.json()["workshopModules"]

    draft = save()
    _orders_ui(draft)
    write(api, SAVE, "draft", {**draft, "projectId": pid})
    assert linked() == []
    publish = publication(1, "Public app")
    _orders_ui(publish)
    rid = write(api, REGISTER, "publish", publish)["resource"]["rid"]
    write(api, SAVE, "private", save(2))
    expected = [
        {
            "sourceRef": REF,
            "displayName": "Public app",
            "publishedVersion": 2,
            "path": "/workshop/orders?view=published",
            "widgetCount": 2,
            "actionWidgetCount": 1,
        }
    ]
    assert linked() == expected
    assert linked(OTHER) == []
    write(api, grant, "read", {"role": "viewer"}, method="PUT")
    assert linked(OTHER) == expected
    scoped = RequestContext(actor_user_id="anna", roles=("data_engineer",), application_id="tool")
    assert not foundry.ontology.resource_dependents("object_type", "Order", ctx=scoped)["workshopModules"]
    write(api, grant, "revoke", method="DELETE")
    assert linked(OTHER) == []
    path = f"/api/resources/{rid}"
    write(api, path + "/trash", "trash")
    assert linked() == []
    write(api, path + "/restore", "restore")
    assert linked() == expected
    write(api, REGISTER, "remove", publication(3))
    assert linked() == []
