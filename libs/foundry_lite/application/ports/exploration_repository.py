"""Immutable Object Explorer views and explicit static snapshots, scoped by workspace."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Literal, Protocol, TypedDict

from foundry_lite.application.ports.transaction_context import TransactionContext

ExplorationKind = Literal["exploration", "list"]


class ExplorationPill(TypedDict):
    property: str
    op: Literal["eq", "gte", "lte", "contains"]
    value: str


class ExplorationChart(TypedDict):
    kind: Literal["bar", "distribution", "linked"]
    property: str
    isWide: bool
    metric: str
    stackBy: str | None
    link: str | None
    target: str | None


class ExplorationSort(TypedDict):
    property: str
    direction: Literal["asc", "desc"]


class ExplorationComparison(TypedDict):
    basePills: list[ExplorationPill]
    baseSearch: str
    condition: ExplorationPill | None
    color: str
    side: Literal["primary", "secondary"]


class ExplorationLayout(TypedDict):
    view: Literal["explore", "results"]
    sort: ExplorationSort | None
    hiddenProperties: list[str]
    search: str
    pills: list[ExplorationPill]
    charts: list[ExplorationChart] | None
    comparison: ExplorationComparison | None


class ExplorationDocument(TypedDict):
    description: str
    layout: ExplorationLayout | None
    objectIds: list[str] | None


class ExplorationRow(TypedDict):
    id: str
    tenant_id: str
    owner_user_id: str
    display_name: str
    resource_rid: str | None
    object_type: str
    kind: ExplorationKind
    head: int
    created_at: str
    updated_at: str


class ExplorationRevision(TypedDict):
    version: int
    author_user_id: str
    restored_from: int | None
    created_at: str


class ExplorationVersion(ExplorationRevision):
    tenant_id: str
    exploration_id: str
    document: ExplorationDocument


class ExplorationRepository(Protocol):
    def lock_write(
        self, *, transaction: TransactionContext, tenant_id: str, key: str, exploration_id: str | None
    ) -> None: ...

    def insert_exploration(self, *, transaction: TransactionContext, record: ExplorationRow) -> None: ...

    def exploration_by_id(
        self, *, transaction: TransactionContext, tenant_id: str, exploration_id: str
    ) -> ExplorationRow | None: ...

    def list_explorations(
        self,
        *,
        transaction: TransactionContext,
        tenant_id: str,
        actor_user_id: str,
        resource_rids: Sequence[str],
        limit: int,
    ) -> list[ExplorationRow]: ...

    def advance_exploration(
        self, *, transaction: TransactionContext, tenant_id: str, exploration_id: str, expected_version: int, now: str
    ) -> bool: ...

    def insert_version(self, *, transaction: TransactionContext, record: ExplorationVersion) -> None: ...

    def exploration_version(
        self, *, transaction: TransactionContext, tenant_id: str, exploration_id: str, version: int
    ) -> ExplorationVersion | None: ...

    def list_revisions(
        self, *, transaction: TransactionContext, tenant_id: str, exploration_id: str, before: int, limit: int
    ) -> list[ExplorationRevision]: ...

    def favorite_ids(self, *, transaction: TransactionContext, tenant_id: str, actor_user_id: str) -> set[str]: ...

    def set_favorite(
        self,
        *,
        transaction: TransactionContext,
        tenant_id: str,
        actor_user_id: str,
        exploration_id: str,
        is_active: bool,
        now: str,
    ) -> bool: ...
