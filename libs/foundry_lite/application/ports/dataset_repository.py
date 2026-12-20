"""Application port contract for dataset repository."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Protocol, TypedDict

from foundry_lite.application.ports.transaction_context import TransactionContext


class DatasetAlreadyExistsError(Exception):
    """Raised when the metadata store rejects a duplicate active dataset."""


DatasetPartitionSpec = list[str]
DatasetSortOrder = list[str]


class DatasetRow(TypedDict):
    id: str
    tenant_id: str
    namespace: str
    name: str
    description: str | None
    storage_kind: str
    storage_uri: str | None
    owner_team: str | None
    classification: str | None
    status: str
    primary_key: list[str]
    partition_spec: DatasetPartitionSpec
    sort_order: DatasetSortOrder
    target_file_size_bytes: int | None
    created_at: str
    updated_at: str


@dataclass(frozen=True)
class DatasetHeadSelection:
    branch: str = "main"
    version_id: str | None = None
    is_pinned_only: bool = False


class DatasetLineageInput(TypedDict):
    edge_id: str
    from_dataset_id: str
    from_namespace: str
    from_name: str
    from_version_id: str
    to_version_id: str
    from_classification: str | None
    from_security_contract: object
    from_serving_columns: object
    from_schema_columns: object
    relation: str
    run_id: str | None
    created_at: str


class DatasetAccessRow(TypedDict):
    """Minimal evidence needed to authorize a current dataset on a read path."""

    namespace: str
    name: str
    classification: str | None
    version_id: str | None
    transaction_id: str | None
    security_contract: object


class DatasetSearchRow(TypedDict):
    """Search metadata, excluding storage addresses and data rows."""

    id: str
    namespace: str
    name: str
    description: str | None
    classification: str | None
    updated_at: str
    storage_kind: str
    owner_team: str | None
    version_id: str | None
    version_number: int | None
    version_status: str | None
    version_created_at: str | None
    row_count: int | None
    byte_size: int | None
    schema_version: int | None
    branch: str | None
    tx_type: str | None
    transaction_id: str | None
    security_contract: object
    serving_columns: object
    schema_columns: object


class DatasetRepository(Protocol):
    """DB boundary for dataset registry metadata."""

    def create_dataset(
        self,
        *,
        transaction: TransactionContext,
        dataset_id: str,
        tenant_id: str,
        namespace: str,
        name: str,
        description: str | None,
        storage_kind: str,
        storage_uri: str,
        owner_team: str | None,
        classification: str | None,
        primary_key: list[str],
        partition_spec: DatasetPartitionSpec,
        sort_order: DatasetSortOrder,
        target_file_size_bytes: int | None,
        created_at: str,
        updated_at: str,
    ) -> None:
        """Persist a dataset registry row."""
        ...

    def find_active_dataset(self, *, tenant_id: str, namespace: str, name: str) -> DatasetRow | None:
        """Return the active dataset row for a tenant/ref pair."""
        ...

    def active_dataset_by_ref(
        self,
        *,
        transaction: TransactionContext,
        tenant_id: str,
        namespace: str,
        name: str,
    ) -> DatasetRow | None:
        """Return one active tenant-scoped dataset inside the caller transaction."""
        ...

    def dataset_by_id(
        self,
        *,
        transaction: TransactionContext,
        tenant_id: str,
        dataset_id: str,
    ) -> DatasetRow | None:
        """Return one tenant-scoped dataset row inside the caller transaction."""
        ...

    def list_active_datasets(self, *, tenant_id: str) -> list[DatasetRow]:
        """Return all active dataset rows for one tenant in stable order."""
        ...

    def list_access_rows(
        self, *, transaction: TransactionContext, tenant_id: str, refs: Sequence[tuple[str, str]]
    ) -> list[DatasetAccessRow]:
        """Return only active requested refs, including targets with no published version."""
        ...

    def list_dataset_search_rows(
        self, *, tenant_id: str, limit: int, selection: DatasetHeadSelection | None = None
    ) -> list[DatasetSearchRow]:
        """Return latest serving and security evidence in one tenant-scoped query."""
        ...

    def list_lineage_inputs(
        self, *, tenant_id: str, version_ids: Sequence[str], limit: int
    ) -> list[DatasetLineageInput]:
        """Load exact recorded input versions and their serving evidence for selected outputs."""
        ...
