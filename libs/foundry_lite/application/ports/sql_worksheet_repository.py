"""Tenant scoped persistence for SQL worksheet heads, immutable versions and personal drafts."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Literal, NotRequired, Protocol, TypedDict

from foundry_lite.application.ports.transaction_context import TransactionContext


class WorksheetDocument(TypedDict):
    mode: NotRequired[Literal["object"]]
    sql: str
    sampleRows: int | None
    limit: int
    versions: dict[str, str]


class WorksheetRow(TypedDict):
    id: str
    tenant_id: str
    owner_user_id: str
    display_name: str
    resource_rid: str | None
    head: int
    created_at: str
    updated_at: str


class WorksheetRevision(TypedDict):
    version: int
    author_user_id: str
    restored_from: int | None
    created_at: str


class WorksheetVersionRow(WorksheetRevision):
    tenant_id: str
    worksheet_id: str
    document: WorksheetDocument


class WorksheetDraftRow(TypedDict):
    tenant_id: str
    worksheet_id: str
    actor_user_id: str
    base_version: int
    revision: str
    document: WorksheetDocument
    updated_at: str


class SqlWorksheetRepository(Protocol):
    def lock_write(
        self, *, transaction: TransactionContext, tenant_id: str, key: str, worksheet_id: str | None
    ) -> None: ...

    def insert_worksheet(self, *, transaction: TransactionContext, record: WorksheetRow) -> None: ...

    def worksheet_by_id(
        self, *, transaction: TransactionContext, tenant_id: str, worksheet_id: str
    ) -> WorksheetRow | None: ...

    def list_worksheets(
        self,
        *,
        transaction: TransactionContext,
        tenant_id: str,
        actor_user_id: str,
        resource_rids: Sequence[str],
        limit: int,
    ) -> list[WorksheetRow]: ...

    def advance_worksheet(
        self, *, transaction: TransactionContext, tenant_id: str, worksheet_id: str, expected_version: int, now: str
    ) -> bool: ...

    def insert_version(self, *, transaction: TransactionContext, record: WorksheetVersionRow) -> None: ...

    def worksheet_version(
        self, *, transaction: TransactionContext, tenant_id: str, worksheet_id: str, version: int
    ) -> WorksheetVersionRow | None: ...

    def list_revisions(
        self,
        *,
        transaction: TransactionContext,
        tenant_id: str,
        worksheet_id: str,
        before: int,
        limit: int,
    ) -> list[WorksheetRevision]: ...

    def user_draft(
        self,
        *,
        transaction: TransactionContext,
        tenant_id: str,
        worksheet_id: str,
        actor_user_id: str,
    ) -> WorksheetDraftRow | None: ...

    def put_draft(
        self,
        *,
        transaction: TransactionContext,
        record: WorksheetDraftRow,
        expected_revision: str | None,
    ) -> bool: ...

    def remove_draft(
        self,
        *,
        transaction: TransactionContext,
        tenant_id: str,
        worksheet_id: str,
        actor_user_id: str,
        expected_revision: str,
    ) -> bool: ...
