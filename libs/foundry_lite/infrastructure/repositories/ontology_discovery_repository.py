"""Transactional SQL storage for Discover preferences and ontology type groups."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any, cast

from sqlalchemy import func, select, update
from sqlalchemy.engine import Engine

from foundry_lite.application.ports.ontology_discovery_repository import DiscoveryRow, TypeGroupRow
from foundry_lite.infrastructure import schema as db


class SqlAlchemyOntologyDiscoveryRepository:
    def __init__(self, engine: Engine) -> None:
        self.engine = engine

    def lock_discovery_write(self, *, transaction: Any, tenant_id: str, operation: str, target: str) -> None:
        if self.engine.dialect.name == "postgresql":
            for label in (f"ontology-command/{tenant_id}/{operation}", f"ontology-record/{tenant_id}/{target}"):
                transaction.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(label, 0))))
        else:
            table = db.ontology_discovery_preferences
            transaction.execute(
                update(table)
                .where(table.c.tenant_id == tenant_id, table.c.actor_user_id == "")
                .values(version=table.c.version)
            )

    def preferences(self, *, transaction: Any, tenant_id: str, actor_user_id: str) -> DiscoveryRow | None:
        t = db.ontology_discovery_preferences
        q = select(t).where(t.c.tenant_id == tenant_id, t.c.actor_user_id == actor_user_id)
        row = transaction.execute(q).mappings().first()
        return cast(DiscoveryRow, dict(row)) if row is not None else None

    def put_preferences(self, *, transaction: Any, record: DiscoveryRow, expected_version: int) -> bool:
        t = db.ontology_discovery_preferences
        if expected_version == 0:
            transaction.execute(t.insert().values(**record))
            return True
        result = transaction.execute(
            update(t)
            .where(
                t.c.tenant_id == record["tenant_id"],
                t.c.actor_user_id == record["actor_user_id"],
                t.c.version == expected_version,
            )
            .values(**record)
        )
        return bool(result.rowcount == 1)

    def type_group(self, *, transaction: Any, tenant_id: str, group_id: str) -> TypeGroupRow | None:
        t = db.ontology_type_groups
        q = select(t).where(t.c.tenant_id == tenant_id, t.c.id == group_id)
        row = transaction.execute(q).mappings().first()
        return cast(TypeGroupRow, dict(row)) if row is not None else None

    def list_type_groups(self, *, transaction: Any, tenant_id: str, project_ids: Sequence[str]) -> list[TypeGroupRow]:
        if not project_ids:
            return []
        t = db.ontology_type_groups
        q = select(t).where(t.c.tenant_id == tenant_id, t.c.project_id.in_(project_ids)).order_by(t.c.name_key, t.c.id)
        return [cast(TypeGroupRow, dict(row)) for row in transaction.execute(q).mappings()]

    def put_type_group(self, *, transaction: Any, record: TypeGroupRow, expected_version: int) -> bool:
        t = db.ontology_type_groups
        if expected_version == 0:
            transaction.execute(t.insert().values(**record))
            return True
        result = transaction.execute(
            update(t)
            .where(
                t.c.tenant_id == record["tenant_id"],
                t.c.project_id == record["project_id"],
                t.c.id == record["id"],
                t.c.version == expected_version,
            )
            .values(**record)
        )
        return bool(result.rowcount == 1)
