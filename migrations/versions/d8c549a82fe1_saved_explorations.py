"""Add versioned Object Explorer views, static lists and personal favorites.

Revision ID: d8c549a82fe1
Revises: c9e743fb156d
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import context, op

revision: str = "d8c549a82fe1"
down_revision: str | Sequence[str] | None = "c9e743fb156d"
migration_phase: str = "expand"
release_compatibility: str = "old_and_new_app"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "explorations",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("tenant_id", sa.String(), nullable=False),
        sa.Column("owner_user_id", sa.String(), nullable=False),
        sa.Column("display_name", sa.String(), nullable=False),
        sa.Column("resource_rid", sa.String(), nullable=True),
        sa.Column("object_type", sa.String(), nullable=False),
        sa.Column("kind", sa.String(), nullable=False),
        sa.Column("head", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.Column("updated_at", sa.String(), nullable=False),
        sa.UniqueConstraint("tenant_id", "resource_rid", name="uq_explorations_resource"),
    )
    op.create_table(
        "exploration_versions",
        sa.Column("tenant_id", sa.String(), primary_key=True),
        sa.Column("exploration_id", sa.String(), primary_key=True),
        sa.Column("version", sa.Integer(), primary_key=True),
        sa.Column("document", sa.JSON(), nullable=False),
        sa.Column("author_user_id", sa.String(), nullable=False),
        sa.Column("restored_from", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.String(), nullable=False),
    )
    op.create_table(
        "exploration_favorites",
        sa.Column("tenant_id", sa.String(), primary_key=True),
        sa.Column("actor_user_id", sa.String(), primary_key=True),
        sa.Column("exploration_id", sa.String(), primary_key=True),
        sa.Column("created_at", sa.String(), nullable=False),
    )
    op.create_index("ix_explorations_owner", "explorations", ["tenant_id", "owner_user_id", "updated_at"])
    if context.get_context().dialect.name == "postgresql":
        _enable_rls("explorations")
        _enable_rls("exploration_versions")
        _enable_rls("exploration_favorites")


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
