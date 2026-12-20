"""SQLAlchemy storage primitives for SQL worksheets. The caller owns the transaction."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any, cast

from sqlalchemy import and_, delete, func, or_, select, update
from sqlalchemy.engine import Engine

from foundry_lite.application.ports.sql_worksheet_repository import (
    WorksheetDraftRow,
    WorksheetRevision,
    WorksheetRow,
    WorksheetVersionRow,
)
from foundry_lite.infrastructure import schema as db


class SqlAlchemySqlWorksheetRepository:
    def __init__(self, engine: Engine) -> None:
        self.engine = engine

    def lock_write(self, *, transaction: Any, tenant_id: str, key: str, worksheet_id: str | None) -> None:
        if self.engine.dialect.name == "postgresql":
            names = [f"sql-request/{tenant_id}/{key}"]
            if worksheet_id:
                names.append(f"sql-sheet/{tenant_id}/{worksheet_id}")
            for name in names:
                transaction.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(name, 0))))
        else:
            table = db.sql_worksheets
            transaction.execute(update(table).where(table.c.tenant_id == tenant_id, table.c.id == "").values(head=0))

    def insert_worksheet(self, *, transaction: Any, record: WorksheetRow) -> None:
        transaction.execute(db.sql_worksheets.insert().values(**record))

    def worksheet_by_id(self, *, transaction: Any, tenant_id: str, worksheet_id: str) -> WorksheetRow | None:
        table = db.sql_worksheets
        query = select(table).where(table.c.tenant_id == tenant_id, table.c.id == worksheet_id)
        row = transaction.execute(query).mappings().first()
        return cast(WorksheetRow, dict(row)) if row is not None else None

    def list_worksheets(
        self, *, transaction: Any, tenant_id: str, actor_user_id: str, resource_rids: Sequence[str], limit: int
    ) -> list[WorksheetRow]:
        table = db.sql_worksheets
        own = and_(table.c.resource_rid.is_(None), table.c.owner_user_id == actor_user_id)
        query = (
            select(table)
            .where(table.c.tenant_id == tenant_id, or_(own, table.c.resource_rid.in_(resource_rids)))
            .order_by(table.c.updated_at.desc(), table.c.id)
            .limit(limit)
        )
        return [cast(WorksheetRow, dict(row)) for row in transaction.execute(query).mappings()]

    def advance_worksheet(
        self, *, transaction: Any, tenant_id: str, worksheet_id: str, expected_version: int, now: str
    ) -> bool:
        table = db.sql_worksheets
        result = transaction.execute(
            update(table)
            .where(table.c.tenant_id == tenant_id, table.c.id == worksheet_id, table.c.head == expected_version)
            .values(head=expected_version + 1, updated_at=now)
        )
        return bool(result.rowcount == 1)

    def insert_version(self, *, transaction: Any, record: WorksheetVersionRow) -> None:
        transaction.execute(db.sql_worksheet_versions.insert().values(**record))

    def worksheet_version(
        self, *, transaction: Any, tenant_id: str, worksheet_id: str, version: int
    ) -> WorksheetVersionRow | None:
        table = db.sql_worksheet_versions
        query = select(table).where(
            table.c.tenant_id == tenant_id, table.c.worksheet_id == worksheet_id, table.c.version == version
        )
        row = transaction.execute(query).mappings().first()
        return cast(WorksheetVersionRow, dict(row)) if row is not None else None

    def list_revisions(
        self, *, transaction: Any, tenant_id: str, worksheet_id: str, before: int, limit: int
    ) -> list[WorksheetRevision]:
        table = db.sql_worksheet_versions
        query = (
            select(table.c.version, table.c.author_user_id, table.c.restored_from, table.c.created_at)
            .where(table.c.tenant_id == tenant_id, table.c.worksheet_id == worksheet_id, table.c.version < before)
            .order_by(table.c.version.desc())
            .limit(limit)
        )
        return [cast(WorksheetRevision, dict(row)) for row in transaction.execute(query).mappings()]

    def user_draft(
        self, *, transaction: Any, tenant_id: str, worksheet_id: str, actor_user_id: str
    ) -> WorksheetDraftRow | None:
        table = db.sql_worksheet_drafts
        query = select(table).where(
            table.c.tenant_id == tenant_id, table.c.worksheet_id == worksheet_id, table.c.actor_user_id == actor_user_id
        )
        row = transaction.execute(query).mappings().first()
        return cast(WorksheetDraftRow, dict(row)) if row is not None else None

    def put_draft(self, *, transaction: Any, record: WorksheetDraftRow, expected_revision: str | None) -> bool:
        table = db.sql_worksheet_drafts
        if expected_revision is None:
            transaction.execute(table.insert().values(**record))
            return True
        result = transaction.execute(
            update(table)
            .where(
                table.c.tenant_id == record["tenant_id"],
                table.c.worksheet_id == record["worksheet_id"],
                table.c.actor_user_id == record["actor_user_id"],
                table.c.revision == expected_revision,
            )
            .values(
                revision=record["revision"],
                base_version=record["base_version"],
                document=record["document"],
                updated_at=record["updated_at"],
            )
        )
        return bool(result.rowcount == 1)

    def remove_draft(
        self, *, transaction: Any, tenant_id: str, worksheet_id: str, actor_user_id: str, expected_revision: str
    ) -> bool:
        table = db.sql_worksheet_drafts
        result = transaction.execute(
            delete(table).where(
                table.c.tenant_id == tenant_id,
                table.c.worksheet_id == worksheet_id,
                table.c.actor_user_id == actor_user_id,
                table.c.revision == expected_revision,
            )
        )
        return bool(result.rowcount == 1)
