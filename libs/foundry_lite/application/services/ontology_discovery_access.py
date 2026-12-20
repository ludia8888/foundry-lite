"""Read current project grants before exposing group names, memberships or replayed receipts."""

from __future__ import annotations

from foundry_lite.application.ports import ResourceCatalogRepository, TransactionContext
from foundry_lite.application.ports.ontology_discovery_repository import OntologyDiscoveryRepository, TypeGroupRow
from foundry_lite.application.services.ontology_discovery import DEFAULT_SECTIONS, DiscoveryChange, DiscoveryProject
from foundry_lite.application.services.resource_browser import visible_projects
from foundry_lite.application.services.resource_catalog_policy import can_read
from foundry_lite.application.services.resource_catalog_service import ResourceCatalogService
from foundry_lite.application.services.resource_catalog_tree import require_active
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, NotFound, ValidationFailed


def discovery_projects(
    repo: ResourceCatalogRepository, conn: TransactionContext, ctx: RequestContext, *, can_edit: bool
) -> list[DiscoveryProject]:
    return [
        DiscoveryProject(
            projectId=p["id"], displayName=p["display_name"], canEdit=can_edit and role in {"owner", "editor"}
        )
        for p, role in visible_projects(repo, conn, ctx)
        if p["status"] == "active" and can_read(role)
    ]


def require_references(change: DiscoveryChange, visible: set[str], group_ids: set[str]) -> None:
    if change.object_type is not None and change.object_type not in visible:
        raise NotFound("object type not found in the active ontology")
    if change.group_id is not None and change.group_id not in group_ids:
        raise NotFound("group is unavailable")
    for section in change.sections or ():
        if section not in DEFAULT_SECTIONS and not (section.startswith("group:") and section[6:] in group_ids):
            raise ValidationFailed("choose an available discovery section")


def require_editor(
    catalog: ResourceCatalogService, conn: TransactionContext, ctx: RequestContext, project_id: str
) -> None:
    project = catalog._require_project(conn, ctx, project_id, "editor")
    require_active(project["status"])


def group_snapshot(
    repo: OntologyDiscoveryRepository,
    conn: TransactionContext,
    ctx: RequestContext,
    project_id: str,
    group_id: str | None,
    name_key: str,
) -> TypeGroupRow | None:
    rows = repo.list_type_groups(transaction=conn, tenant_id=ctx.tenant_id, project_ids=[project_id])
    previous = next((g for g in rows if g["id"] == group_id), None)
    if group_id is not None and not previous:
        raise NotFound("group is unavailable")
    if any(g["name_key"] == name_key and g["id"] != group_id for g in rows):
        raise ConflictDetected("a group with that name already exists in this project")
    return previous
