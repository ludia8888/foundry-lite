"""Store, open and replace saved Data Lineage graphs inside projects."""

from __future__ import annotations

from fastapi import APIRouter, Header, Request
from foundry_lite.application.services.lineage_file_document import LineageDocument
from foundry_lite.application.services.lineage_file_service import GraphDestination
from foundry_lite.domain.errors import FoundryLiteError
from pydantic import BaseModel, ConfigDict, Field

from foundry_lite_api import runtime
from foundry_lite_api.errors import _handle_error
from foundry_lite_api.request_context import _ctx
from foundry_lite_api.schemas import JsonObject

router = APIRouter()


class CreateLineageFile(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    project_id: str = Field(alias="projectId", min_length=1, max_length=180)
    display_name: str = Field(alias="displayName", min_length=1, max_length=200)
    folder_id: str | None = Field(default=None, alias="folderId", min_length=1, max_length=180)
    document: dict[str, object]


class UpdateLineageFile(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected_updated_at: str = Field(alias="expectedUpdatedAt", min_length=1, max_length=80)
    document: dict[str, object]


@router.post("/api/operations/lineage/files")
def create_lineage_file(
    request: Request,
    payload: CreateLineageFile,
    idempotency_key: str = Header(alias="Idempotency-Key"),
) -> JsonObject:
    try:
        destination = GraphDestination(payload.project_id, payload.display_name, payload.folder_id)
        return runtime.foundry.operations.create_lineage_file(
            destination, LineageDocument.parse(payload.document), ctx=_ctx(request), idempotency_key=idempotency_key
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/operations/lineage/files/{rid}")
def get_lineage_file(request: Request, rid: str) -> JsonObject:
    try:
        return runtime.foundry.operations.get_lineage_file(rid, ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.put("/api/operations/lineage/files/{rid}")
def update_lineage_file(
    request: Request,
    rid: str,
    payload: UpdateLineageFile,
    idempotency_key: str = Header(alias="Idempotency-Key"),
) -> JsonObject:
    try:
        return runtime.foundry.operations.update_lineage_file(
            rid,
            LineageDocument.parse(payload.document),
            expected_updated_at=payload.expected_updated_at,
            ctx=_ctx(request),
            idempotency_key=idempotency_key,
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc
