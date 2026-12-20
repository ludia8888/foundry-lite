"""Versioned layouts, fixed selections and actor-specific favorites in Object Explorer."""

from __future__ import annotations

from sqlalchemy import JSON, Column, Index, Integer, String, Table, UniqueConstraint

from foundry_lite.infrastructure.schema.base import metadata

explorations = Table(
    "explorations",
    metadata,
    Column("id", String, primary_key=True),
    Column("tenant_id", String, nullable=False),
    Column("owner_user_id", String, nullable=False),
    Column("display_name", String, nullable=False),
    Column("resource_rid", String, nullable=True),
    Column("object_type", String, nullable=False),
    Column("kind", String, nullable=False),
    Column("head", Integer, nullable=False),
    Column("created_at", String, nullable=False),
    Column("updated_at", String, nullable=False),
    UniqueConstraint("tenant_id", "resource_rid", name="uq_explorations_resource"),
    Index("ix_explorations_owner", "tenant_id", "owner_user_id", "updated_at"),
)

exploration_versions = Table(
    "exploration_versions",
    metadata,
    Column("tenant_id", String, primary_key=True),
    Column("exploration_id", String, primary_key=True),
    Column("version", Integer, primary_key=True),
    Column("document", JSON, nullable=False),
    Column("author_user_id", String, nullable=False),
    Column("restored_from", Integer, nullable=True),
    Column("created_at", String, nullable=False),
)

exploration_favorites = Table(
    "exploration_favorites",
    metadata,
    Column("tenant_id", String, primary_key=True),
    Column("actor_user_id", String, primary_key=True),
    Column("exploration_id", String, primary_key=True),
    Column("created_at", String, nullable=False),
)
