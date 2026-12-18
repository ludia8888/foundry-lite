"""SQL worksheet references, immutable versions and per-user pending changes."""

from __future__ import annotations

from sqlalchemy import JSON, Column, Index, Integer, String, Table, UniqueConstraint

from foundry_lite.infrastructure.schema.base import metadata

sql_worksheets = Table(
    "sql_worksheets",
    metadata,
    Column("id", String, primary_key=True),
    Column("tenant_id", String, nullable=False),
    Column("owner_user_id", String, nullable=False),
    Column("display_name", String, nullable=False),
    Column("resource_rid", String, nullable=True),
    Column("head", Integer, nullable=False),
    Column("created_at", String, nullable=False),
    Column("updated_at", String, nullable=False),
    UniqueConstraint("tenant_id", "resource_rid", name="uq_sql_worksheets_resource"),
    Index("ix_sql_worksheets_owner", "tenant_id", "owner_user_id", "updated_at"),
)

sql_worksheet_versions = Table(
    "sql_worksheet_versions",
    metadata,
    Column("tenant_id", String, primary_key=True),
    Column("worksheet_id", String, primary_key=True),
    Column("version", Integer, primary_key=True),
    Column("document", JSON, nullable=False),
    Column("author_user_id", String, nullable=False),
    Column("restored_from", Integer, nullable=True),
    Column("created_at", String, nullable=False),
)

sql_worksheet_drafts = Table(
    "sql_worksheet_drafts",
    metadata,
    Column("tenant_id", String, primary_key=True),
    Column("worksheet_id", String, primary_key=True),
    Column("actor_user_id", String, primary_key=True),
    Column("revision", String, nullable=False),
    Column("base_version", Integer, nullable=False),
    Column("document", JSON, nullable=False),
    Column("updated_at", String, nullable=False),
)
