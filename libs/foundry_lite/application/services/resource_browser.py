"""Resolve the catalog view and guard only those writes owned by the workspace."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Mapping

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.resource_catalog_repository import (
    ProjectGrantRow,
    ProjectRole,
    ProjectRow,
    ResourceCatalogRepository,
)
from foundry_lite.application.services.resource_catalog_payloads import (
    folder_payload,
    project_payload,
    resource_payload,
)
from foundry_lite.application.services.resource_catalog_policy import actor_project_role, can_discover, can_read
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected


def visible_projects(
    repo: ResourceCatalogRepository, conn: TransactionContext, actor: RequestContext
) -> list[tuple[ProjectRow, ProjectRole | None]]:
    grants: defaultdict[str, list[ProjectGrantRow]] = defaultdict(list)
    for grant in repo.list_member_grants(
        transaction=conn, tenant_id=actor.tenant_id, actor_user_id=actor.actor_user_id, roles=actor.roles
    ):
        grants[grant["project_id"]].append(grant)
    projects = repo.list_projects(transaction=conn, tenant_id=actor.tenant_id)
    visible = []
    for row in projects:
        role = actor_project_role(actor, grants[row["id"]])
        if can_discover(role):
            visible.append((row, role))
    return visible


def browse_catalog(
    repo: ResourceCatalogRepository, conn: TransactionContext, actor: RequestContext, *, include_trashed: bool
) -> dict[str, object]:
    visible = visible_projects(repo, conn, actor)
    ids = [project["id"] for project, role in visible if can_read(role)]
    folders = repo.list_project_tree(
        transaction=conn, tenant_id=actor.tenant_id, project_ids=ids, include_trashed=include_trashed
    )
    return {
        "projects": [project_payload(*entry) for entry in visible],
        "folders": [folder_payload(folder) for folder in folders],
        "items": visible_items(repo, conn, actor, ids, None, include_trashed=include_trashed),
    }


def require_another_owner(grants: list[ProjectGrantRow], principal_type: str, principal_id: str) -> None:
    def matches(row: ProjectGrantRow) -> bool:
        return row["principal_type"] == principal_type and row["principal_id"] == principal_id

    # A locally effective principal must retain control of the project.
    owners = [g for g in grants if g["role"] == "owner" and g["principal_type"] in {"user", "role"}]
    if any(matches(g) for g in owners) and not any(not matches(g) for g in owners):
        raise ConflictDetected("a project must keep at least one owner")


def lock_for_change(
    repo: ResourceCatalogRepository, conn: TransactionContext, actor: RequestContext, request: Mapping[str, object]
) -> None:
    project_ids: set[str] = set()
    explicit = request.get("projectId")
    if isinstance(explicit, str) and explicit:
        project_ids.add(explicit)
    rid = request.get("rid")
    if isinstance(rid, str):
        current = repo.resource_by_rid(transaction=conn, tenant_id=actor.tenant_id, rid=rid)
        if current is not None:
            project_ids.add(current["project_id"])
    for project_id in sorted(project_ids):
        repo.lock_project(transaction=conn, tenant_id=actor.tenant_id, project_id=project_id)
    if isinstance(rid, str):
        latest = repo.resource_by_rid(transaction=conn, tenant_id=actor.tenant_id, rid=rid)
        if latest and latest["project_id"] not in project_ids:
            raise ConflictDetected("resource project changed during the operation")


def visible_items(
    repo: ResourceCatalogRepository,
    conn: TransactionContext,
    actor: RequestContext,
    ids: list[str],
    folder_id: str | None,
    *,
    include_trashed: bool,
) -> list[dict[str, object]]:
    rows = repo.list_resources(
        transaction=conn,
        tenant_id=actor.tenant_id,
        project_ids=ids,
        folder_id=folder_id,
        include_trashed=include_trashed,
    )
    favorites = repo.favorite_resource_ids(
        transaction=conn, tenant_id=actor.tenant_id, actor_user_id=actor.actor_user_id
    )
    return [resource_payload(row, is_favorite=row["id"] in favorites) for row in rows]
