"""SQL worksheet access, per-user draft concurrency and transaction evidence."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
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

BASE = "/api/sql/worksheets"
AUTHOR = {"X-Tenant-ID": "tenant-demo", "X-User-ID": "anna", "X-Roles": "data_engineer"}
OTHER = {"X-User-ID": "bert"}
VIEWER = {**OTHER, "X-Roles": "viewer"}
MARKER = "worksheet-private-literal"
DOC = {"sql": f"SELECT '{MARKER}' AS label", "sampleRows": 50, "limit": 100, "versions": {"clean.orders": "v3"}}
NEW = {"name": "Test sheet", "document": DOC}
EDITED = {**DOC, "sql": "SELECT 20 AS value"}


@pytest.fixture
def api(foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setattr(runtime, "foundry", foundry)
    return TestClient(app, headers=AUTHOR)


def update(version: int = 1, draft: str | None = None, document: dict | None = EDITED) -> dict[str, Any]:
    return {"document": document, "expectedVersion": version, "expectedDraftRevision": draft}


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
    return BASE + "/" + receipt["worksheetId"]


def project(api: TestClient) -> tuple[dict, str]:
    pid = write(api, "/api/projects", "project", {"displayName": "Team"}, method="POST")["project"]["id"]
    return {**NEW, "projectId": pid}, f"/api/projects/{pid}/grants/user/bert"


def evidence(foundry: FoundryLite, expected: list[str]) -> None:
    with foundry.engine.begin() as conn:
        for table in (db.audit_events, db.outbox_events):
            rows = conn.execute(select(table).where(table.c.event_type.like("sql.worksheet.%"))).mappings().all()
            assert sorted(r["event_type"] for r in rows) == sorted("sql.worksheet." + action for action in expected)
            assert MARKER not in str(rows) and "clean.orders" not in str(rows)
        receipts = conn.execute(select(db.resource_idempotency_records)).mappings().all()
        assert MARKER not in str(receipts) and "clean.orders" not in str(receipts)


def test_private_worksheet_is_not_a_file_and_even_a_different_admin_cannot_open_it(
    api: TestClient, foundry: FoundryLite
) -> None:
    path = create(api)
    assert create(api) == path
    write(api, BASE, "new", {**NEW, "name": "another"}, method="POST", status=409)
    assert api.get(path).json()["document"] == DOC
    listed = api.get(BASE)
    assert MARKER not in listed.text and listed.json()["items"][0]["rid"] is None
    assert api.get("/api/resources/browser").json()["items"] == []
    for headers in (OTHER, {**OTHER, "X-Roles": "admin"}, {"X-Tenant-ID": "other"}):
        assert api.get(BASE, headers=headers).json()["items"] == []
        assert api.get(path, headers=headers).status_code == 404
        write(api, path, "hidden", update(), headers=headers, status=404)
    assert api.get(BASE, headers=VIEWER).json()["canCreate"] is False
    write(api, BASE, "no-write", NEW, headers=VIEWER, method="POST", status=403)
    with pytest.raises(PermissionDenied):
        foundry.worksheets.list_worksheets(ctx=replace(demo_admin_context(), application_id="external"))
    evidence(foundry, ["created"])


def test_personal_edits_do_not_change_the_saved_version_and_restore_appends_history(
    api: TestClient, foundry: FoundryLite
) -> None:
    path = create(api)
    draft = write(api, path + "/draft", "draft", update())
    assert draft == write(api, path + "/draft", "draft", update())
    pending = api.get(path).json()
    assert pending["document"] == DOC and len(pending["history"]) == 1
    assert pending["draft"]["document"] == EDITED
    assert api.get(path + "?version=1").json()["draft"] is None
    write(api, path + "/draft", "stale", update(), status=409)
    write(api, path, "no-rev", update(), status=409)
    revision = draft["draftRevision"]
    changed = write(api, path + "/draft", "more", update(draft=revision))
    write(api, path, "stale-rev", update(draft=revision), status=409)
    save = update(draft=changed["draftRevision"])
    receipt = write(api, path, "save", save)
    assert receipt["version"] == 2 and write(api, path, "save", save) == receipt
    assert api.get(path).json()["draft"] is None
    write(api, path, "conflict", save, status=409)
    restore = {**update(2, document=None), "restoreVersion": 1}
    assert write(api, path, "restore", restore)["version"] == 3
    latest = api.get(path).json()
    assert latest["document"] == DOC
    assert [r["version"] for r in latest["history"]] == [3, 2, 1]
    assert latest["history"][0]["restoredFrom"] == 1
    assert api.get(path + "?version=2").json()["document"] == EDITED
    assert len(api.get(path + "?before=2").json()["history"]) == 1
    evidence(foundry, ["created", "draft.saved", "draft.saved", "saved", "restored"])


def test_project_grants_are_live_and_drafts_never_cross_users_or_project_views(api: TestClient) -> None:
    body, grant = project(api)
    path = create(api, body)
    assert api.get(path, headers=OTHER).status_code == 403
    write(api, grant, "read", {"role": "viewer"})
    assert api.get(path, headers=VIEWER).json()["worksheet"]["canEdit"] is False
    assert api.get(path, headers=OTHER).json()["document"] == DOC
    write(api, path, "rejected", update(), headers=OTHER, status=403)
    write(api, grant, "edit", {"role": "editor"})
    write(api, path, "no-role", update(), headers=VIEWER, status=403)
    draft = write(api, path + "/draft", "mine", update())
    assert api.get(path, headers=OTHER).json()["draft"] is None
    file = api.get("/api/resources/browser", headers=OTHER).json()["items"][0]
    assert file["resourceType"] == "sql_worksheet" and file["sourceRef"] == path.split("/")[-1]
    assert file["metadata"] == {} and MARKER not in str(file)
    saved = write(api, path, "other", update(), headers=OTHER)
    assert saved["version"] == 2
    assert api.get(path).json()["draft"]["baseVersion"] == 1
    write(api, path, "keep", update(2, draft["draftRevision"]), status=409)
    write(api, path + "/draft", "discard", update(2, draft["draftRevision"], None))
    assert api.get(path).json()["draft"] is None
    write(api, grant, "revoke", method="DELETE")
    write(api, path, "other", update(), headers=OTHER, status=403)
    assert api.get(path, headers=OTHER).status_code == 403
    assert api.get(BASE, headers=OTHER).json()["items"] == []
    write(api, "/api/resources/" + file["rid"] + "/trash", "trash", method="POST")
    assert api.get(path).status_code == 409 and api.get(BASE).json()["items"] == []
    write(api, "/api/resources/" + file["rid"] + "/restore", "restore-file", method="POST")
    assert api.get(path).json()["document"] == EDITED


def test_rejects_unprotected_writes_and_result_payloads(api: TestClient) -> None:
    assert api.post(BASE, json=NEW).status_code == 422
    for data in ({**NEW, "rows": [{"a": 1}]}, {**NEW, "document": {**DOC, "result": 1}}):
        write(api, BASE, "invalid", data, method="POST", status=422)
    for body in (
        {**NEW, "folderId": "orphan"},
        {**NEW, "document": {**DOC, "sql": " "}},
        {**NEW, "document": {**DOC, "versions": {"raw.t": "../secret"}}},
    ):
        write(api, BASE, "bad", body, method="POST", status=400)
    path = create(api)
    write(api, path, "broken", {**update(), "restoreVersion": 1}, status=400)
    write(api, path, "missing", update(document=None), status=400)
    write(api, path, "corrupt", {**update(document=None), "restoreVersion": 1}, status=400)
    assert api.get(path + "?version=9").status_code == 404


def test_version_pages_advance_exclusively_and_never_carry_query_text(api: TestClient) -> None:
    path = create(api)
    for head in range(1, 53):
        write(api, path, f"v{head + 1}", update(version=head, document={**DOC, "sql": f"select {head + 1}"}))
    latest = api.get(path).json()
    assert latest["version"] == 53 and latest["hasMoreHistory"]
    assert [r["version"] for r in latest["history"]] == list(range(53, 3, -1))
    assert "document" not in str(latest["history"]) and MARKER not in str(latest["history"])
    older = api.get(path, params={"version": 2, "before": 4}).json()
    assert older["document"]["sql"] == "select 2" and not older["hasMoreHistory"]
    assert [r["version"] for r in older["history"]] == [3, 2, 1]
    assert api.get(path, params={"before": 1}).json()["history"] == []
    assert api.get(path, params={"version": 1}).json()["document"] == DOC


def test_two_editors_cannot_overwrite_each_other_even_with_distinct_request_keys(api: TestClient) -> None:
    body, grant = project(api)
    path = create(api, body)
    write(api, grant, "share", {"role": "editor"})

    def compete(index: int) -> tuple[int, str]:
        sql = "SELECT " + str(index)
        headers = {"Idempotency-Key": f"submit-{index}", **(OTHER if index else {})}
        response = api.put(path, json=update(document={**DOC, "sql": sql}), headers=headers)
        return (response.status_code, sql)

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = sorted(pool.map(compete, range(2)))
    assert [status for status, _ in results] == [200, 409]
    current = api.get(path).json()
    assert current["document"]["sql"] == results[0][1]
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
        write(api, path, "one", update(), status=409)
    assert api.get(path).json()["version"] == 1
    evidence(foundry, ["created"])
    with ThreadPoolExecutor(max_workers=2) as pool:
        saves = list(pool.map(lambda _: write(api, path, "one", update()), range(2)))
    assert saves[0] == saves[1] and saves[0]["version"] == 2
    evidence(foundry, ["created", "saved"])
