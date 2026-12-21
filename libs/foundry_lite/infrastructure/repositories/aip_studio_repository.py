"""Storage only. Compass access, session ownership and transition rules belong in the services."""

from __future__ import annotations

from typing import Any, cast

from sqlalchemy import insert, select
from sqlalchemy.engine import Engine

from foundry_lite.application.ports.aip_studio_repository import (
    StudioEvent,
    StudioRelease,
    StudioSession,
    StudioVersion,
    StudioVersionSummary,
)
from foundry_lite.application.state_transitions import STUDIO_SESSION_TRANSITIONS
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.repositories.status_cas import cas_status_update


class SqlAlchemyAipStudioRepository:
    def __init__(self, engine: Engine) -> None:
        self.engine = engine

    def insert_version(self, *, transaction: Any, record: StudioVersion) -> None:
        transaction.execute(insert(db.aip_studio_versions).values({**record, "tenant_id": record["tenant_id"]}))

    def get_version(
        self, *, transaction: Any, tenant_id: str, resource_id: str, revision: int | None
    ) -> StudioVersion | None:
        t = db.aip_studio_versions
        query = select(t).where(t.c.tenant_id == tenant_id, t.c.resource_id == resource_id)
        if revision is not None:
            query = query.where(t.c.revision == revision)
        row = transaction.execute(query.order_by(t.c.revision.desc()).limit(1)).mappings().first()
        return cast(StudioVersion, dict(row)) if row else None

    def list_versions(
        self, *, transaction: Any, tenant_id: str, resource_id: str, before: int | None = None, limit: int = 50
    ) -> list[StudioVersionSummary]:
        t = db.aip_studio_versions
        query = select(*(c for c in t.c if c.name not in {"definition", "model_pin"})).where(
            t.c.tenant_id == tenant_id, t.c.resource_id == resource_id
        )
        if before is not None:
            query = query.where(t.c.revision < before)
        rows = transaction.execute(query.order_by(t.c.revision.desc()).limit(limit)).mappings()
        return [cast(StudioVersionSummary, dict(row)) for row in rows]

    def publication_ids(self, *, transaction: Any, tenant_id: str, source_resource_id: str) -> list[str]:
        t = db.aip_studio_releases
        q = (
            select(t.c.resource_id)
            .where(t.c.tenant_id == tenant_id, t.c.source_resource_id == source_resource_id)
            .distinct()
        )
        return list(transaction.execute(q).scalars())

    def insert_release(self, *, transaction: Any, record: StudioRelease) -> None:
        transaction.execute(insert(db.aip_studio_releases).values({**record, "tenant_id": record["tenant_id"]}))

    def get_release(
        self, *, transaction: Any, tenant_id: str, resource_id: str, version: int | None
    ) -> StudioRelease | None:
        t = db.aip_studio_releases
        query = select(t).where(t.c.tenant_id == tenant_id, t.c.resource_id == resource_id)
        if version is not None:
            query = query.where(t.c.version == version)
        row = transaction.execute(query.order_by(t.c.version.desc()).limit(1)).mappings().first()
        return cast(StudioRelease, dict(row)) if row else None

    def list_releases(
        self, *, transaction: Any, tenant_id: str, resource_id: str, limit: int = 50
    ) -> list[StudioRelease]:
        t = db.aip_studio_releases
        query = select(t).where(t.c.tenant_id == tenant_id, t.c.resource_id == resource_id)
        rows = transaction.execute(query.order_by(t.c.version.desc()).limit(limit)).mappings()
        return [cast(StudioRelease, dict(row)) for row in rows]

    def save_session(self, *, transaction: Any, record: StudioSession, previous_revision: int | None) -> bool:
        """Append a known revision only for the same owner and an allowed state change."""
        t = db.aip_studio_sessions
        if previous_revision is None:
            if record["revision"] != 1 or record["status"] != "open":
                return False
            transaction.execute(insert(db.aip_studio_sessions).values({**record, "tenant_id": record["tenant_id"]}))
            return True
        transition = STUDIO_SESSION_TRANSITIONS.get(record["status"])
        if transition is None or record["revision"] != previous_revision + 1:
            return False
        return cas_status_update(
            transaction,
            t,
            tenant_id=record["tenant_id"],
            row_id=record["id"],
            transition=transition,
            conditions=(t.c.actor_user_id == record["actor_user_id"], t.c.revision == previous_revision),
            values={
                "revision": record["revision"],
                "updated_at": record["updated_at"],
                "active_run_id": record["active_run_id"],
            },
        )

    def get_session(
        self, *, transaction: Any, tenant_id: str, actor_user_id: str, session_id: str
    ) -> StudioSession | None:
        t = db.aip_studio_sessions
        query = select(t).where(t.c.tenant_id == tenant_id, t.c.actor_user_id == actor_user_id, t.c.id == session_id)
        row = transaction.execute(query).mappings().first()
        return cast(StudioSession, dict(row)) if row else None

    def list_sessions(
        self, *, transaction: Any, tenant_id: str, actor_user_id: str, resource_id: str, limit: int = 100
    ) -> list[StudioSession]:
        t = db.aip_studio_sessions
        query = select(t).where(
            t.c.tenant_id == tenant_id, t.c.actor_user_id == actor_user_id, t.c.resource_id == resource_id
        )
        rows = transaction.execute(query.order_by(t.c.updated_at.desc(), t.c.id).limit(limit)).mappings()
        return [cast(StudioSession, dict(row)) for row in rows]

    def insert_event(self, *, transaction: Any, record: StudioEvent) -> None:
        transaction.execute(insert(db.aip_studio_events).values({**record, "tenant_id": record["tenant_id"]}))

    def list_events(self, *, transaction: Any, tenant_id: str, session_id: str, through: int) -> list[StudioEvent]:
        t = db.aip_studio_events
        query = select(t).where(t.c.tenant_id == tenant_id, t.c.session_id == session_id, t.c.sequence <= through)
        rows = transaction.execute(query.order_by(t.c.sequence)).mappings()
        return [cast(StudioEvent, dict(row)) for row in rows]
