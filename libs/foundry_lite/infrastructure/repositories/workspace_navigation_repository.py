"""SQL storage with transaction-scoped serialization and optimistic revisions for shortcuts."""

from __future__ import annotations

from typing import Any, cast

from sqlalchemy import func, select, update
from sqlalchemy.engine import Engine

from foundry_lite.application.ports.workspace_navigation_repository import NavigationRow
from foundry_lite.infrastructure import schema as db


class SqlAlchemyWorkspaceNavigationRepository:
    def __init__(self, engine: Engine) -> None:
        self.engine = engine

    def lock_change(self, *, transaction: Any, tenant_id: str, operation: str, target: str) -> None:
        if self.engine.dialect.name == "postgresql":
            for label in (f"shortcuts-change/{tenant_id}/{operation}", f"shortcuts-state/{tenant_id}/{target}"):
                transaction.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(label, 0))))
        else:
            table = db.workspace_navigation
            transaction.execute(
                update(table)
                .where(table.c.tenant_id == tenant_id, table.c.actor_user_id == "")
                .values(version=table.c.version)
            )

    def preferences(self, *, transaction: Any, tenant_id: str, actor_user_id: str) -> NavigationRow | None:
        t = db.workspace_navigation
        q = select(t).where(t.c.tenant_id == tenant_id, t.c.actor_user_id == actor_user_id)
        row = transaction.execute(q).mappings().first()
        return cast(NavigationRow, dict(row)) if row is not None else None

    def put_preferences(self, *, transaction: Any, record: NavigationRow, expected_version: int) -> bool:
        t = db.workspace_navigation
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
