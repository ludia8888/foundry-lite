"""Versioned exploration and list API permissions, visibility, race and rollback contracts."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.domain.context import demo_admin_context
from foundry_lite.domain.errors import PermissionDenied
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.repositories.runtime_repository import SqlAlchemyRuntimeRepository
from foundry_lite_api import runtime
from foundry_lite_api.main import app
from sqlalchemy import select
from sqlalchemy.engine import Connection

from tests.conftest import prepare_indexed_demo

BASE = "/api/explorations"
AUTHOR = {"X-Tenant-ID": "tenant-demo", "X-User-ID": "anna", "X-Roles": "data_engineer,finance"}
OTHER = {"X-User-ID": "bert"}
VIEWER = {**OTHER, "X-Roles": "viewer"}
MARKER = "private-criterion"
LAYOUT = {
    "view": "explore",
    "search": "100",
    "pills": [{"property": "amount", "op": "gte", "value": "1000"}],
    "sort": {"property": "amount", "direction": "desc"},
    "hiddenProperties": ["customerId"],
    "charts": [
        {"property": "status", "kind": "bar", "wide": True, "metric": "sum:amount", "stackBy": "customerId"},
        {"property": "region", "kind": "linked", "link": "OrderCustomer", "target": "Customer"},
    ],
    "comparison": {"basePills": [], "baseSearch": "", "condition": None, "side": "primary", "color": "#E47A35"},
}
DOC = {"description": MARKER, "layout": LAYOUT}
NEW = {"name": "Review totals", "kind": "exploration", "objectType": "Order", "document": DOC}
EDITED = {**DOC, "layout": {**LAYOUT, "search": "200"}}
MATCHING = {"mode": "matching", "filter": {"property": "customerId", "op": "eq", "value": "C-100"}}
LIST = {**NEW, "kind": "list", "document": MATCHING}


@pytest.fixture
def api(foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> TestClient:
    monkeypatch.setenv("FOUNDRY_LITE_HOME", str(tmp_path / "request-runtime"))
    prepare_indexed_demo(foundry)
    monkeypatch.setattr(runtime, "foundry", foundry)
    return TestClient(app, headers=AUTHOR)


def update(version: int = 1, document: dict | None = EDITED) -> dict[str, Any]:
    return {"document": document, "expectedVersion": version}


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


def create(api: TestClient, body: dict = NEW, key: str = "new") -> str:
    receipt = write(api, BASE, key, body, method="POST")
    assert receipt["version"] == 1 and "document" not in receipt
    return BASE + "/" + receipt["explorationId"]


def project(api: TestClient) -> tuple[dict, str]:
    pid = write(api, "/api/projects", "project", {"displayName": "Team"}, method="POST")["project"]["id"]
    return {**NEW, "projectId": pid}, f"/api/projects/{pid}/grants/user/bert"


def evidence(foundry: FoundryLite, expected: list[str]) -> None:
    with foundry.engine.begin() as conn:
        assert isinstance(conn, Connection)
        for table in (db.audit_events, db.outbox_events):
            rows = conn.execute(select(table).where(table.c.event_type.like("object.exploration.%"))).mappings().all()
            assert sorted(r["event_type"] for r in rows) == sorted(
                "object.exploration." + action for action in expected
            )
            assert MARKER not in str(rows) and "O-1001" not in str(rows)
        receipts = conn.execute(select(db.resource_idempotency_records)).mappings().all()
        assert MARKER not in str(receipts) and "O-1001" not in str(receipts)


def test_private_exploration_summary_has_no_document_and_even_an_admin_cannot_open_anothers(
    api: TestClient,
    foundry: FoundryLite,
) -> None:
    path = create(api)
    assert create(api) == path
    assert api.get(path, headers={**OTHER, "X-Roles": "admin"}).status_code == 404
    assert api.get(path, headers={"X-Tenant-ID": "another"}).status_code == 404
    assert api.get(BASE, headers=OTHER).json()["items"] == []
    summary = api.get(BASE).json()["items"][0]
    assert summary["createdByMe"] and summary["rid"] is None and summary["canEdit"]
    assert MARKER not in str(summary) and "objectIds" not in str(summary)
    assert api.get("/api/resources/browser").json()["items"] == []
    opened = api.get(path).json()
    assert opened["document"]["layout"]["charts"][1]["target"] == "Customer"
    assert opened["document"]["layout"]["charts"][0]["wide"] is True
    assert "isWide" not in opened["document"]["layout"]["charts"][0]
    assert opened["document"]["layout"]["comparison"] == LAYOUT["comparison"]
    assert opened["document"]["objectIds"] is None
    write(api, BASE, "new", LIST, method="POST", status=409)
    write(api, BASE, "new", NEW, method="POST", headers=OTHER, status=409)
    evidence(foundry, ["created"])
    with pytest.raises(PermissionDenied):
        foundry.explorations.list_explorations(ctx=replace(demo_admin_context(), application_id="external"))


def test_project_grants_review_trash_and_favorites_are_current_on_every_replay(api: TestClient) -> None:
    body, grant = project(api)
    path = create(api, body)
    assert api.get(path, headers=OTHER).status_code == 403
    write(api, grant, "read", {"role": "viewer"})
    assert api.get(path, headers=VIEWER).json()["exploration"]["canEdit"] is False
    write(api, path + "/versions", "not-editor", update(), method="POST", headers=OTHER, status=403)
    favorite = path + "/favorite"
    write(api, favorite, "mark", {"active": True}, headers=VIEWER)
    assert api.get(BASE, headers=VIEWER).json()["items"][0]["favorite"]
    assert not api.get(path).json()["exploration"]["favorite"]
    write(api, favorite, "unmark", {"active": False}, headers=VIEWER)
    assert not api.get(path, headers=OTHER).json()["exploration"]["favorite"]
    write(api, grant, "edit", {"role": "editor"})
    write(api, path + "/versions", "no-role", update(), method="POST", headers=VIEWER, status=403)
    assert write(api, path + "/versions", "edit-version", update(), method="POST", headers=OTHER)["version"] == 2
    file = next(
        x
        for x in api.get("/api/resources/browser", headers=OTHER).json()["items"]
        if x["sourceRef"] == path.split("/")[-1]
    )
    assert file["resourceType"] == "object_exploration" and file["metadata"] == {} and MARKER not in str(file)
    write(api, grant, "revoke", method="DELETE")
    write(api, favorite, "mark", {"active": True}, headers=VIEWER, status=403)
    write(api, path + "/versions", "edit-version", update(), method="POST", headers=OTHER, status=403)
    assert api.get(path, headers=OTHER).status_code == 403 and api.get(BASE, headers=OTHER).json()["items"] == []
    write(api, "/api/resources/" + file["rid"] + "/trash", "trash", method="POST")
    assert api.get(path).status_code == 409 and api.get(BASE).json()["items"] == []
    write(api, BASE, "new", body, method="POST", status=409)
    write(api, "/api/resources/" + file["rid"] + "/restore", "restore-file", method="POST")
    assert api.get(path).json()["document"]["layout"]["search"] == "200"


def test_static_membership_is_replaced_only_by_an_editor_and_restore_appends_a_version(
    api: TestClient, foundry: FoundryLite
) -> None:
    path = create(api, LIST)
    actual = api.get(path).json()
    assert actual["document"] == {"objectIds": ["O-1001", "O-1003"], "layout": None, "description": ""}
    assert "filter" not in str(actual)
    explicit = {"mode": "selected", "objectIds": ["O-1003", "O-1002"]}
    versions = path + "/versions"
    write(api, versions, "change-type", update(), method="POST", status=400)
    assert write(api, versions, "choose", update(document=explicit), method="POST")["version"] == 2
    assert api.get(path).json()["document"]["objectIds"] == explicit["objectIds"]
    write(api, versions, "old", update(document=MATCHING), method="POST", status=409)
    write(api, versions, "restore", {"expectedVersion": 2, "restoreVersion": 1}, method="POST")
    result = api.get(path).json()
    assert result["version"] == 3 and result["document"] == actual["document"]
    assert result["history"][0]["restoredFrom"] == 1 and "O-100" not in str(result["history"])
    assert api.get(path + "?version=2&before=2").json()["document"]["objectIds"] == explicit["objectIds"]
    assert api.get(path + "?version=9").status_code == 404
    assert api.get(path + "?before=1").json()["history"] == []
    evidence(foundry, ["created", "saved", "restored"])


def test_invalid_or_masked_filters_and_ambiguous_selections_cannot_expand_a_saved_result(api: TestClient) -> None:
    assert api.post(BASE, json=NEW).status_code == 422
    write(api, BASE, "results", {**NEW, "document": {**DOC, "rows": [1]}}, method="POST", status=422)
    write(api, BASE, "viewer", NEW, method="POST", headers=VIEWER, status=403)
    write(api, BASE, "folder", {**NEW, "folderId": "elsewhere"}, method="POST", status=400)
    invalid = [
        {},
        {"mode": "selected", "objectIds": ["O-1001", "O-1001"]},
        {"mode": "selected", "objectIds": ["missing"]},
        {**MATCHING, "objectIds": ["O-1001"]},
        {**MATCHING, "filter": {}},
        {**MATCHING, "filter": {"or": [MATCHING["filter"]] * 512}},
        {**MATCHING, "filter": {"property": "customerId", "op": "eq", "value": "C-100\x00"}},
        {"mode": "matching", "filter": {"property": "customerId", "op": "eq", "value": "none"}},
    ]
    for i, source in enumerate(invalid):
        write(api, BASE, f"invalid-{i}", {**LIST, "document": source}, method="POST", status=400)
    for i, patch in enumerate(
        [
            {"sort": {"property": "missing", "direction": "desc"}},
            {"charts": [{"kind": "linked", "property": "region", "link": "OrderCustomer", "target": "Order"}]},
            {"pills": [{"property": "amount", "op": "gte", "value": "NaN"}]},
        ]
    ):
        assert isinstance(patch, dict)
        body = {**NEW, "document": {"layout": {**LAYOUT, **patch}}}
        write(api, BASE, f"bad-{i}", body, method="POST", status=400)
    masked = {"X-Roles": "ops_manager"}
    sensitive = {"property": "margin", "op": "gte", "value": 1}
    write(
        api,
        BASE,
        "masked",
        {**LIST, "document": {"mode": "matching", "filter": sensitive}},
        method="POST",
        headers=masked,
        status=400,
    )
    assert api.get(BASE).json()["items"] == []
    secret_view = {"layout": {"view": "results", "pills": [{**sensitive, "value": "1"}]}}
    path = create(api, {**NEW, "document": secret_view})
    restricted = api.get(path, headers=masked)
    assert restricted.status_code == 400 and "pills" not in restricted.text


def test_two_editors_cannot_overwrite_each_other_even_with_distinct_request_keys(api: TestClient) -> None:
    body, grant = project(api)
    path = create(api, body)
    write(api, grant, "share", {"role": "editor"})

    def compete(index: int) -> tuple[int, str]:
        term = "input " + str(index)
        headers = {"Idempotency-Key": f"submit-{index}", **(OTHER if index else {})}
        response = api.post(
            path + "/versions", json=update(document={**DOC, "layout": {**LAYOUT, "search": term}}), headers=headers
        )
        return (response.status_code, term)

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = sorted(pool.map(compete, range(2)))
    assert [status for status, _ in results] == [200, 409]
    current = api.get(path).json()
    assert current["document"]["layout"]["search"] == results[0][1]
    assert current["version"] == 2 and len(current["history"]) == 2


def test_concurrent_retry_creates_one_version_and_an_outbox_failure_rolls_back(
    api: TestClient, foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch
) -> None:
    with ThreadPoolExecutor(max_workers=2) as pool:
        paths = list(pool.map(lambda _: create(api), range(2)))
    assert paths[0] == paths[1] and len(api.get(BASE).json()["items"]) == 1
    path = paths[0]
    with monkeypatch.context() as patch:
        patch.setattr(SqlAlchemyRuntimeRepository, "insert_outbox_event", lambda *a, **kw: False)
        write(api, path + "/versions", "one", update(), method="POST", status=409)
    assert api.get(path).json()["version"] == 1
    evidence(foundry, ["created"])
    with ThreadPoolExecutor(max_workers=2) as pool:
        saves = list(pool.map(lambda _: write(api, path + "/versions", "one", update(), method="POST"), range(2)))
    assert saves[0] == saves[1] and saves[0]["version"] == 2
    evidence(foundry, ["created", "saved"])


def test_matching_snapshot_crosses_pages_and_never_silently_truncates_an_oversized_set(
    api: TestClient,
    foundry: FoundryLite,
) -> None:
    table = db.object_records
    with foundry.engine.begin() as conn:
        assert isinstance(conn, Connection)
        template = dict(conn.execute(select(table).where(table.c.object_id == "O-1001")).mappings().one())

        def row(index: int) -> dict[str, object]:
            oid = f"bulk-{index:04d}"
            properties = {**template["properties"], "orderId": oid, "customerId": "bulk"}
            return {**template, "id": oid, "object_id": oid, "properties": properties, "base_properties": properties}

        for offset in range(0, 5000, 250):
            conn.execute(table.insert(), [row(i) for i in range(offset, offset + 250)])
    bulk = {**LIST, "document": {"mode": "matching", "filter": {"property": "customerId", "op": "eq", "value": "bulk"}}}
    path = create(api, bulk)
    identifiers = api.get(path).json()["document"]["objectIds"]
    assert len(identifiers) == 5000 and identifiers[0] == "bulk-0000" and identifiers[-1] == "bulk-4999"
    with foundry.engine.begin() as conn:
        assert isinstance(conn, Connection)
        conn.execute(table.insert(), row(5000))
    write(api, BASE, "overflow", bulk, method="POST", status=400)
    assert len(api.get(BASE).json()["items"]) == 1
    assert api.get(path).json()["document"]["objectIds"] == identifiers
    with foundry.engine.begin() as conn:
        assert isinstance(conn, Connection)
        conn.execute(table.update().where(table.c.id == "bulk-0000").values(deleted=True))
    assert api.get(path).json()["document"]["objectIds"] == identifiers[1:]
    with foundry.engine.begin() as conn:
        assert isinstance(conn, Connection)
        original = conn.execute(select(db.exploration_versions.c.document)).scalar_one()
    assert original["objectIds"] == identifiers
