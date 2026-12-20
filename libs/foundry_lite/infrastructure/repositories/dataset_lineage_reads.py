"""Read-only, tenant-qualified lineage joins over persisted dataset versions."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any, cast

from sqlalchemy import and_, case, or_, select
from sqlalchemy.engine import Engine
from sqlalchemy.sql.selectable import ScalarSelect

from foundry_lite.application.ports.dataset_repository import DatasetHeadSelection, DatasetLineageInput
from foundry_lite.infrastructure import schema as db


def selected_version_id(tenant_id: str, selection: DatasetHeadSelection | None) -> ScalarSelect[Any]:
    """Choose one head per dataset. An explicit transaction pin overrides the branch for its dataset."""
    datasets, versions = db.datasets, db.dataset_versions
    query = select(versions.c.id).where(
        versions.c.tenant_id == tenant_id,
        versions.c.dataset_id == datasets.c.id,
    )
    if selection:
        pinned = versions.c.id == selection.version_id
        query = query.where(or_(pinned, versions.c.branch.in_([selection.branch, "main"]))).order_by(
            case((pinned, 0), (versions.c.branch == selection.branch, 1), else_=2)
        )
    return (
        query.order_by(versions.c.version_number.desc(), versions.c.id.desc())
        .limit(1)
        .correlate(datasets)
        .scalar_subquery()
    )


def read_lineage_inputs(
    engine: Engine, tenant_id: str, version_ids: Sequence[str], limit: int
) -> list[DatasetLineageInput]:
    if not version_ids:
        return []
    edge, source, target = db.lineage_edges, db.dataset_versions.alias("src"), db.dataset_versions.alias("dst")
    dataset, tx, schema = db.datasets, db.dataset_transactions, db.dataset_schemas
    statement = (
        select(
            edge.c.id.label("edge_id"),
            dataset.c.id.label("from_dataset_id"),
            dataset.c.namespace.label("from_namespace"),
            dataset.c.name.label("from_name"),
            source.c.id.label("from_version_id"),
            target.c.id.label("to_version_id"),
            dataset.c.classification.label("from_classification"),
            tx.c.metadata["securityContract"].label("from_security_contract"),
            tx.c.metadata["servingColumns"].label("from_serving_columns"),
            schema.c.schema_json["columns"].label("from_schema_columns"),
            edge.c.relation,
            edge.c.created_by_run_id.label("run_id"),
            edge.c.created_at,
        )
        .select_from(edge)
        .join(target, and_(target.c.id == edge.c.to_resource_id, target.c.tenant_id == tenant_id))
        .join(source, and_(source.c.id == edge.c.from_resource_id, source.c.tenant_id == tenant_id))
        .join(dataset, and_(dataset.c.id == source.c.dataset_id, dataset.c.tenant_id == tenant_id))
        .join(
            tx, and_(tx.c.id == source.c.transaction_id, tx.c.tenant_id == tenant_id, tx.c.dataset_id == dataset.c.id)
        )
        .join(schema, and_(schema.c.dataset_id == dataset.c.id, schema.c.version == source.c.schema_version))
        .where(
            edge.c.tenant_id == tenant_id,
            dataset.c.status == "active",
            edge.c.from_resource_type == "dataset_version",
            edge.c.to_resource_type == "dataset_version",
            edge.c.to_resource_id.in_(version_ids),
        )
        .order_by(edge.c.created_at.desc(), edge.c.id)
        .limit(limit)
    )
    with engine.begin() as conn:
        return [cast(DatasetLineageInput, dict(row)) for row in conn.execute(statement).mappings()]
