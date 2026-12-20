"""Per-user Discover settings and type groups visible through current project grants."""

from __future__ import annotations

from sqlalchemy import JSON, Column, Integer, String, Table, UniqueConstraint

from foundry_lite.infrastructure.schema.base import metadata

ontology_discovery_preferences = Table(
    "ontology_discovery_preferences",
    metadata,
    Column("tenant_id", String, primary_key=True),
    Column("actor_user_id", String, primary_key=True),
    Column("version", Integer, nullable=False),
    Column("favorite_objects", JSON, nullable=False),
    Column("favorite_groups", JSON, nullable=False),
    Column("recent_objects", JSON, nullable=False),
    Column("sections", JSON, nullable=False),
    Column("items_per_section", Integer, nullable=False),
    Column("updated_at", String, nullable=False),
)

ontology_type_groups = Table(
    "ontology_type_groups",
    metadata,
    Column("id", String, primary_key=True),
    Column("tenant_id", String, nullable=False),
    Column("project_id", String, nullable=False),
    Column("display_name", String, nullable=False),
    Column("name_key", String, nullable=False),
    Column("description", String, nullable=False),
    Column("object_types", JSON, nullable=False),
    Column("version", Integer, nullable=False),
    Column("created_at", String, nullable=False),
    Column("updated_at", String, nullable=False),
    UniqueConstraint("tenant_id", "project_id", "name_key", name="uq_ontology_group_name"),
)
