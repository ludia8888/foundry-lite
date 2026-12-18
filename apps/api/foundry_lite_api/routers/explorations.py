"""Saved Object Explorer views, fixed selections and per-user favorites."""

from __future__ import annotations

from fastapi import APIRouter, Header, Query, Request
from foundry_lite.application.services.exploration_documents import (
    ExplorationList,
    ExplorationReceipt,
    ExplorationTarget,
    OpenExploration,
)
from foundry_lite.domain.errors import FoundryLiteError

from foundry_lite_api import runtime
from foundry_lite_api.errors import _handle_error
from foundry_lite_api.request_context import _ctx
from foundry_lite_api.schemas_explorations import (
    ExplorationSave,
    FavoriteRequest,
    FileList,
    NewExplorationRequest,
    OpenFile,
)

router = APIRouter()


@router.get("/api/explorations", response_model=FileList)
def list_explorations(request: Request) -> ExplorationList:
    try:
        return runtime.foundry.explorations.list_explorations(ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/explorations/{exploration_id}", response_model=OpenFile)
def get_exploration(
    request: Request,
    exploration_id: str,
    version: int | None = Query(default=None, ge=1, le=2_147_483_647),
    before: int | None = Query(default=None, ge=1, le=2_147_483_647),
) -> OpenExploration:
    try:
        return runtime.foundry.explorations.get_exploration(
            exploration_id, version=version, before=before, ctx=_ctx(request)
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/explorations")
def create_exploration(
    request: Request,
    payload: NewExplorationRequest,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=200),
) -> ExplorationReceipt:
    try:
        return runtime.foundry.explorations.create_exploration(
            ExplorationTarget(payload.name, payload.kind, payload.object_type, payload.project_id, payload.folder_id),
            payload.document.document(),
            ctx=_ctx(request),
            idempotency_key=idempotency_key,
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/explorations/{exploration_id}/versions")
def save_exploration(
    request: Request,
    exploration_id: str,
    payload: ExplorationSave,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=200),
) -> ExplorationReceipt:
    try:
        return runtime.foundry.explorations.save_exploration(
            payload.change(exploration_id), ctx=_ctx(request), idempotency_key=idempotency_key
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.put("/api/explorations/{exploration_id}/favorite")
def favorite_exploration(
    request: Request,
    exploration_id: str,
    payload: FavoriteRequest,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=200),
) -> ExplorationReceipt:
    try:
        return runtime.foundry.explorations.favorite(
            exploration_id, payload.is_active, ctx=_ctx(request), idempotency_key=idempotency_key
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc
