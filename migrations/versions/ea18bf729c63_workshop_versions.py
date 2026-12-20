"""Add Workshop draft, publication and version history tables.

Revision ID: ea18bf729c63
Revises: d8c549a82fe1
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import context, op

revision: str = "ea18bf729c63"
down_revision: str | Sequence[str] | None = "d8c549a82fe1"
migration_phase: str = "expand"
release_compatibility: str = "old_and_new_app"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "workshop_modules",
        sa.Column("tenant_id", sa.String(), primary_key=True),
        sa.Column("resource_id", sa.String(), primary_key=True),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("head_version", sa.Integer(), nullable=False),
        sa.Column("published_version", sa.Integer(), nullable=True),
        sa.Column("auto_publish", sa.Boolean(), nullable=False),
        sa.Column("prompt_description", sa.Boolean(), nullable=False),
        sa.Column("updated_at", sa.String(), nullable=False),
    )

    op.create_table(
        "workshop_versions",
        sa.Column("tenant_id", sa.String(), primary_key=True),
        sa.Column("resource_id", sa.String(), primary_key=True),
        sa.Column("version", sa.Integer(), primary_key=True),
        sa.Column("schema_version", sa.Integer(), nullable=False),
        sa.Column("definition", sa.JSON(), nullable=False),
        sa.Column("description", sa.String(), nullable=False),
        sa.Column("editor_user_id", sa.String(), nullable=True),
        sa.Column("restored_from", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.String(), nullable=False),
    )
    if context.get_context().dialect.name == "postgresql":
        _enable_rls("workshop_modules")
        _enable_rls("workshop_versions")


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
