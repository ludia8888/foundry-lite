"""Resolve Workshop through its current Compass location, including on command replay."""

from __future__ import annotations

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.resource_catalog_repository import ResourceRow
from foundry_lite.application.ports.workshop_repository import WorkshopVersion
from foundry_lite.application.services import resource_catalog_access as access
from foundry_lite.application.services.resource_catalog_records import resource_record
from foundry_lite.application.services.resource_catalog_service import ResourceCatalogService
from foundry_lite.application.services.resource_catalog_tree import require_active
from foundry_lite.application.services.workshop_bindings import require_bindings
from foundry_lite.application.services.workshop_definitions import (
    KIND,
    SCHEMA,
    SURFACE,
    TYPE,
    Payload,
    SaveLayout,
    WorkshopChange,
    path_for,
)
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, NotFound, PermissionDenied


def resource(
    catalog: ResourceCatalogService,
    conn: TransactionContext,
    ctx: RequestContext,
    ref: str,
) -> ResourceRow | None:
    return catalog.resource_catalog_repository.resource_by_source(
        transaction=conn, tenant_id=ctx.tenant_id, source_surface=SURFACE, source_ref=ref
    )


def may_edit(catalog: ResourceCatalogService, conn: TransactionContext, ctx: RequestContext, row: ResourceRow) -> bool:
    catalog._require_project(conn, ctx, row["project_id"], "viewer")
    require_active(row["status"])
    if row["resource_type"] != TYPE or row["metadata"].get("kind") != KIND:
        raise NotFound("Workshop application not found")
    return access.project_role(catalog, conn, ctx, row["project_id"]) in {"owner", "editor"}


def _project(
    catalog: ResourceCatalogService, conn: TransactionContext, ctx: RequestContext, change: WorkshopChange, now: str
) -> str:
    requested = change.command.project_id if isinstance(change.command, SaveLayout) else None
    current = resource(catalog, conn, ctx, change.source_ref)
    if current is None:
        if not isinstance(change.command, SaveLayout) or change.expected_revision:
            raise NotFound("Workshop application not found")
        if requested is None:
            catalog.resource_catalog_repository.lock_source(
                transaction=conn, tenant_id=ctx.tenant_id, source_surface="workshop-home", source_ref=ctx.actor_user_id
            )
        return catalog._resource_project_id(conn, ctx, requested, now)
    if requested and current["project_id"] != requested:
        raise ConflictDetected("the Workshop project changed")
    return current["project_id"]


def lock_editor(
    catalog: ResourceCatalogService,
    conn: TransactionContext,
    ctx: RequestContext,
    change: WorkshopChange,
    now: str,
    key: str,
) -> ResourceRow:
    """Lock in the same project-before-source order as catalog writes. Re-read after acquiring both."""
    repo = catalog.resource_catalog_repository
    repo.lock_source(transaction=conn, tenant_id=ctx.tenant_id, source_surface="workshop-request", source_ref=key)
    project = _project(catalog, conn, ctx, change, now)
    repo.lock_project(transaction=conn, tenant_id=ctx.tenant_id, project_id=project)
    catalog._require_project(conn, ctx, project, "editor")
    repo.lock_source(transaction=conn, tenant_id=ctx.tenant_id, source_surface=SURFACE, source_ref=change.source_ref)
    current = resource(catalog, conn, ctx, change.source_ref)
    if current is None:
        if not isinstance(change.command, SaveLayout) or change.expected_revision:
            raise ConflictDetected("the Workshop application changed")
        record = resource_record(
            ctx,
            resource_type=TYPE,
            display_name="Workshop",
            project_id=project,
            folder_id=None,
            source_surface=SURFACE,
            source_ref=change.source_ref,
            operations_path=path_for(change.source_ref),
            metadata={"kind": KIND, "schemaVersion": SCHEMA, "workshopVersioned": True},
            now=now,
        )
        return repo.upsert_resource(transaction=conn, record=record)
    if current["project_id"] != project:
        raise ConflictDetected("the Workshop project changed")
    if not may_edit(catalog, conn, ctx, current):
        raise PermissionDenied("Workshop editor access required")
    return current


def update_catalog(
    catalog: ResourceCatalogService,
    conn: TransactionContext,
    ctx: RequestContext,
    current: ResourceRow,
    published: WorkshopVersion | None,
    now: str,
) -> ResourceRow:
    """Only a published definition is copied into the viewer-facing resource."""
    metadata: Payload = {**current["metadata"], "workshopVersioned": True}
    values: Payload = {"metadata": metadata, "updated_at": now}
    if published is not None:
        require_bindings(published["definition"], is_publication=True)
        name = str(published["definition"]["name"]).strip()
        if not metadata.get("customName"):
            values["display_name"] = name
        metadata.update(
            {
                "kind": KIND,
                "schemaVersion": published["schema_version"],
                "publishedVersion": published["version"],
                "publishedAt": now,
                "definition": published["definition"],
            }
        )
        values["operations_path"] = path_for(current["source_ref"])
    elif current["metadata"].get("workshopVersioned"):
        return current
    result = catalog.resource_catalog_repository.update_resource(
        transaction=conn, tenant_id=ctx.tenant_id, resource_id=current["id"], values=values
    )
    if result is None:
        raise ConflictDetected("the Workshop application moved")
    return result
