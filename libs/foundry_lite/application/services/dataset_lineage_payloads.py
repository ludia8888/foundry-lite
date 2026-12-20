"""Stable, storage-free projections for graph navigation and version-backed logic."""

from __future__ import annotations

from typing import TypedDict

from foundry_lite.application.ports.compute_adapter import SqlColumnExplanation
from foundry_lite.application.ports.dataset_repository import DatasetLineageInput, DatasetSearchRow
from foundry_lite.application.services.dataset.serving_projection import serving_fieldnames


class LineageVersion(TypedDict):
    id: str
    dataset_id: str
    transaction_id: str
    branch: str
    version_number: int
    row_count: int
    byte_size: int
    schema_version: int
    status: str
    created_at: str


class LineageDataset(TypedDict):
    id: str
    name: str
    namespace: str
    storage_kind: str
    owner_team: str | None
    version: LineageVersion | None
    transactionType: str | None
    columns: list[str]


class LineageDependency(TypedDict):
    id: str
    sourceDatasetId: str
    sourceVersionId: str
    targetVersionId: str
    relation: str
    runId: str | None
    createdAt: str


class LineageGraph(TypedDict):
    datasets: list[LineageDataset]
    links: list[LineageDependency]
    branch: str
    pinnedVersionId: str | None
    isLimited: bool


class LineageLogic(TypedDict):
    versionId: str
    runId: str | None
    transform: str | None
    language: str | None
    sourceHash: str | None
    sql: str | None
    columns: list[SqlColumnExplanation]
    reason: str | None


def _version(row: DatasetSearchRow) -> LineageVersion | None:
    if row["version_id"] is None or row["transaction_id"] is None:
        return None
    return LineageVersion(
        id=row["version_id"],
        dataset_id=row["id"],
        transaction_id=row["transaction_id"],
        branch=row["branch"] or "",
        version_number=row["version_number"] or 0,
        row_count=row["row_count"] or 0,
        byte_size=row["byte_size"] or 0,
        schema_version=row["schema_version"] or 0,
        status=row["version_status"] or "",
        created_at=row["version_created_at"] or "",
    )


def lineage_dataset(row: DatasetSearchRow, masked: set[str]) -> LineageDataset:
    fields = serving_fieldnames(row["serving_columns"], row["schema_columns"])
    return LineageDataset(
        id=row["id"],
        name=row["name"],
        namespace=row["namespace"],
        owner_team=row["owner_team"],
        storage_kind=row["storage_kind"],
        version=_version(row),
        transactionType=row["tx_type"],
        columns=[key for key in fields if key.casefold() not in masked],
    )


def lineage_dependency(row: DatasetLineageInput) -> LineageDependency:
    return LineageDependency(
        id=row["edge_id"],
        sourceDatasetId=row["from_dataset_id"],
        sourceVersionId=row["from_version_id"],
        targetVersionId=row["to_version_id"],
        relation=row["relation"],
        runId=row["run_id"],
        createdAt=row["created_at"],
    )


def unavailable_logic(version_id: str, reason: str) -> LineageLogic:
    return LineageLogic(
        versionId=version_id,
        runId=None,
        transform=None,
        language=None,
        sourceHash=None,
        sql=None,
        columns=[],
        reason=reason,
    )
