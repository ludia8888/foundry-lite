"""Compass is the authority for draft and publication visibility, including on command replay."""

from __future__ import annotations

import re
from dataclasses import dataclass

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.aip_studio_repository import AipStudioRepository, StudioRelease, StudioVersion
from foundry_lite.application.ports.resource_catalog_repository import ProjectRole
from foundry_lite.application.ports.resource_catalog_repository import ResourceRow as ResourceRow
from foundry_lite.application.services import resource_catalog_access as access
from foundry_lite.application.services.aip.studio_validation import Payload, Values, text
from foundry_lite.application.services.resource_browser import visible_projects
from foundry_lite.application.services.resource_catalog_payloads import resource_payload
from foundry_lite.application.services.resource_catalog_policy import can_read
from foundry_lite.application.services.resource_catalog_records import resource_record
from foundry_lite.application.services.resource_catalog_service import ResourceCatalogService
from foundry_lite.application.services.resource_catalog_tree import require_active
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, NotFound, PermissionDenied, ValidationFailed

SURFACE = "aip_studio"
DRAFT = "aip_draft"
PUBLISHED = "aip_publication"
EDITORS = ("editor", "owner")


@dataclass(frozen=True)
class Target:
    """User-selected destination. A missing project selects the current user's home."""

    ref: str
    name: str
    project_id: str | None
    folder_id: str | None


@dataclass(frozen=True)
class Binding:
    """A readable resource and the immutable definition authorized for one requested version."""

    row: ResourceRow
    snapshot: StudioVersion
    release: StudioRelease | None

    @property
    def project_id(self) -> str | None:
        """Built-in help belongs to the authenticated workspace and has no Compass project."""
        return None if self.row["source_surface"] == "builtin" else self.row["project_id"]

    @property
    def version(self) -> int | None:
        return self.release["version"] if self.release else None

    @property
    def kind(self) -> str:
        return self.snapshot["kind"]


def require_ref(ref: str) -> None:
    """Restrict references to a single path component shared by the catalog and client router."""
    if not re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_-]{2,95}", ref):
        raise ValidationFailed("Invalid AIP file reference")


def path_for(kind: str, ref: str, *, is_release: bool) -> str:
    if is_release and kind in {"agent", "chatbot"}:
        return f"/workspace/agent-manager/{ref}"
    root = {"agent": "agent-builder", "chatbot": "chatbot-studio", "logic": "logic", "eval": "aip-evals"}[kind]
    return f"/workspace/{root}/{ref}"


def visible_files(catalog: ResourceCatalogService, conn: TransactionContext, ctx: RequestContext) -> list[Payload]:
    """List published resources a user can read and draft resources they can edit."""
    repo = catalog.resource_catalog_repository
    projects = visible_projects(repo, conn, ctx)
    roles = {row["id"]: role for row, role in projects if can_read(role)}
    rows = repo.list_resources(
        transaction=conn, tenant_id=ctx.tenant_id, project_ids=list(roles), folder_id=None, include_trashed=False
    )
    favorites = repo.favorite_resource_ids(transaction=conn, tenant_id=ctx.tenant_id, actor_user_id=ctx.actor_user_id)
    return [
        resource_payload(row, is_favorite=row["id"] in favorites)
        for row in rows
        if row["source_surface"] == SURFACE
        and (
            row["resource_type"] == PUBLISHED or (row["resource_type"] == DRAFT and roles[row["project_id"]] in EDITORS)
        )
    ]


def file_row(
    catalog: ResourceCatalogService, conn: TransactionContext, ctx: RequestContext, ref: str
) -> ResourceRow | None:
    require_ref(ref)
    return catalog.resource_catalog_repository.resource_by_source(
        transaction=conn, tenant_id=ctx.tenant_id, source_surface=SURFACE, source_ref=ref
    )


def read_file(
    catalog: ResourceCatalogService,
    conn: TransactionContext,
    ctx: RequestContext,
    ref: str,
    *,
    require_editor: bool = False,
) -> ResourceRow:
    """Resolve a live file and enforce project membership even on an idempotent replay."""
    row = file_row(catalog, conn, ctx, ref)
    if not row or row["resource_type"] not in {DRAFT, PUBLISHED}:
        raise NotFound("AIP resource not found")
    role: ProjectRole = "editor" if require_editor or row["resource_type"] == DRAFT else "viewer"
    access.require_project(catalog, conn, ctx, row["project_id"], role)
    require_active(row["status"])
    return row


def source_visible(
    catalog: ResourceCatalogService, conn: TransactionContext, ctx: RequestContext, binding: Binding
) -> bool:
    """Check source access independently from the right to use a published agent."""
    if binding.release is None:
        return True
    try:
        source = read_file(catalog, conn, ctx, binding.release["source_ref"], require_editor=True)
    except (PermissionDenied, NotFound, ConflictDetected, ValidationFailed):
        return False
    return source["id"] == binding.snapshot["resource_id"]


