"""Workshop heads hold independent edit and publication pointers. Saved definitions stay immutable."""

from __future__ import annotations

from sqlalchemy import JSON, Boolean, Column, Integer, String, Table

from foundry_lite.infrastructure.schema.base import metadata

workshop_modules = Table(
    "workshop_modules",
    metadata,
    Column("tenant_id", String, primary_key=True),
    Column("resource_id", String, primary_key=True),
    Column("revision", Integer, nullable=False),
    Column("head_version", Integer, nullable=False),
    Column("published_version", Integer, nullable=True),
    Column("auto_publish", Boolean, nullable=False),
    Column("prompt_description", Boolean, nullable=False),
    Column("updated_at", String, nullable=False),
)

workshop_versions = Table(
    "workshop_versions",
    metadata,
    Column("tenant_id", String, primary_key=True),
    Column("resource_id", String, primary_key=True),
    Column("version", Integer, primary_key=True),
    Column("schema_version", Integer, nullable=False),
    Column("definition", JSON, nullable=False),
    Column("description", String, nullable=False),
    Column("editor_user_id", String, nullable=True),
    Column("restored_from", Integer, nullable=True),
    Column("created_at", String, nullable=False),
)
