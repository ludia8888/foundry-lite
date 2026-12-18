"""Read existing products for the administrator's explicit catalog reconciliation."""

from __future__ import annotations

from typing import Any

from sqlalchemy import and_, select

from foundry_lite.application.ports.resource_catalog_repository import ResourceCandidate
from foundry_lite.infrastructure import schema as db


def existing_candidates(transaction: Any, tenant_id: str) -> list[ResourceCandidate]:
    candidates = _dataset_candidates(transaction, tenant_id)
    candidates.extend(_source_candidates(transaction, tenant_id))
    candidates.extend(_pipeline_candidates(transaction, tenant_id))
    candidates.extend(_ontology_candidates(transaction, tenant_id))
    return candidates


def _dataset_candidates(transaction: Any, tenant_id: str) -> list[ResourceCandidate]:
    rows = (
        transaction.execute(
            select(db.datasets).where(and_(db.datasets.c.tenant_id == tenant_id, db.datasets.c.status == "active"))
        )
        .mappings()
        .all()
    )
    return [
        ResourceCandidate(
            resource_type="dataset",
            display_name=f"{row['namespace']}.{row['name']}",
            source_surface="dataset",
            source_ref=f"{row['namespace']}.{row['name']}",
            operations_path=f"/datasets/{row['namespace']}/{row['name']}",
            metadata={"datasetId": row["id"], "classification": row["classification"] or "public"},
        )
        for row in rows
    ]


def _source_candidates(transaction: Any, tenant_id: str) -> list[ResourceCandidate]:
    rows = (
        transaction.execute(select(db.source_connections).where(db.source_connections.c.tenant_id == tenant_id))
        .mappings()
        .all()
    )
    return [
        ResourceCandidate(
            resource_type="source",
            display_name=str(row["display_name"]),
            source_surface="source",
            source_ref=str(row["source_name"]),
            operations_path=f"/sources/{row['source_name']}",
            metadata={"sourceId": row["id"], "kind": row["kind"], "status": row["status"]},
        )
        for row in rows
    ]


def _pipeline_candidates(transaction: Any, tenant_id: str) -> list[ResourceCandidate]:
    pipeline_branches = getattr(db, "pipeline_branches", None)
    if pipeline_branches is None:
        return []
    rows = (
        transaction.execute(select(pipeline_branches).where(pipeline_branches.c.tenant_id == tenant_id))
        .mappings()
        .all()
    )
    return [
        ResourceCandidate(
            resource_type="pipeline",
            display_name=f"{row['pipeline_id']} / {row['name']}",
            source_surface="pipeline_branch",
            source_ref=str(row["id"]),
            operations_path=f"/pipelines/{row['pipeline_id']}/branches/{row['id']}",
            metadata={"pipelineId": row["pipeline_id"], "branchId": row["id"], "status": row["status"]},
        )
        for row in rows
    ]


def _ontology_candidates(transaction: Any, tenant_id: str) -> list[ResourceCandidate]:
    rows = (
        transaction.execute(select(db.ontology_versions).where(db.ontology_versions.c.tenant_id == tenant_id))
        .mappings()
        .all()
    )
    return [
        ResourceCandidate(
            resource_type="ontology",
            display_name=f"Ontology v{row['version_number']}",
            source_surface="ontology_version",
            source_ref=str(row["id"]),
            operations_path=f"/ontology/versions/{row['id']}",
            metadata={"versionNumber": row["version_number"], "status": row["status"]},
        )
        for row in rows
    ]
