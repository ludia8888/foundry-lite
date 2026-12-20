"""Persistence boundary for personal discovery settings and project-scoped object type groups."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Protocol, TypedDict

from foundry_lite.application.ports.transaction_context import TransactionContext


class DiscoveryRow(TypedDict):
    tenant_id: str
    actor_user_id: str
    version: int
    favorite_objects: list[str]
    favorite_groups: list[str]
    recent_objects: list[str]
    sections: list[str]
    items_per_section: int
    updated_at: str


class TypeGroupRow(TypedDict):
    id: str
    tenant_id: str
    project_id: str
    display_name: str
    name_key: str
    description: str
    object_types: list[str]
    version: int
    created_at: str
    updated_at: str


class OntologyDiscoveryRepository(Protocol):
    def lock_discovery_write(
        self, *, transaction: TransactionContext, tenant_id: str, operation: str, target: str
    ) -> None: ...

    def preferences(
        self, *, transaction: TransactionContext, tenant_id: str, actor_user_id: str
    ) -> DiscoveryRow | None: ...

    def put_preferences(
        self, *, transaction: TransactionContext, record: DiscoveryRow, expected_version: int
    ) -> bool: ...

    def type_group(self, *, transaction: TransactionContext, tenant_id: str, group_id: str) -> TypeGroupRow | None: ...

    def list_type_groups(
        self, *, transaction: TransactionContext, tenant_id: str, project_ids: Sequence[str]
    ) -> list[TypeGroupRow]: ...

    def put_type_group(
        self, *, transaction: TransactionContext, record: TypeGroupRow, expected_version: int
    ) -> bool: ...
