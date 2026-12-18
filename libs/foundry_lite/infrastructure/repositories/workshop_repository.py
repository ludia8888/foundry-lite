"""Tenant-scoped Workshop versions. Transactions and catalog locks belong to the caller."""

from __future__ import annotations

from typing import Any, cast

from sqlalchemy import select, update
from sqlalchemy.engine import Engine

from foundry_lite.application.ports.workshop_repository import WorkshopModule, WorkshopSummary, WorkshopVersion
from foundry_lite.infrastructure import schema as db


class SqlAlchemyWorkshopRepository:
    def __init__(self, engine: Engine) -> None:
        self.engine = engine

    def get_module(self, *, transaction: Any, tenant_id: str, resource_id: str) -> WorkshopModule | None:
        table = db.workshop_modules
        query = select(table).where(table.c.tenant_id == tenant_id, table.c.resource_id == resource_id)
        row = transaction.execute(query).mappings().first()
        if row is None:
            return None
        values = dict(row)
        values["auto_publish_enabled"] = values.pop("auto_publish")
        values["should_prompt_description"] = values.pop("prompt_description")
        return cast(WorkshopModule, values)

    def store_module(self, *, transaction: Any, previous_revision: int | None, record: WorkshopModule) -> bool:
        """An insert is protected by the caller's source lock even when the resource is new."""
        table = db.workshop_modules
        values = dict(record)
        values["auto_publish"] = values.pop("auto_publish_enabled")
        values["prompt_description"] = values.pop("should_prompt_description")
        if previous_revision is None:
            transaction.execute(table.insert().values(**values))
            return True
        query = (
            update(table)
            .where(
                table.c.tenant_id == record["tenant_id"],
                table.c.resource_id == record["resource_id"],
                table.c.revision == previous_revision,
            )
            .values(**values)
        )
        return bool(transaction.execute(query).rowcount == 1)

    def insert_version(self, *, transaction: Any, record: WorkshopVersion) -> None:
        transaction.execute(db.workshop_versions.insert().values(**record))

    def get_version(
        self, *, transaction: Any, tenant_id: str, resource_id: str, version: int
    ) -> WorkshopVersion | None:
        table = db.workshop_versions
        query = select(table).where(
            table.c.tenant_id == tenant_id, table.c.resource_id == resource_id, table.c.version == version
        )
        row = transaction.execute(query).mappings().first()
        return cast(WorkshopVersion, dict(row)) if row is not None else None

    def list_versions(
        self, *, transaction: Any, tenant_id: str, resource_id: str, before: int | None, limit: int
    ) -> list[WorkshopSummary]:
        """Never load the saved layouts for a list of revision summaries."""
        table = db.workshop_versions
        query = select(
            table.c.tenant_id,
            table.c.resource_id,
            table.c.version,
            table.c.schema_version,
            table.c.description,
            table.c.editor_user_id,
            table.c.restored_from,
            table.c.created_at,
        ).where(table.c.tenant_id == tenant_id, table.c.resource_id == resource_id)
        if before is not None:
            query = query.where(table.c.version < before)
        rows = transaction.execute(query.order_by(table.c.version.desc()).limit(limit)).mappings()
        return [cast(WorkshopSummary, dict(row)) for row in rows]

    def update_description(
        self, *, transaction: Any, tenant_id: str, resource_id: str, version: int, description: str
    ) -> bool:
        table = db.workshop_versions
        query = (
            update(table)
            .where(table.c.tenant_id == tenant_id, table.c.resource_id == resource_id, table.c.version == version)
            .values(description=description)
        )
        return bool(transaction.execute(query).rowcount == 1)
