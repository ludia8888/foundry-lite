"""Apply the same active-project and file type requirements for exploration listing and reading."""

from __future__ import annotations

from foundry_lite.application.ports import ResourceCatalogRepository, ResourceRow, TransactionContext
from foundry_lite.application.ports.exploration_repository import ExplorationRow
from foundry_lite.application.services.exploration_documents import (
    EXPLORATION_TYPE,
    AccessibleExploration,
    ExplorationList,
    ExplorationTarget,
)
from foundry_lite.application.services.resource_browser import visible_projects
from foundry_lite.application.services.resource_catalog_access import project_with_role
from foundry_lite.application.services.resource_catalog_policy import can_read, require_project_role
from foundry_lite.application.services.resource_catalog_records import resource_record
from foundry_lite.application.services.resource_catalog_service import ResourceCatalogService
from foundry_lite.application.services.resource_catalog_tree import require_active
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, NotFound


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
    entries = {item["rid"]: item for item in resources if _is_exploration(item)}
    editors = {pid for pid, role in rights.items() if role in {"owner", "editor"}}
    return entries, editors


def exploration_access(
    catalog: ResourceCatalogService,
    conn: TransactionContext,
    ctx: RequestContext,
    row: ExplorationRow,
    *,
    can_write: bool,
    is_write: bool,
) -> AccessibleExploration:
    rid = row["resource_rid"]
    if rid is None:
        return AccessibleExploration(row, None, can_write)
    resource = catalog._resource_by_rid(conn, ctx, rid)
    if not _is_exploration(resource) or resource["source_ref"] != row["id"]:
        raise NotFound("exploration not found")
    project, role = project_with_role(catalog, conn, ctx, resource["project_id"])
    require_project_role(role, "editor" if is_write else "viewer", project_id=resource["project_id"])
    require_active(project["status"])
    require_active(resource["status"])
    return AccessibleExploration(row, resource, can_write and role in {"owner", "editor"})


def library(
    rows: list[ExplorationRow],
    entries: dict[str, ResourceRow],
    editors: set[str],
    can_write: bool,
    actor_user_id: str,
    favorites: set[str],
) -> ExplorationList:
    items = []
    for row in rows[:200]:
        resource = entries.get(row["resource_rid"] or "")
        if row["resource_rid"] and (resource is None or resource["source_ref"] != row["id"]):
            continue
        editable = resource is None or resource["project_id"] in editors
        items.append(AccessibleExploration(row, resource, can_write and editable).summary(actor_user_id, favorites))
    return ExplorationList(items=items, hasMore=len(rows) > 200, canCreate=can_write)


def _is_exploration(item: ResourceRow) -> bool:
    return item["resource_type"] == EXPLORATION_TYPE and item["source_surface"] == EXPLORATION_TYPE


def new_resource(
    catalog: ResourceCatalogService,
    conn: TransactionContext,
    ctx: RequestContext,
    target: ExplorationTarget,
    exploration_id: str,
    now: str,
) -> str | None:
    if target.project_id is None:
        return None
    project = catalog._require_project(conn, ctx, target.project_id, "editor")
    require_active(project["status"])
    catalog._require_parent_folder(conn, ctx, target.project_id, target.folder_id)
    record = resource_record(
        ctx,
        resource_type=EXPLORATION_TYPE,
        source_surface=EXPLORATION_TYPE,
        source_ref=exploration_id,
        operations_path=None,
        project_id=target.project_id,
        folder_id=target.folder_id,
        display_name=target.name.strip(),
        metadata={},
        now=now,
    )
    item = catalog.resource_catalog_repository.upsert_resource(transaction=conn, record=record)
    return item["rid"]


def touch(
    catalog: ResourceCatalogService, conn: TransactionContext, ctx: RequestContext, item: ResourceRow, now: str
) -> None:
    updated = catalog.resource_catalog_repository.update_resource(
        transaction=conn, tenant_id=ctx.tenant_id, resource_id=item["id"], values={"updated_at": now}
    )
    if updated is None:
        raise ConflictDetected("the exploration file changed")