def read_binding(
    repo: AipStudioRepository, conn: TransactionContext, row: ResourceRow, version: int | None = None
) -> Binding:
    """Resolve a release to its pinned source without substituting the newest draft."""
    source_id = row["id"]
    revision = version
    release = None
    if row["resource_type"] == PUBLISHED:
        release = repo.get_release(transaction=conn, tenant_id=row["tenant_id"], resource_id=row["id"], version=version)
        if release is None:
            raise NotFound("Published version does not exist")
        source_id = release["source_resource_id"]
        revision = release["source_revision"]
    snapshot = repo.get_version(transaction=conn, tenant_id=row["tenant_id"], resource_id=source_id, revision=revision)
    if not snapshot or snapshot["kind"] != row["metadata"].get("studioKind"):
        raise NotFound("AIP version unavailable")
    return Binding(row, snapshot, release)


def channel_available(row: ResourceRow, origin: str) -> bool:
    """Check published chatbot visibility against the live resource for every Assist request."""
    if origin == "logic" or row["metadata"].get("studioKind") == "logic":
        return origin == "logic" and row["metadata"].get("studioKind") == "logic"
    if origin in {"threads", "workshop"}:
        return row["resource_type"] == PUBLISHED and row["metadata"].get("studioKind") == "chatbot"
    if origin != "assist":
        return True
    return (
        row["resource_type"] == PUBLISHED
        and row["metadata"].get("studioKind") == "chatbot"
        and row["metadata"].get("assistEnabled") is True
    )


def require_channel(pin: Binding, origin: str, *, is_starting: bool = False) -> None:
    """Point new Assist sessions to the latest version and retain existing conversations while enabled."""
    if not channel_available(pin.row, origin):
        raise PermissionDenied("Chatbot is unavailable in this workspace")
    if origin in {"assist", "threads"} and is_starting and pin.version != pin.row["metadata"].get("publishedVersion"):
        raise ConflictDetected("Start a conversation with the latest published chatbot")


def lock_request(catalog: ResourceCatalogService, conn: TransactionContext, ctx: RequestContext, key: str) -> None:
    """Serialize commands with the same tenant and request key."""
    text(key, "Idempotency-Key", maximum=160)
    catalog.resource_catalog_repository.lock_source(
        transaction=conn, tenant_id=ctx.tenant_id, source_surface="aip-studio-command", source_ref=key
    )


def write_location(
    catalog: ResourceCatalogService,
    conn: TransactionContext,
    ctx: RequestContext,
    target: Target,
    now: str,
    *,
    source: ResourceRow | None = None,
) -> ResourceRow | None:
    """Lock projects and source references in a stable order, then recheck both locations."""
    prior = file_row(catalog, conn, ctx, target.ref)
    repo = catalog.resource_catalog_repository
    project_id = target.project_id or (prior and prior["project_id"])
    if project_id is None:
        repo.lock_source(
            transaction=conn, tenant_id=ctx.tenant_id, source_surface="studio-home", source_ref=ctx.actor_user_id
        )
        project_id = access.resource_project_id(catalog, conn, ctx, None, now)
    for location in sorted({project_id, source["project_id"] if source else project_id}):
        repo.lock_project(transaction=conn, tenant_id=ctx.tenant_id, project_id=location)
        access.require_project(catalog, conn, ctx, location, "editor")
    for ref in sorted({target.ref, source["source_ref"] if source else target.ref}):
        repo.lock_source(transaction=conn, tenant_id=ctx.tenant_id, source_surface=SURFACE, source_ref=ref)
    if source and source != read_file(catalog, conn, ctx, source["source_ref"], require_editor=True):
        raise ConflictDetected("Source moved during publication")
    current = file_row(catalog, conn, ctx, target.ref)
    folder_id = _stable_folder(current, prior, project_id, target)
    access.require_parent_folder(catalog, conn, ctx, project_id, folder_id)
    return current


def _stable_folder(
    current: ResourceRow | None, prior: ResourceRow | None, project_id: str, target: Target
) -> str | None:
    """Check the location again under the project and source locks."""
    if prior != current or (current and current["project_id"] != project_id):
        raise ConflictDetected("File moved to a different location")
    if current:
        require_active(current["status"])
        if target.folder_id is not None and target.folder_id != current["folder_id"]:
            raise ConflictDetected("File moved to a different folder")
    return current["folder_id"] if current else target.folder_id


def save_resource(
    catalog: ResourceCatalogService,
    conn: TransactionContext,
    ctx: RequestContext,
    target: Target,
    prior: ResourceRow | None,
    metadata: Values,
    now: str,
    *,
    is_release: bool,
) -> ResourceRow:
    """Register or update the Compass entry in the same transaction as the new version."""
    repo = catalog.resource_catalog_repository
    if not prior:
        project = access.resource_project_id(catalog, conn, ctx, target.project_id, now)
        entry = resource_record(
            ctx,
            resource_type=PUBLISHED if is_release else DRAFT,
            display_name=target.name,
            project_id=project,
            folder_id=target.folder_id,
            source_surface=SURFACE,
            source_ref=target.ref,
            operations_path=path_for(str(metadata["studioKind"]), target.ref, is_release=is_release),
            metadata=metadata,
            now=now,
        )
        return repo.upsert_resource(transaction=conn, record=entry)
    values: Payload = {"metadata": {**prior["metadata"], **metadata}, "updated_at": now}
    if not prior["metadata"].get("customName"):
        values["display_name"] = target.name
    result = repo.update_resource(transaction=conn, tenant_id=ctx.tenant_id, resource_id=prior["id"], values=values)
    if not result:
        raise ConflictDetected("File no longer available")
    return result
