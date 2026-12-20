"""Project, folder, and resource catalog routes."""

from __future__ import annotations

from fastapi import APIRouter, Header, Query, Request
from foundry_lite.application.services.project_references import ProjectReference, ReferenceKind
from foundry_lite.application.services.quicksearch_results import SearchMode, SearchOptions
from foundry_lite.application.services.resource_entry_details import CatalogEdit, EntryKind
from foundry_lite.application.services.workshop_definitions import publication
from foundry_lite.domain.errors import FoundryLiteError
from pydantic import BaseModel, ConfigDict, Field

from foundry_lite_api import runtime
from foundry_lite_api.errors import _handle_error
from foundry_lite_api.request_context import _ctx
from foundry_lite_api.schemas import (
    JsonObject,
    ProjectCreateRequest,
    ProjectFolderCreateRequest,
    ProjectFolderMoveRequest,
    ProjectGrantUpsertRequest,
    ResourceMoveRequest,
    ResourceReconcileRequest,
    ResourceRegisterRequest,
)

router = APIRouter()


@router.get("/api/projects")
def list_projects(request: Request) -> JsonObject:
    try:
        return runtime.foundry.resources.list_projects(ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/projects")
def create_project(
    request: Request,
    payload: ProjectCreateRequest,
    idempotency_key: str = Header(alias="Idempotency-Key"),
) -> JsonObject:
    try:
        return runtime.foundry.resources.create_project(
            display_name=payload.display_name,
            description=payload.description,
            metadata=payload.metadata,
            idempotency_key=idempotency_key,
            ctx=_ctx(request),
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


class ProjectReferenceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    kind: ReferenceKind
    target: str = Field(min_length=1, max_length=512)
    display_name: str = Field(alias="displayName", min_length=1, max_length=200)
    folder_id: str | None = Field(default=None, alias="folderId", min_length=1, max_length=160)


@router.post("/api/projects/{project_id}/references")
def add_reference(
    request: Request,
    project_id: str,
    payload: ProjectReferenceRequest,
    idempotency_key: str = Header(alias="Idempotency-Key"),
) -> JsonObject:
    try:
        ref = ProjectReference(project_id, payload.kind, payload.target, payload.display_name, payload.folder_id)
        return runtime.foundry.resources.add_reference(ref, ctx=_ctx(request), idempotency_key=idempotency_key)
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/resources/{rid}/reference")
def get_reference(request: Request, rid: str) -> dict[str, str]:
    try:
        return runtime.foundry.resources.get_reference(rid, ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/projects/{project_id}")
def get_project(request: Request, project_id: str) -> JsonObject:
    try:
        return runtime.foundry.resources.get_project(project_id, ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/projects/{project_id}/grants")
def list_project_grants(request: Request, project_id: str) -> JsonObject:
    try:
        return runtime.foundry.resources.list_project_grants(project_id, ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.put("/api/projects/{project_id}/grants/{principal_type}/{principal_id}")
def upsert_project_grant(
    request: Request,
    project_id: str,
    principal_type: str,
    principal_id: str,
    payload: ProjectGrantUpsertRequest,
    idempotency_key: str = Header(alias="Idempotency-Key"),
) -> JsonObject:
    try:
        return runtime.foundry.resources.upsert_project_grant(
            project_id,
            principal_type=principal_type,
            principal_id=principal_id,
            role=payload.role,
            idempotency_key=idempotency_key,
            ctx=_ctx(request),
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.delete("/api/projects/{project_id}/grants/{principal_type}/{principal_id}")
def revoke_project_grant(
    request: Request,
    project_id: str,
    principal_type: str,
    principal_id: str,
    idempotency_key: str = Header(alias="Idempotency-Key"),
) -> JsonObject:
    try:
        return runtime.foundry.resources.revoke_project_grant(
            project_id,
            principal_type=principal_type,
            principal_id=principal_id,
            idempotency_key=idempotency_key,
            ctx=_ctx(request),
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


class CatalogEditRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected_updated_at: str = Field(alias="expectedUpdatedAt", min_length=1, max_length=80)
    entry_type: EntryKind = Field(alias="entryType")
    display_name: str | None = Field(default=None, alias="displayName", min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=4096)
    cover_markdown: str | None = Field(default=None, alias="coverMarkdown", max_length=65536)
    tags: list[str] | None = Field(default=None, max_length=32)
    is_pinned: bool | None = Field(default=None, alias="isPinned")


@router.patch("/api/projects/{project_id}/entries/{rid}")
def edit_entry(
    request: Request,
    project_id: str,
    rid: str,
    payload: CatalogEditRequest,
    idempotency_key: str = Header(alias="Idempotency-Key"),
) -> JsonObject:
    edit = CatalogEdit(
        project_id=project_id,
        rid=rid,
        entry_type=payload.entry_type,
        expected_updated_at=payload.expected_updated_at,
        display_name=payload.display_name,
        description=payload.description,
        cover_markdown=payload.cover_markdown,
        tags=tuple(payload.tags) if payload.tags is not None else None,
        is_pinned=payload.is_pinned,
    )
    try:
        return runtime.foundry.resources.edit_entry(edit, idempotency_key=idempotency_key, ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/resources/browser")
def browse_resources(
    request: Request, include_trashed: bool = Query(default=False, alias="includeTrashed")
) -> JsonObject:
    try:
        return runtime.foundry.resources.browse(ctx=_ctx(request), include_trashed=include_trashed)
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/projects/{project_id}/folders")
def list_project_folders(
    request: Request,
    project_id: str,
    include_trashed: bool = Query(default=False, alias="includeTrashed"),
) -> JsonObject:
    try:
        return runtime.foundry.resources.list_folders(project_id, include_trashed=include_trashed, ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/projects/{project_id}/folders")
def create_project_folder(
    request: Request,
    project_id: str,
    payload: ProjectFolderCreateRequest,
    idempotency_key: str = Header(alias="Idempotency-Key"),
) -> JsonObject:
    try:
        return runtime.foundry.resources.create_folder(
            project_id,
            display_name=payload.display_name,
            parent_folder_id=payload.parent_folder_id,
            metadata=payload.metadata,
            idempotency_key=idempotency_key,
            ctx=_ctx(request),
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/projects/{project_id}/folders/{folder_id}/move")
def move_project_folder(
    request: Request,
    project_id: str,
    folder_id: str,
    payload: ProjectFolderMoveRequest,
    idempotency_key: str = Header(alias="Idempotency-Key"),
) -> JsonObject:
    try:
        return runtime.foundry.resources.move_folder(
            project_id,
            folder_id,
            parent_folder_id=payload.parent_folder_id,
            idempotency_key=idempotency_key,
            ctx=_ctx(request),
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/projects/{project_id}/folders/{folder_id}/trash")
def trash_project_folder(
    request: Request,
    project_id: str,
    folder_id: str,
    idempotency_key: str = Header(alias="Idempotency-Key"),
) -> JsonObject:
    try:
        return runtime.foundry.resources.trash_folder(
            project_id, folder_id, idempotency_key=idempotency_key, ctx=_ctx(request)
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/projects/{project_id}/folders/{folder_id}/restore")
def restore_project_folder(
    request: Request,
    project_id: str,
    folder_id: str,
    idempotency_key: str = Header(alias="Idempotency-Key"),
) -> JsonObject:
    try:
        return runtime.foundry.resources.restore_folder(
            project_id, folder_id, idempotency_key=idempotency_key, ctx=_ctx(request)
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


class QuicksearchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    query: str = Field(default="", max_length=256)
    mode: SearchMode = "jump"
    limit: int = Field(default=16, ge=1, le=200)
    project_id: str | None = Field(default=None, alias="projectId", min_length=1, max_length=256)
    is_favorites_only: bool = Field(default=False, alias="onlyFavorites")
    is_trash_only: bool = Field(default=False, alias="onlyTrashed")
    object_types: list[str] = Field(default_factory=list, alias="objectTypes", min_length=1, max_length=250)


@router.post("/api/resources/quicksearch")
def quicksearch(request: Request, payload: QuicksearchRequest) -> JsonObject:
    options = SearchOptions(
        query=payload.query.strip(),
        mode=payload.mode,
        limit=payload.limit,
        project_id=payload.project_id,
        is_favorites_only=payload.is_favorites_only,
        is_trash_only=payload.is_trash_only,
        object_types=tuple(payload.object_types) if payload.object_types else None,
    )
    try:
        return dict(runtime.foundry.resources.quicksearch(options, ctx=_ctx(request)))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/resources")
def list_resources(
    request: Request,
    project_id: str | None = Query(default=None, alias="projectId"),
    folder_id: str | None = Query(default=None, alias="folderId"),
    include_trashed: bool = Query(default=False, alias="includeTrashed"),
) -> JsonObject:
    try:
        return runtime.foundry.resources.list_resources(
            project_id=project_id,
            folder_id=folder_id,
            include_trashed=include_trashed,
            ctx=_ctx(request),
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/resources/register")
def register_resource(
    request: Request,
    payload: ResourceRegisterRequest,
    idempotency_key: str = Header(alias="Idempotency-Key"),
) -> JsonObject:
    try:
        if payload.workshop_publication is not None:
            options = payload.workshop_publication
            change = publication(
                payload.source_ref,
                payload.resource_type,
                payload.source_surface,
                payload.project_id,
                payload.folder_id,
                payload.operations_path,
                payload.display_name,
                payload.metadata,
                options.expected_revision,
                options.description,
            )
            return runtime.foundry.workshop.change_version(
                change,
                ctx=_ctx(request),
                idempotency_key=idempotency_key,
            )
        return runtime.foundry.resources.register_resource(
            resource_type=payload.resource_type,
            display_name=payload.display_name,
            project_id=payload.project_id,
            folder_id=payload.folder_id,
            source_surface=payload.source_surface,
            source_ref=payload.source_ref,
            operations_path=payload.operations_path,
            metadata=payload.metadata,
            idempotency_key=idempotency_key,
            ctx=_ctx(request),
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/resources/reconcile")
def reconcile_resources(
    request: Request,
    payload: ResourceReconcileRequest,
    idempotency_key: str = Header(alias="Idempotency-Key"),
) -> JsonObject:
    try:
        return runtime.foundry.resources.reconcile(
            project_id=payload.project_id, idempotency_key=idempotency_key, ctx=_ctx(request)
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/resources/{rid}")
def get_resource(request: Request, rid: str) -> JsonObject:
    try:
        return runtime.foundry.resources.get_resource(rid, ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/resources/{rid}/move")
def move_resource(
    request: Request,
    rid: str,
    payload: ResourceMoveRequest,
    idempotency_key: str = Header(alias="Idempotency-Key"),
) -> JsonObject:
    try:
        return runtime.foundry.resources.move_resource(
            rid,
            project_id=payload.project_id,
            folder_id=payload.folder_id,
            idempotency_key=idempotency_key,
            ctx=_ctx(request),
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/resources/{rid}/trash")
def trash_resource(request: Request, rid: str, idempotency_key: str = Header(alias="Idempotency-Key")) -> JsonObject:
    try:
        return runtime.foundry.resources.trash_resource(rid, idempotency_key=idempotency_key, ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/resources/{rid}/restore")
def restore_resource(request: Request, rid: str, idempotency_key: str = Header(alias="Idempotency-Key")) -> JsonObject:
    try:
        return runtime.foundry.resources.restore_resource(rid, idempotency_key=idempotency_key, ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.put("/api/resources/{rid}/favorite")
def favorite_resource(request: Request, rid: str, idempotency_key: str = Header(alias="Idempotency-Key")) -> JsonObject:
    try:
        return runtime.foundry.resources.favorite_resource(rid, idempotency_key=idempotency_key, ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.delete("/api/resources/{rid}/favorite")
def unfavorite_resource(
    request: Request, rid: str, idempotency_key: str = Header(alias="Idempotency-Key")
) -> JsonObject:
    try:
        return runtime.foundry.resources.unfavorite_resource(rid, idempotency_key=idempotency_key, ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc
