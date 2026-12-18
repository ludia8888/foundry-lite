"""Typed application boundary for the SQL Studio worksheet library."""

from __future__ import annotations

from foundry_lite.application.ports.sql_worksheet_repository import WorksheetDocument
from foundry_lite.application.services.sql_worksheet_documents import (
    OpenWorksheet,
    WorksheetChange,
    WorksheetList,
    WorksheetReceipt,
    WorksheetTarget,
)
from foundry_lite.application.services.sql_worksheet_service import SqlWorksheetService
from foundry_lite.domain.context import RequestContext


class SqlWorksheets:
    def __init__(self, service: SqlWorksheetService) -> None:
        self._service = service

    def list_worksheets(self, *, ctx: RequestContext) -> WorksheetList:
        return self._service.list_worksheets(ctx=ctx)

    def get_worksheet(
        self, worksheet_id: str, *, ctx: RequestContext, version: int | None = None, before: int | None = None
    ) -> OpenWorksheet:
        return self._service.get_worksheet(worksheet_id, ctx=ctx, version=version, before=before)

    def create_worksheet(
        self, target: WorksheetTarget, document: WorksheetDocument, *, ctx: RequestContext, idempotency_key: str
    ) -> WorksheetReceipt:
        return self._service.create_worksheet(target, document, ctx=ctx, idempotency_key=idempotency_key)

    def save_worksheet(self, change: WorksheetChange, *, ctx: RequestContext, idempotency_key: str) -> WorksheetReceipt:
        return self._service.save_worksheet(change, ctx=ctx, idempotency_key=idempotency_key)

    def update_worksheet_draft(
        self, change: WorksheetChange, *, ctx: RequestContext, idempotency_key: str
    ) -> WorksheetReceipt:
        return self._service.update_worksheet_draft(change, ctx=ctx, idempotency_key=idempotency_key)
