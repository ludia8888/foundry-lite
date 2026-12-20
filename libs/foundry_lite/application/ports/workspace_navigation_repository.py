"""Tenant and user scoped personal navigation storage."""

from typing import Protocol, TypedDict

from foundry_lite.application.ports.transaction_context import TransactionContext


class Bookmark(TypedDict):
    objectType: str
    objectId: str


class NavigationRow(TypedDict):
    tenant_id: str
    actor_user_id: str
    version: int
    app_ids: list[str] | None
    object_refs: list[Bookmark]
    updated_at: str


class WorkspaceNavigationRepository(Protocol):
    def lock_change(self, *, transaction: TransactionContext, tenant_id: str, operation: str, target: str) -> None: ...

    def preferences(
        self, *, transaction: TransactionContext, tenant_id: str, actor_user_id: str
    ) -> NavigationRow | None: ...

    def put_preferences(
        self, *, transaction: TransactionContext, record: NavigationRow, expected_version: int
    ) -> bool: ...
