"""Per-user application pins and individual object bookmarks, isolated by tenant."""

from sqlalchemy import JSON, Column, Integer, String, Table

from foundry_lite.infrastructure.schema.base import metadata

workspace_navigation = Table(
    "workspace_navigation",
    metadata,
    Column("tenant_id", String, primary_key=True),
    Column("actor_user_id", String, primary_key=True),
    Column("version", Integer, nullable=False),
    Column("app_ids", JSON, nullable=True),
    Column("object_refs", JSON, nullable=False),
    Column("updated_at", String, nullable=False),
)
