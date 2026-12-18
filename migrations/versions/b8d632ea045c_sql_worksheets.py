"""Store SQL worksheets with immutable history and per-user drafts.

Revision ID: b8d632ea045c
Revises: a7c521fd934b
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import context, op

revision: str = "b8d632ea045c"
down_revision: str | Sequence[str] | None = "a7c521fd934b"
migration_phase: str = "expand"
release_compatibility: str = "old_and_new_app"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "sql_worksheets",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("tenant_id", sa.String(), nullable=False),
        sa.Column("owner_user_id", sa.String(), nullable=False),
        sa.Column("display_name", sa.String(), nullable=False),
        sa.Column("resource_rid", sa.String(), nullable=True),
        sa.Column("head", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.Column("updated_at", sa.String(), nullable=False),
        sa.UniqueConstraint("tenant_id", "resource_rid", name="uq_sql_worksheets_resource"),
    )
    op.create_index("ix_sql_worksheets_owner", "sql_worksheets", ["tenant_id", "owner_user_id", "updated_at"])
    op.create_table(
        "sql_worksheet_versions",
        sa.Column("tenant_id", sa.String(), primary_key=True),
        sa.Column("worksheet_id", sa.String(), primary_key=True),
        sa.Column("version", sa.Integer(), primary_key=True),
        sa.Column("document", sa.JSON(), nullable=False),
        sa.Column("author_user_id", sa.String(), nullable=False),
        sa.Column("restored_from", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.String(), nullable=False),
    )
    op.create_table(
        "sql_worksheet_drafts",
        sa.Column("tenant_id", sa.String(), primary_key=True),
        sa.Column("worksheet_id", sa.String(), primary_key=True),
        sa.Column("actor_user_id", sa.String(), primary_key=True),
        sa.Column("revision", sa.String(), nullable=False),
        sa.Column("base_version", sa.Integer(), nullable=False),
        sa.Column("document", sa.JSON(), nullable=False),
        sa.Column("updated_at", sa.String(), nullable=False),
    )
    if context.get_context().dialect.name == "postgresql":
        _enable_rls("sql_worksheets")
        _enable_rls("sql_worksheet_versions")
        _enable_rls("sql_worksheet_drafts")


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
