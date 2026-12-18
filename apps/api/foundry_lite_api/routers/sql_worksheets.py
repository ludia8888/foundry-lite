"""Saved SQL worksheets. Actor identity and project role are always resolved on the server."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Header, Query, Request
from foundry_lite.application.ports.sql_worksheet_repository import WorksheetDocument
from foundry_lite.application.services.sql_worksheet_documents import (
    OpenWorksheet,
    WorksheetChange,
    WorksheetList,
    WorksheetReceipt,
    WorksheetTarget,
)
from foundry_lite.domain.errors import FoundryLiteError
from pydantic import BaseModel, ConfigDict, Field

from foundry_lite_api import runtime
from foundry_lite_api.errors import _handle_error
from foundry_lite_api.request_context import _ctx

router = APIRouter()


class DocumentRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    mode: Literal["object"] | None = None
    sql: str = Field(max_length=50000)
    sample_rows: int | None = Field(alias="sampleRows", ge=1, le=1000)
    limit: int = Field(ge=1, le=10_000)
    versions: dict[str, str] = Field(max_length=12)

    def document(self) -> WorksheetDocument:
        doc = WorksheetDocument(
            sql=self.sql, sampleRows=self.sample_rows, limit=self.limit, versions=dict(self.versions)
        )
        if self.mode is not None:
            doc["mode"] = self.mode
        return doc


class NewWorksheetRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    name: str = Field(min_length=1, max_length=200)
    project_id: str | None = Field(default=None, alias="projectId", min_length=1, max_length=200)
    folder_id: str | None = Field(default=None, alias="folderId", min_length=1, max_length=200)
    document: DocumentRequest


class WorksheetUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected_version: int = Field(alias="expectedVersion", ge=1, le=2_147_483_646)
    expected_draft: str | None = Field(alias="expectedDraftRevision", min_length=1, max_length=160)
    document: DocumentRequest | None

    def change(self, worksheet_id: str, restore: int | None = None) -> WorksheetChange:
        doc = self.document.document() if self.document is not None else None
        return WorksheetChange(worksheet_id, self.expected_version, self.expected_draft, doc, restore)


class WorksheetSave(WorksheetUpdate):
    restore: int | None = Field(default=None, alias="restoreVersion", ge=1, le=2_147_483_646)


@router.get("/api/sql/worksheets")
def list_sql_worksheets(request: Request) -> WorksheetList:
    try:
        return runtime.foundry.worksheets.list_worksheets(ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/sql/worksheets/{worksheet_id}")
def get_sql_worksheet(
    request: Request,
    worksheet_id: str,
    version: int | None = Query(default=None, ge=1, le=2_147_483_647),
    before: int | None = Query(default=None, ge=1, le=2_147_483_647),
) -> OpenWorksheet:
    try:
        return runtime.foundry.worksheets.get_worksheet(worksheet_id, version=version, before=before, ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/sql/worksheets")
def create_sql_worksheet(
    request: Request,
    payload: NewWorksheetRequest,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=200),
) -> WorksheetReceipt:
    try:
        return runtime.foundry.worksheets.create_worksheet(
            WorksheetTarget(payload.name, payload.project_id, payload.folder_id),
            payload.document.document(),
            ctx=_ctx(request),
            idempotency_key=idempotency_key,
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.put("/api/sql/worksheets/{worksheet_id}")
def save_sql_worksheet(
    request: Request,
    worksheet_id: str,
    payload: WorksheetSave,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=200),
) -> WorksheetReceipt:
    try:
        return runtime.foundry.worksheets.save_worksheet(
            payload.change(worksheet_id, payload.restore), ctx=_ctx(request), idempotency_key=idempotency_key
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.put("/api/sql/worksheets/{worksheet_id}/draft")
def update_sql_worksheet_draft(
    request: Request,
    worksheet_id: str,
    payload: WorksheetUpdate,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=200),
) -> WorksheetReceipt:
    try:
        return runtime.foundry.worksheets.update_worksheet_draft(
            payload.change(worksheet_id), ctx=_ctx(request), idempotency_key=idempotency_key
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc
