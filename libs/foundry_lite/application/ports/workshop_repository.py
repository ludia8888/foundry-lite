"""Storage contract for Workshop drafts and independent published pointers."""

from __future__ import annotations

from collections.abc import Iterator, Sequence
from typing import Protocol, TypedDict

from foundry_lite.application.ports.transaction_context import TransactionContext


class WorkshopModule(TypedDict):
    tenant_id: str
    resource_id: str
    revision: int
    head_version: int
    published_version: int | None
    auto_publish_enabled: bool
    should_prompt_description: bool
    updated_at: str


class WorkshopSummary(TypedDict):
    tenant_id: str
    resource_id: str
    version: int
    schema_version: int
    description: str
    editor_user_id: str | None
    restored_from: int | None
    created_at: str


class WorkshopVersion(WorkshopSummary):
    definition: dict[str, object]


class WorkshopPublication(TypedDict):
    source_ref: str
    display_name: str
    version: int
    definition: dict[str, object]


class WorkshopRepository(Protocol):
    def published_modules(
        self, *, transaction: TransactionContext, tenant_id: str, project_ids: Sequence[str]
    ) -> Iterator[WorkshopPublication]: ...

    def get_module(
        self, *, transaction: TransactionContext, tenant_id: str, resource_id: str
    ) -> WorkshopModule | None: ...

    def store_module(
        self, *, transaction: TransactionContext, previous_revision: int | None, record: WorkshopModule
    ) -> bool: ...

    def insert_version(self, *, transaction: TransactionContext, record: WorkshopVersion) -> None: ...

    def get_version(
        self, *, transaction: TransactionContext, tenant_id: str, resource_id: str, version: int
    ) -> WorkshopVersion | None: ...

    def list_versions(
        self, *, transaction: TransactionContext, tenant_id: str, resource_id: str, before: int | None, limit: int
    ) -> list[WorkshopSummary]: ...

    def update_description(
        self, *, transaction: TransactionContext, tenant_id: str, resource_id: str, version: int, description: str
    ) -> bool: ...
