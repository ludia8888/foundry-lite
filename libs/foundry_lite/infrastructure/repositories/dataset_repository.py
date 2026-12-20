"""SQLAlchemy repository adapter for dataset repository persistence."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any, cast

from sqlalchemy import and_, insert, select, tuple_
from sqlalchemy.engine import Engine
from sqlalchemy.exc import IntegrityError

from foundry_lite.application.ports import DatasetAlreadyExistsError, DatasetRow
from foundry_lite.application.ports.dataset_repository import (
    DatasetAccessRow,
    DatasetHeadSelection,
    DatasetLineageInput,
    DatasetSearchRow,
)
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.repositories.dataset_lineage_reads import read_lineage_inputs, selected_version_id


class SqlAlchemyDatasetRepository:
    """SQLAlchemy implementation of dataset registry metadata reads/writes."""

    def __init__(self, engine: Engine) -> None:
        self.engine = engine

    def create_dataset(
        self,
        *,
        transaction: Any,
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
        partition_spec: list[str],
        sort_order: list[str],
        target_file_size_bytes: int | None,
        created_at: str,
        updated_at: str,
    ) -> None:
        try:
            transaction.execute(
                insert(db.datasets).values(
                    id=dataset_id,
                    tenant_id=tenant_id,
                    namespace=namespace,
                    name=name,
                    description=description,
                    storage_kind=storage_kind,
                    storage_uri=storage_uri,
                    owner_team=owner_team,
                    classification=classification,
                    status="active",
                    primary_key=primary_key,
                    partition_spec=partition_spec,
                    sort_order=sort_order,
                    target_file_size_bytes=target_file_size_bytes,
                    created_at=created_at,
                    updated_at=updated_at,
                )
            )
        except IntegrityError as exc:
            raise DatasetAlreadyExistsError from exc

    def find_active_dataset(self, *, tenant_id: str, namespace: str, name: str) -> DatasetRow | None:
        with self.engine.begin() as conn:
            return self.active_dataset_by_ref(
                transaction=conn,
                tenant_id=tenant_id,
                namespace=namespace,
                name=name,
            )

    def active_dataset_by_ref(
        self,
        *,
        transaction: Any,
        tenant_id: str,
        namespace: str,
        name: str,
    ) -> DatasetRow | None:
        row = (
            transaction.execute(
                select(db.datasets).where(
                    and_(
                        db.datasets.c.tenant_id == tenant_id,
                        db.datasets.c.namespace == namespace,
                        db.datasets.c.name == name,
                        db.datasets.c.status == "active",
                    )
                )
            )
            .mappings()
            .first()
        )
        return cast(DatasetRow, dict(row)) if row else None

    def dataset_by_id(
        self,
        *,
        transaction: Any,
        tenant_id: str,
        dataset_id: str,
    ) -> DatasetRow | None:
        row = (
            transaction.execute(
                select(db.datasets).where(
                    and_(
                        db.datasets.c.tenant_id == tenant_id,
                        db.datasets.c.id == dataset_id,
                    )
                )
            )
            .mappings()
            .first()
        )
        return cast(DatasetRow, dict(row)) if row else None

    def list_active_datasets(self, *, tenant_id: str) -> list[DatasetRow]:
        with self.engine.begin() as conn:
            rows = (
                conn.execute(
                    select(db.datasets)
                    .where(
                        and_(
                            db.datasets.c.tenant_id == tenant_id,
                            db.datasets.c.status == "active",
                        )
                    )
                    .order_by(db.datasets.c.namespace, db.datasets.c.name)
                )
                .mappings()
                .all()
            )
            return [cast(DatasetRow, dict(row)) for row in rows]

    def list_access_rows(
        self, *, transaction: Any, tenant_id: str, refs: Sequence[tuple[str, str]]
    ) -> list[DatasetAccessRow]:
        """Bind the serving evidence to both the latest version and the same tenant's dataset."""
        if not refs:
            return []
        datasets, versions, tx = db.datasets, db.dataset_versions, db.dataset_transactions
        statement = (
            select(
                datasets.c.namespace,
                datasets.c.name,
                datasets.c.classification,
                versions.c.id.label("version_id"),
                tx.c.id.label("transaction_id"),
                tx.c.metadata["securityContract"].label("security_contract"),
            )
            .select_from(datasets)
            .outerjoin(versions, versions.c.id == selected_version_id(tenant_id, None))
            .outerjoin(
                tx,
                and_(
                    tx.c.id == versions.c.transaction_id,
                    tx.c.dataset_id == datasets.c.id,
                    tx.c.tenant_id == tenant_id,
                ),
            )
            .where(
                datasets.c.tenant_id == tenant_id,
                datasets.c.status == "active",
                tuple_(datasets.c.namespace, datasets.c.name).in_(refs),
            )
        )
        return [cast(DatasetAccessRow, dict(row)) for row in transaction.execute(statement).mappings()]

    def list_dataset_search_rows(
        self, *, tenant_id: str, limit: int, selection: DatasetHeadSelection | None = None
    ) -> list[DatasetSearchRow]:
        datasets, versions = db.datasets, db.dataset_versions
        tx, schemas = db.dataset_transactions, db.dataset_schemas
        latest = selected_version_id(tenant_id, selection)
        statement = (
            select(
                datasets.c.id,
                datasets.c.namespace,
                datasets.c.name,
                datasets.c.description,
                datasets.c.classification,
                datasets.c.updated_at,
                datasets.c.storage_kind,
                datasets.c.owner_team,
                versions.c.branch,
                versions.c.version_number,
                versions.c.row_count,
                versions.c.byte_size,
                versions.c.schema_version,
                versions.c.status.label("version_status"),
                versions.c.created_at.label("version_created_at"),
                tx.c.tx_type,
                versions.c.id.label("version_id"),
                tx.c.id.label("transaction_id"),
                tx.c.metadata["securityContract"].label("security_contract"),
                tx.c.metadata["servingColumns"].label("serving_columns"),
                schemas.c.schema_json["columns"].label("schema_columns"),
            )
            .select_from(datasets)
            .outerjoin(versions, versions.c.id == latest)
            .outerjoin(
                tx,
                and_(
                    tx.c.id == versions.c.transaction_id, tx.c.dataset_id == datasets.c.id, tx.c.tenant_id == tenant_id
                ),
            )
            .outerjoin(
                schemas, and_(schemas.c.dataset_id == datasets.c.id, schemas.c.version == versions.c.schema_version)
            )
            .where(datasets.c.tenant_id == tenant_id, datasets.c.status == "active")
            .order_by(datasets.c.namespace, datasets.c.name)
            .limit(limit)
        )
        if selection and selection.is_pinned_only:
            statement = statement.where(versions.c.id == selection.version_id)
        with self.engine.begin() as conn:
            return [cast(DatasetSearchRow, dict(row)) for row in conn.execute(statement).mappings()]

    def list_lineage_inputs(
        self, *, tenant_id: str, version_ids: Sequence[str], limit: int
    ) -> list[DatasetLineageInput]:
        return read_lineage_inputs(self.engine, tenant_id, version_ids, limit)
