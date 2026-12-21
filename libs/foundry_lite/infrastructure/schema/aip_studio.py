"""Independent draft and release histories with private, encrypted session payloads."""

from sqlalchemy import JSON, Column, Index, Integer, String, Table

from foundry_lite.infrastructure.schema.base import metadata

aip_studio_versions = Table(
    "aip_studio_versions",
    metadata,
    Column("tenant_id", String, primary_key=True),
    Column("resource_id", String, primary_key=True),
    Column("revision", Integer, primary_key=True),
    Column("kind", String, nullable=False),
    Column("name", String, nullable=False),
    Column("description", String, nullable=False),
    Column("author_id", String, nullable=False),
    Column("created_at", String, nullable=False),
    Column("note", String, nullable=False),
    Column("definition", JSON, nullable=False),
    Column("model_pin", JSON, nullable=False),
    Column("content_hash", String, nullable=False),
)

aip_studio_releases = Table(
    "aip_studio_releases",
    metadata,
    Column("tenant_id", String, primary_key=True),
    Column("resource_id", String, primary_key=True),
    Column("version", Integer, primary_key=True),
    Column("source_resource_id", String, nullable=False),
    Column("source_ref", String, nullable=False),
    Column("source_revision", Integer, nullable=False),
    Column("author_id", String, nullable=False),
    Column("created_at", String, nullable=False),
    Column("note", String, nullable=False),
)

aip_studio_sessions = Table(
    "aip_studio_sessions",
    metadata,
    Column("tenant_id", String, primary_key=True),
    Column("id", String, primary_key=True),
    Column("actor_user_id", String, nullable=False),
    Column("resource_id", String, nullable=False),
    Column("resource_ref", String, nullable=False),
    Column("source_resource_id", String, nullable=False),
    Column("source_revision", Integer, nullable=False),
    Column("release_version", Integer, nullable=True),
    Column("origin", String, nullable=False),
    Column("status", String, nullable=False),
    Column("revision", Integer, nullable=False),
    Column("active_run_id", String, nullable=True),
    Column("access_hash", String, nullable=False),
    Column("created_at", String, nullable=False),
    Column("updated_at", String, nullable=False),
)

aip_studio_events = Table(
    "aip_studio_events",
    metadata,
    Column("tenant_id", String, primary_key=True),
    Column("session_id", String, primary_key=True),
    Column("sequence", Integer, primary_key=True),
    Column("event_type", String, nullable=False),
    Column("run_id", String, nullable=True),
    Column("created_at", String, nullable=False),
    Column("summary", JSON, nullable=False),
    Column("artifact", JSON, nullable=False),
)

Index(
    "ix_aip_studio_sessions_by_actor",
    aip_studio_sessions.c.tenant_id,
    aip_studio_sessions.c.actor_user_id,
    aip_studio_sessions.c.resource_id,
    aip_studio_sessions.c.updated_at,
)
Index(
    "ix_aip_studio_releases_by_draft",
    aip_studio_releases.c.tenant_id,
    aip_studio_releases.c.source_resource_id,
    aip_studio_releases.c.created_at,
)
