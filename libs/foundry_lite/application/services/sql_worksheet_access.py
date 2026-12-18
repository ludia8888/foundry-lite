"""Apply the same active-project and file type requirements for worksheet listing and reading."""

from __future__ import annotations

from foundry_lite.application.ports import ResourceCatalogRepository, ResourceRow, TransactionContext
from foundry_lite.application.ports.sql_worksheet_repository import WorksheetRow
from foundry_lite.application.services.resource_browser import visible_projects
from foundry_lite.application.services.resource_catalog_access import project_with_role
from foundry_lite.application.services.resource_catalog_policy import can_read, require_project_role
from foundry_lite.application.services.resource_catalog_service import ResourceCatalogService
from foundry_lite.application.services.resource_catalog_tree import require_active
from foundry_lite.application.services.sql_worksheet_documents import WORKSHEET_TYPE, AccessibleSheet, WorksheetList
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import NotFound


def visible_files(
    repo: ResourceCatalogRepository, conn: TransactionContext, ctx: RequestContext
) -> tuple[dict[str, ResourceRow], set[str]]:
    projects = visible_projects(repo, conn, ctx)
    rights = {p["id"]: role for p, role in projects if p["status"] == "active" and can_read(role)}
    resources = repo.list_resources(
        transaction=conn,
        tenant_id=ctx.tenant_id,
        project_ids=list(rights),
        folder_id=None,
        include_trashed=False,
    )
    entries = {item["rid"]: item for item in resources if _is_worksheet(item)}
    editors = {pid for pid, role in rights.items() if role in {"owner", "editor"}}
    return entries, editors


def sheet_access(
    catalog: ResourceCatalogService,
    conn: TransactionContext,
    ctx: RequestContext,
    row: WorksheetRow,
    *,
    can_write: bool,
    is_write: bool,
) -> AccessibleSheet:
    rid = row["resource_rid"]
    if rid is None:
        return AccessibleSheet(row, None, can_write)
    resource = catalog._resource_by_rid(conn, ctx, rid)
    if not _is_worksheet(resource) or resource["source_ref"] != row["id"]:
        raise NotFound("worksheet not found")
    project, role = project_with_role(catalog, conn, ctx, resource["project_id"])
    require_project_role(role, "editor" if is_write else "viewer", project_id=resource["project_id"])
    require_active(project["status"])
    require_active(resource["status"])
    return AccessibleSheet(row, resource, can_write and role in {"owner", "editor"})


def library(
    rows: list[WorksheetRow], entries: dict[str, ResourceRow], editors: set[str], can_write: bool
) -> WorksheetList:
    items = []
    for row in rows[:200]:
        resource = entries.get(row["resource_rid"] or "")
        if row["resource_rid"] and (resource is None or resource["source_ref"] != row["id"]):
            continue
        editable = resource is None or resource["project_id"] in editors
        items.append(AccessibleSheet(row, resource, can_write and editable).summary())
    return WorksheetList(items=items, hasMore=len(rows) > 200, canCreate=can_write)


def _is_worksheet(item: ResourceRow) -> bool:
    return item["resource_type"] == WORKSHEET_TYPE and item["source_surface"] == WORKSHEET_TYPE
