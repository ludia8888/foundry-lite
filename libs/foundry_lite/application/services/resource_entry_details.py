"""Version-checked user edits to catalog names, documentation, tags and project pins."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Literal

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.resource_catalog_repository import (
    PrincipalType,
    ProjectFolderRow,
    ProjectRow,
    ResourceRow,
)
from foundry_lite.application.services.resource_browser import require_another_owner
from foundry_lite.application.services.resource_catalog_mutations import ResourceCatalogMutationHost, _record
from foundry_lite.application.services.resource_catalog_payloads import grant_payload, require_text
from foundry_lite.application.services.resource_catalog_tree import require_active
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, NotFound, ValidationFailed

type EntryKind = Literal["project", "folder", "resource"]
type Entry = ProjectRow | ProjectFolderRow | ResourceRow


@dataclass(frozen=True)
class CatalogEdit:
    project_id: str
    rid: str
    expected_updated_at: str
    entry_type: EntryKind
    display_name: str | None = None
    description: str | None = None
    cover_markdown: str | None = None
    tags: tuple[str, ...] | None = None
    is_pinned: bool | None = None

    def changes(self) -> dict[str, object]:
        data: dict[str, object] = {}
        if self.display_name is not None:
            data["displayName"] = _short_text(self.display_name, 200, "displayName")
        if self.description is not None:
            data["description"] = _bounded_text(self.description, 4096, "description")
        data.update(self._documentation_fields())
        if not data:
            raise ValidationFailed("provide at least one field to update")
        return data

    def _documentation_fields(self) -> dict[str, object]:
        data: dict[str, object] = {}
        if self.cover_markdown is not None:
            if self.entry_type == "resource":
                raise ValidationFailed("only folders and projects have a cover page")
            data["coverMarkdown"] = _bounded_text(self.cover_markdown, 65_536, "coverMarkdown")
        if self.tags is not None:
            if len(self.tags) > 32:
                raise ValidationFailed("at most 32 tags are allowed")
            data["tags"] = list(dict.fromkeys(_short_text(t, 64, "tag") for t in self.tags))
        if self.is_pinned is not None:
            if self.entry_type == "project":
                raise ValidationFailed("pin a folder or resource inside a project")
            data["isPinned"] = self.is_pinned
        return data


def _short_text(text: str, limit: int, field: str) -> str:
    value = require_text(text, field)
    if any(ord(c) < 32 for c in value):
        raise ValidationFailed("control characters are not allowed", details={"field": field})
    return _bounded_text(value, limit, field)


def _bounded_text(text: str, limit: int, field: str) -> str:
    if len(text) > limit or "\x00" in text:
        raise ValidationFailed("invalid text", details={"field": field, "maxLength": limit})
    return text


def _entry(svc: ResourceCatalogMutationHost, conn: TransactionContext, ctx: RequestContext, edit: CatalogEdit) -> Entry:
    project = svc._require_project(conn, ctx, edit.project_id, "editor")
    if edit.entry_type == "project" and project["rid"] == edit.rid:
        return project
    if edit.entry_type == "folder":
        rows = svc.resource_catalog_repository.list_folders(
            transaction=conn, tenant_id=ctx.tenant_id, project_id=edit.project_id, include_trashed=True
        )
        for folder in rows:
            if folder["rid"] == edit.rid:
                return folder
    if edit.entry_type == "resource":
        row = svc._resource_by_rid(conn, ctx, edit.rid)
        if row["project_id"] == edit.project_id:
            return row
    raise NotFound("entry not found in this project")


def _values(kind: EntryKind, old: Entry, changes: Mapping[str, object], now: str) -> dict[str, object]:
    metadata = dict(old["metadata"])
    values: dict[str, object] = {"updated_at": now}
    for field, value in changes.items():
        if field == "displayName":
            values["display_name"] = value
            if kind == "resource":
                metadata["customName"] = True
        elif field == "description" and kind == "project":
            values["description"] = value
        else:
            metadata[field] = value
    values["metadata"] = metadata
    return values


def _write_entry(
    svc: ResourceCatalogMutationHost,
    conn: TransactionContext,
    ctx: RequestContext,
    kind: EntryKind,
    row_id: str,
    values: Mapping[str, object],
) -> Entry:
    repo = svc.resource_catalog_repository
    entry: Entry | None
    if kind == "project":
        entry = repo.update_project(transaction=conn, tenant_id=ctx.tenant_id, project_id=row_id, values=values)
    elif kind == "folder":
        entry = repo.update_folder(transaction=conn, tenant_id=ctx.tenant_id, folder_id=row_id, values=values)
    else:
        entry = repo.update_resource(transaction=conn, tenant_id=ctx.tenant_id, resource_id=row_id, values=values)
    if not entry:
        raise ConflictDetected("catalog entry changed")
    return entry


def edit_entry_mutation(
    svc: ResourceCatalogMutationHost,
    conn: TransactionContext,
    ctx: RequestContext,
    edit: CatalogEdit,
    now: str,
    key: str,
) -> dict[str, object]:
    old = _entry(svc, conn, ctx, edit)
    require_active(old["status"])
    if old["updated_at"] != edit.expected_updated_at:
        raise ConflictDetected(
            "the entry changed since it was opened", details={"rid": edit.rid, "currentUpdatedAt": old["updated_at"]}
        )
    changes = edit.changes()
    values = _values(edit.entry_type, old, changes, now)
    row = _write_entry(svc, conn, ctx, edit.entry_type, old["id"], values)
    result: dict[str, object] = {
        "rid": edit.rid,
        "projectId": edit.project_id,
        "entryType": edit.entry_type,
        "changedFields": sorted(changes),
        "updatedAt": row["updated_at"],
    }
    _record(svc, conn, ctx, "catalog.entry.updated", edit.entry_type, edit.rid, "update", result, key, now)
    return result


def revoke_grant_mutation(
    svc: ResourceCatalogMutationHost,
    conn: TransactionContext,
    ctx: RequestContext,
    project_id: str,
    kind: PrincipalType,
    principal_id: str,
    now: str,
    key: str,
) -> dict[str, object]:
    svc._require_project(conn, ctx, project_id, "owner")
    repo = svc.resource_catalog_repository
    grants = repo.list_project_grants(transaction=conn, tenant_id=ctx.tenant_id, project_id=project_id)
    row = next((g for g in grants if (g["principal_type"], g["principal_id"]) == (kind, principal_id)), None)
    if not row:
        raise NotFound("project grant not found")
    require_another_owner(grants, kind, principal_id)
    if not repo.delete_project_grant(
        transaction=conn, tenant_id=ctx.tenant_id, project_id=project_id, grant_id=row["id"]
    ):
        raise ConflictDetected("project membership changed")
    payload: dict[str, object] = {"grant": grant_payload(row)}
    _record(svc, conn, ctx, "project.grant.revoked", "project", project_id, "grant.revoke", payload, key, now)
    return payload
