"""SQLAlchemy storage for versioned explorations and personal favorites. The caller owns the transaction."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any, cast

from sqlalchemy import and_, delete, func, or_, select, update
from sqlalchemy.engine import Engine

from foundry_lite.application.ports.exploration_repository import (
    ExplorationRevision,
    ExplorationRow,
    ExplorationVersion,
)
from foundry_lite.infrastructure import schema as db


class SqlAlchemyExplorationRepository:
    def __init__(self, engine: Engine) -> None:
        self.engine = engine

    def lock_write(self, *, transaction: Any, tenant_id: str, key: str, exploration_id: str | None) -> None:
        if self.engine.dialect.name == "postgresql":
            names = [f"explorer-request/{tenant_id}/{key}"]
            if exploration_id:
                names.append(f"explorer-doc/{tenant_id}/{exploration_id}")
            for name in names:
                transaction.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(name, 0))))
        else:
            table = db.explorations
            transaction.execute(
                update(table).where(table.c.tenant_id == tenant_id, table.c.id == "").values(head=table.c.head)
            )

    def insert_exploration(self, *, transaction: Any, record: ExplorationRow) -> None:
        transaction.execute(db.explorations.insert().values(**record))

    def exploration_by_id(self, *, transaction: Any, tenant_id: str, exploration_id: str) -> ExplorationRow | None:
        table = db.explorations
        query = select(table).where(table.c.tenant_id == tenant_id, table.c.id == exploration_id)
        row = transaction.execute(query).mappings().first()
        return cast(ExplorationRow, dict(row)) if row is not None else None

    def list_explorations(
        self, *, transaction: Any, tenant_id: str, actor_user_id: str, resource_rids: Sequence[str], limit: int
    ) -> list[ExplorationRow]:
        table = db.explorations
        own = and_(table.c.resource_rid.is_(None), table.c.owner_user_id == actor_user_id)
        query = (
            select(table)
            .where(table.c.tenant_id == tenant_id, or_(own, table.c.resource_rid.in_(resource_rids)))
            .order_by(table.c.updated_at.desc(), table.c.id)
            .limit(limit)
        )
        return [cast(ExplorationRow, dict(row)) for row in transaction.execute(query).mappings()]

    def advance_exploration(
        self, *, transaction: Any, tenant_id: str, exploration_id: str, expected_version: int, now: str
    ) -> bool:
        table = db.explorations
        result = transaction.execute(
            update(table)
            .where(table.c.tenant_id == tenant_id, table.c.id == exploration_id, table.c.head == expected_version)
            .values(head=expected_version + 1, updated_at=now)
        )
        return bool(result.rowcount == 1)

    def insert_version(self, *, transaction: Any, record: ExplorationVersion) -> None:
        transaction.execute(db.exploration_versions.insert().values(**record))

    def exploration_version(
        self, *, transaction: Any, tenant_id: str, exploration_id: str, version: int
    ) -> ExplorationVersion | None:
        table = db.exploration_versions
        query = select(table).where(
            table.c.tenant_id == tenant_id, table.c.exploration_id == exploration_id, table.c.version == version
        )
        row = transaction.execute(query).mappings().first()
        return cast(ExplorationVersion, dict(row)) if row is not None else None

    def list_revisions(
        self, *, transaction: Any, tenant_id: str, exploration_id: str, before: int, limit: int
    ) -> list[ExplorationRevision]:
        table = db.exploration_versions
        query = (
            select(table.c.version, table.c.author_user_id, table.c.restored_from, table.c.created_at)
            .where(table.c.tenant_id == tenant_id, table.c.exploration_id == exploration_id, table.c.version < before)
            .order_by(table.c.version.desc())
            .limit(limit)
        )
        return [cast(ExplorationRevision, dict(row)) for row in transaction.execute(query).mappings()]

    def favorite_ids(self, *, transaction: Any, tenant_id: str, actor_user_id: str) -> set[str]:
        table = db.exploration_favorites
        statement = select(table.c.exploration_id).where(
            table.c.tenant_id == tenant_id, table.c.actor_user_id == actor_user_id
        )
        return set(transaction.execute(statement).scalars())

    def set_favorite(
        self, *, transaction: Any, tenant_id: str, actor_user_id: str, exploration_id: str, is_active: bool, now: str
    ) -> bool:
        table = db.exploration_favorites
        account_file = and_(table.c.actor_user_id == actor_user_id, table.c.exploration_id == exploration_id)
        if not is_active:
            remove = delete(table).where(table.c.tenant_id == tenant_id, account_file)
            return bool(transaction.execute(remove).rowcount == 1)
        lookup = select(table.c.created_at).where(table.c.tenant_id == tenant_id, account_file)
        present = transaction.execute(lookup).scalar_one_or_none()
        if present is not None:
            return False
        transaction.execute(
            table.insert().values(
                tenant_id=tenant_id, actor_user_id=actor_user_id, exploration_id=exploration_id, created_at=now
            )
        )
        return True
