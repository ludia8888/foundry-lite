"""Add private workspace shortcuts.

Revision ID: 7ab1936f4e21
Revises: ea18bf729c63
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import context, op

revision: str = "7ab1936f4e21"
down_revision: str | Sequence[str] | None = "ea18bf729c63"
migration_phase: str = "expand"
release_compatibility: str = "old_and_new_app"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "workspace_navigation",
        sa.Column("tenant_id", sa.String(), primary_key=True),
        sa.Column("actor_user_id", sa.String(), primary_key=True),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("app_ids", sa.JSON(), nullable=True),
        sa.Column("object_refs", sa.JSON(), nullable=False),
        sa.Column("updated_at", sa.String(), nullable=False),
    )
    if context.get_context().dialect.name == "postgresql":
        _enable_rls("workspace_navigation")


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
