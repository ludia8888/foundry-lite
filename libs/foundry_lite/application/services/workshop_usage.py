"""Discover object references in published Workshop layouts visible to this workspace user."""

from __future__ import annotations

from typing import TypedDict

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.workshop_repository import WorkshopRepository
from foundry_lite.application.services.resource_catalog_access import readable_project_ids
from foundry_lite.application.services.resource_catalog_service import ResourceCatalogService
from foundry_lite.application.services.workshop_bindings import layout_widgets
from foundry_lite.application.services.workshop_definitions import path_for, require_ref
from foundry_lite.application.services.workspace_identity import require_workspace_user
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import PermissionDenied


class WorkshopReference(TypedDict):
    displayName: str
    sourceRef: str
    path: str
    publishedVersion: int
    widgetCount: int
    actionWidgetCount: int


def workshop_references(
    repo: WorkshopRepository,
    catalog: ResourceCatalogService,
    conn: TransactionContext,
    ctx: RequestContext,
    api_name: str,
) -> list[WorkshopReference]:
    try:
        require_workspace_user(ctx)
    except PermissionDenied:
        # Resource insights are also used by scoped clients. Never extend their access to interactive tools.
        return []
    projects = readable_project_ids(catalog, conn, ctx, None)
    result: list[WorkshopReference] = []
    for row in repo.published_modules(transaction=conn, tenant_id=ctx.tenant_id, project_ids=projects):
        kinds = [
            widget.get("kind")
            for _, widget in layout_widgets(row["definition"])
            if isinstance(config := widget.get("config"), dict) and config.get("objectApiName") == api_name
        ]
        if not kinds:
            continue
        ref = row["source_ref"]
        require_ref(ref)
        result.append(
            WorkshopReference(
                displayName=row["display_name"],
                sourceRef=ref,
                path=path_for(ref) + "?view=published",
                publishedVersion=row["version"],
                widgetCount=len(kinds),
                actionWidgetCount=sum(kind in ("buttonGroup", "actionForm") for kind in kinds),
            )
        )
    return result
