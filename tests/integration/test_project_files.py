"""Project navigation, grant enforcement, and reversible folder edits via the actual public API."""

from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.domain.context import demo_admin_context
from foundry_lite.infrastructure import schema as db
from foundry_lite_api import runtime
from foundry_lite_api.main import app
from sqlalchemy import select

BROWSE = "/api/resources/browser"


@pytest.fixture
def api(foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setattr(runtime, "foundry", foundry)
    return TestClient(app, headers={"X-User-ID": "owner", "X-Tenant-ID": "tenant-demo", "X-Roles": "data_engineer"})


def write(
    client: TestClient,
    path: str,
    key: str,
    *,
    method: str = "POST",
    user: str = "owner",
    code: int = 200,
    **values: Any,
) -> dict:
    result = client.request(method, path, json=values, headers={"Idempotency-Key": key, "X-User-ID": user})
    assert result.status_code == code, result.text
    return result.json()


def view(client: TestClient, user: str = "owner", *, trash: bool = False, tenant: str = "tenant-demo") -> dict:
    result = client.get(BROWSE, params={"includeTrashed": trash}, headers={"X-User-ID": user, "X-Tenant-ID": tenant})
    assert result.status_code == 200, result.text
    return result.json()


def project(client: TestClient, name: str = "Budget", user: str = "owner") -> dict:
    return write(client, "/api/projects", "create-" + name, user=user, displayName=name)["project"]


def folder(client: TestClient, pid: str, name: str, parent: str | None = None) -> dict:
    return write(client, f"/api/projects/{pid}/folders", "folder-" + name, displayName=name, parentFolderId=parent)[
        "folder"
    ]


def register(client: TestClient, pid: str, name: str, parent: str | None = None) -> dict:
    return write(
        client,
        "/api/resources/register",
        "file-" + name,
        projectId=pid,
        folderId=parent,
        displayName=name,
        sourceSurface="document",
        sourceRef=name,
        resourceType="report",
    )["resource"]


def grant(api: TestClient, pid: str, user: str, role: str, *, code: int = 200) -> None:
    write(
        api, f"/api/projects/{pid}/grants/user/{user}", "grant-" + pid + user + role, role=role, method="PUT", code=code
    )


def receipt_counts(foundry: FoundryLite, event_type: str) -> tuple[int, ...]:
    with foundry.engine.begin() as conn:
        return tuple(
            len(list(conn.execute(select(table).where(table.c.event_type == event_type))))
            for table in (db.audit_events, db.outbox_events)
        )


def test_workspace_is_filtered_per_project_user_and_tenant(api: TestClient, foundry: FoundryLite) -> None:
    shared = project(api)
    pid = shared["id"]
    hidden = project(api, "Private")
    folder(api, pid, "Visible")
    folder(api, hidden["id"], "Secret")
    item = register(api, pid, "report")
    register(api, hidden["id"], "hidden report")
    grant(api, pid, "reader", "viewer")
    grant(api, pid, "discover", "discoverer")
    assert view(api, "other") == {"projects": [], "folders": [], "items": []}
    assert not view(api, tenant="unrelated")["projects"]
    discovered = view(api, "discover")
    assert len(discovered["projects"]) == 1 and not discovered["folders"] and not discovered["items"]
    assert [p["id"] for p in view(api, "reader")["projects"]] == [pid]
    assert [f["displayName"] for f in view(api, "reader")["folders"]] == ["Visible"]
    path = f"/api/resources/{item['rid']}/favorite"
    write(api, path, "reader-star", method="PUT", user="reader")
    assert view(api, "reader")["items"] == [{**item, "isFavorite": True}]
    assert all(not row["isFavorite"] for row in view(api)["items"])
    write(api, path, "reader-star", method="PUT", user="other", code=409)
    revoke = f"/api/projects/{pid}/grants/user/reader"
    write(api, revoke, "denied", method="DELETE", user="reader", code=403)
    removed = write(api, revoke, "remove", method="DELETE")
    assert removed["grant"]["principalId"] == "reader"
    assert write(api, revoke, "remove", method="DELETE") == removed
    assert receipt_counts(foundry, "project.grant.revoked") == (1, 1)
    assert not view(api, "reader")["items"]
    write(api, path, "reader-star", method="PUT", user="reader", code=403)
    write(api, f"/api/projects/{pid}/grants/user/owner", "last", method="DELETE", code=409)
    grant(api, pid, "owner", "editor", code=409)
    assert view(api)["projects"][0]["role"] == "owner"


def test_documentation_tags_and_pins_are_guarded_by_revision_and_audit(api: TestClient, foundry: FoundryLite) -> None:
    entry = project(api)
    pid = entry["id"]
    grant(api, pid, "reader", "viewer")
    grant(api, pid, "writer", "editor")
    grant(api, pid, "discover", "discoverer")
    path = f"/api/projects/{pid}/entries/{entry['rid']}"
    fields = {
        "entryType": "project",
        "expectedUpdatedAt": entry["updatedAt"],
        "displayName": "Monthly Review",
        "description": "Q1",
        "coverMarkdown": "## Revenue\nNew plan",
        "tags": [" Q1 ", "Q1", "Reviewed"],
    }
    write(api, path, "viewer-update", method="PATCH", user="reader", code=403, **fields)
    receipt = write(api, path, "writer-update", method="PATCH", user="writer", **fields)
    assert set(receipt["changedFields"]) == {"displayName", "description", "coverMarkdown", "tags"}
    assert "New plan" not in str(receipt)
    assert write(api, path, "writer-update", method="PATCH", user="writer", **fields) == receipt
    write(api, path, "other-update", method="PATCH", code=409, **fields)
    assert receipt_counts(foundry, "catalog.entry.updated") == (1, 1)
    current = view(api, "reader")["projects"][0]
    assert current["metadata"]["tags"] == ["Q1", "Reviewed"]
    assert current["updatedAt"] == receipt["updatedAt"]
    assert current["displayName"] == "Monthly Review" and current["description"] == "Q1"
    assert "Revenue" not in str(view(api, "discover"))
    assert current["metadata"]["coverMarkdown"] == fields["coverMarkdown"]
    item = register(api, pid, "financial")
    item_path = f"/api/projects/{pid}/entries/{item['rid']}"
    write(
        api,
        item_path,
        "pin",
        method="PATCH",
        entryType="resource",
        expectedUpdatedAt=item["updatedAt"],
        isPinned=True,
        displayName="Revenue",
    )
    current_item = view(api, "reader")["items"][0]
    assert current_item["metadata"]["isPinned"] and current_item["sourceRef"] == "financial"
    write(
        api,
        item_path,
        "bad-fields",
        method="PATCH",
        code=400,
        entryType="resource",
        expectedUpdatedAt=current_item["updatedAt"],
        coverMarkdown="private",
    )
    write(
        api,
        item_path,
        "unknown-fields",
        method="PATCH",
        code=422,
        entryType="resource",
        expectedUpdatedAt=current_item["updatedAt"],
        role="owner",
    )
    section = folder(api, pid, "Quarterly")
    write(
        api,
        f"/api/projects/{pid}/entries/{section['rid']}",
        "folder-cover",
        method="PATCH",
        entryType="folder",
        expectedUpdatedAt=section["updatedAt"],
        coverMarkdown="## Overview",
        isPinned=True,
    )
    assert view(api, "reader")["folders"][0]["metadata"]["coverMarkdown"] == "## Overview"


def test_folder_subtree_trash_only_restores_items_removed_together(api: TestClient, foundry: FoundryLite) -> None:
    pid = project(api)["id"]
    root = folder(api, pid, "Finance")
    nested = folder(api, pid, "Reports", root["id"])
    unrelated = folder(api, pid, "Other")
    current = register(api, pid, "current", nested["id"])
    old = register(api, pid, "old", nested["id"])
    register(api, pid, "untouched", unrelated["id"])
    root_path = f"/api/projects/{pid}/folders/{root['id']}"
    for candidate in (root, nested):
        write(api, root_path + "/move", "cycle-" + candidate["id"], code=400, parentFolderId=candidate["id"])
    write(api, f"/api/resources/{old['rid']}/trash", "old")
    sent = write(api, root_path + "/trash", "trash-all")
    assert sent["affected"] == {"folders": 2, "resources": 1}
    assert write(api, root_path + "/trash", "trash-all") == sent
    assert receipt_counts(foundry, "project.folder.trashed") == (1, 1)
    after = view(api)
    assert [f["id"] for f in after["folders"]] == [unrelated["id"]]
    assert [r["displayName"] for r in after["items"]] == ["untouched"]
    assert len(view(api, trash=True)["items"]) == 3
    write(api, f"/api/resources/{current['rid']}/restore", "restore-leaf", code=409)
    write(api, f"/api/resources/{old['rid']}/restore", "restore-old", code=400)
    write(api, root_path + "/move", "move-deleted", code=409, parentFolderId=unrelated["id"])
    assert write(api, root_path + "/restore", "restore-root")["affected"] == sent["affected"]
    assert {r["displayName"] for r in view(api)["items"]} == {"untouched", "current"}
    assert next(r for r in view(api)["items"] if r["rid"] == current["rid"])["folderId"] == nested["id"]
    write(api, f"/api/resources/{old['rid']}/restore", "restore-old")
    assert len(view(api)["items"]) == 3


def test_cross_project_move_needs_source_owner_and_destination_editor(api: TestClient) -> None:
    pid = project(api)["id"]
    other = project(api, "Second", "editor")["id"]
    item = register(api, pid, "income")
    grant(api, pid, "editor", "editor")
    move = f"/api/resources/{item['rid']}/move"
    write(api, move, "move-deny", projectId=other, user="editor", code=403)
    write(
        api,
        "/api/resources/register",
        "reclaim",
        projectId=other,
        displayName="Hijack",
        sourceSurface="document",
        sourceRef="income",
        resourceType="report",
        user="editor",
        code=403,
    )
    write(api, move, "move-no-rights", projectId=other, code=403)
    assert view(api)["items"][0]["displayName"] == "income"
    write(api, f"/api/projects/{other}/grants/user/owner", "grant-edit", role="editor", method="PUT", user="editor")
    result = write(api, move, "move", projectId=other)
    assert result["resource"]["projectId"] == other
    assert result["resource"]["rid"] == item["rid"]


def test_file_reference_rechecks_both_sides_without_copying_source_metadata(
    api: TestClient, foundry: FoundryLite
) -> None:
    src = project(api, "Research")["id"]
    dst = project(api, "Team")["id"]
    item = register(api, src, "internal financial planning")
    url = f"/api/projects/{dst}/references"
    link = {"kind": "file", "target": item["rid"], "displayName": "Quarterly report"}
    grant(api, dst, "writer", "editor")
    grant(api, dst, "viewer", "viewer")
    grant(api, src, "viewer", "viewer")
    write(api, url, "viewer-denied", user="viewer", code=403, **link)
    write(api, url, "source-denied", user="writer", code=403, **link)
    grant(api, src, "writer", "viewer")
    created = write(api, url, "create-ref", user="writer", **link)
    assert write(api, url, "create-ref", user="writer", **link) == created
    assert item["rid"] not in str(created) and "referenceTarget" not in str(created)
    assert receipt_counts(foundry, "project.reference.added") == (1, 1)
    write(api, url, "other-ref", code=409, **link)
    rid = created["resource"]["rid"]
    resolve = f"/api/resources/{rid}/reference"
    assert api.get(resolve, headers={"X-User-ID": "viewer"}).json() == {
        "kind": "file",
        "rid": item["rid"],
        "projectId": src,
    }
    assert api.get(resolve, headers={"X-User-ID": "outside"}).status_code == 403
    assert api.get(resolve, headers={"X-Tenant-ID": "elsewhere"}).status_code == 404
    write(api, f"/api/projects/{src}/grants/user/viewer", "remove-viewer", method="DELETE")
    recipient = {"X-User-ID": "viewer"}
    denied = api.get(resolve, headers=recipient)
    assert denied.status_code == 403 and src not in denied.text
    assert item["rid"] not in str(view(api, "viewer")) and item["displayName"] not in str(view(api, "viewer"))
    write(api, f"/api/resources/{item['rid']}/trash", "archive-origin")
    assert api.get(resolve).status_code == 409
    write(api, f"/api/resources/{item['rid']}/restore", "recover-origin")
    assert api.get(resolve).status_code == 200
    write(api, f"/api/resources/{rid}/trash", "remove-link")
    assert api.get(resolve).status_code == 409
    assert api.get(f"/api/resources/{item['rid']}").json()["resource"]["status"] == "active"
    write(api, f"/api/resources/{rid}/restore", "recover-link")
    assert api.get(resolve).status_code == 200
    assert receipt_counts(foundry, "project.reference.added") == (1, 1)
    write(api, f"/api/projects/{dst}/grants/user/writer", "remove-writer", method="DELETE")
    write(api, url, "create-ref", user="writer", code=403, **link)


def test_no_self_references_chains_forged_targets_or_cross_project_moves(api: TestClient) -> None:
    pid = project(api, "Source")["id"]
    other = project(api, "Destination")["id"]
    source = register(api, pid, "Specification")
    link = {"kind": "file", "target": source["rid"], "displayName": "Read me"}
    write(api, f"/api/projects/{pid}/references", "self", code=400, **link)
    ref = write(api, f"/api/projects/{other}/references", "valid", **link)["resource"]
    write(api, f"/api/projects/{pid}/references", "chain", code=400, **{**link, "target": ref["rid"]})
    write(api, f"/api/resources/{ref['rid']}/move", "change-target-project", projectId=pid, code=400)
    write(
        api,
        "/api/resources/register",
        "fake",
        code=400,
        displayName="Poison",
        projectId=pid,
        sourceSurface="project_reference",
        resourceType="file_reference",
        sourceRef="private",
        metadata={"referenceTarget": source["rid"]},
    )
    write(
        api,
        f"/api/projects/{other}/references",
        "unknown",
        kind="file",
        target="ri.missing",
        displayName="Invalid",
        code=404,
    )
    assert len(view(api)["items"]) == 2


def test_bookmark_never_grants_data_access(api: TestClient, foundry: FoundryLite) -> None:
    dataset = foundry.datasets.create("raw.invoice_summary", ctx=demo_admin_context(), classification="RESTRICTED")
    pid = project(api, "Orders")["id"]
    location = folder(api, pid, "Analyses")
    url = f"/api/projects/{pid}/references"
    link = {"kind": "dataset", "target": dataset["id"], "displayName": "Invoices", "folderId": location["id"]}
    grant(api, pid, "analyst", "editor")
    restricted = {"X-User-ID": "analyst", "X-Roles": "viewer"}
    assert api.post(url, headers={**restricted, "Idempotency-Key": "denied"}, json=link).status_code == 403
    result = write(api, url, "dataset-link", **link)["resource"]
    assert result["folderId"] == location["id"] and result["resourceType"] == "dataset_link"
    assert dataset["id"] not in str(result)
    resolve = f"/api/resources/{result['rid']}/reference"
    assert api.get(resolve).json() == {
        "kind": "dataset",
        "datasetId": dataset["id"],
        "datasetRef": "raw.invoice_summary",
    }
    assert api.get(resolve, headers=restricted).status_code == 403
    assert api.get(resolve, headers={"X-User-ID": "analyst", "X-Roles": "data_engineer"}).status_code == 200
    write(api, url, "bad-id", code=404, **{**link, "target": "not-a-dataset"})
