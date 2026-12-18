"""Add actor-specific Ontology Manager discovery and project type groups.

Revision ID: c9e743fb156d
Revises: b8d632ea045c
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import context, op

revision: str = "c9e743fb156d"
down_revision: str | Sequence[str] | None = "b8d632ea045c"
migration_phase: str = "expand"
release_compatibility: str = "old_and_new_app"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    local = context.get_context().dialect.name == "sqlite" and not context.is_offline_mode()
    preferences = op.create_table(
        "ontology_discovery_preferences",
        sa.Column("tenant_id", sa.String(), primary_key=True),
        sa.Column("actor_user_id", sa.String(), primary_key=True),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("favorite_objects", sa.JSON(), nullable=False),
        sa.Column("favorite_groups", sa.JSON(), nullable=False),
        sa.Column("recent_objects", sa.JSON(), nullable=False),
        sa.Column("sections", sa.JSON(), nullable=False),
        sa.Column("items_per_section", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.String(), nullable=False),
        if_not_exists=True if local else None,
    )
    groups = op.create_table(
        "ontology_type_groups",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("tenant_id", sa.String(), nullable=False),
        sa.Column("project_id", sa.String(), nullable=False),
        sa.Column("display_name", sa.String(), nullable=False),
        sa.Column("name_key", sa.String(), nullable=False),
        sa.Column("description", sa.String(), nullable=False),
        sa.Column("object_types", sa.JSON(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.Column("updated_at", sa.String(), nullable=False),
        sa.UniqueConstraint("tenant_id", "project_id", "name_key", name="uq_ontology_group_name"),
        if_not_exists=True if local else None,
    )
    if local:
        _verify_local_table(preferences)
        _verify_local_table(groups)
    if context.get_context().dialect.name == "postgresql":
        _enable_rls("ontology_discovery_preferences")
        _enable_rls("ontology_type_groups")


def _verify_local_table(table: sa.Table) -> None:
    """Accept a local reload's create_all only if the complete definition matches."""
    connection = op.get_bind()
    expected = str(sa.schema.CreateTable(table).compile(dialect=connection.dialect))
    existing = connection.scalar(
        sa.text("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = :name"),
        {"name": table.name},
    )
    if not existing or existing.split() != expected.split():
        raise RuntimeError(f"Unexpected existing SQLite schema for {table.name}")


def _enable_rls(table: str) -> None:
    op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
    op.execute(f"""
        CREATE POLICY {table}_tenant_isolation ON {table}
        USING (tenant_id=current_setting('foundry_lite.tenant_id',true))
        WITH CHECK (tenant_id=current_setting('foundry_lite.tenant_id',true))
    """)


def downgrade() -> None:
    raise NotImplementedError("S55 forward-fix policy blocks destructive production downgrades.")
