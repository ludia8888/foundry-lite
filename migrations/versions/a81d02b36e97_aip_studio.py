"""Preserve AIP Studio version history and private sessions across requests."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import context, op

revision: str = "a81d02b36e97"
down_revision: str | Sequence[str] | None = "7ab1936f4e21"
migration_phase: str = "expand"
release_compatibility: str = "old_and_new_app"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "aip_studio_versions",
        sa.Column("tenant_id", sa.String(), primary_key=True),
        sa.Column("resource_id", sa.String(), primary_key=True),
        sa.Column("revision", sa.Integer(), primary_key=True),
        sa.Column("kind", sa.String(), nullable=False),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("description", sa.String(), nullable=False),
        sa.Column("author_id", sa.String(), nullable=False),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.Column("note", sa.String(), nullable=False),
        sa.Column("definition", sa.JSON(), nullable=False),
        sa.Column("model_pin", sa.JSON(), nullable=False),
        sa.Column("content_hash", sa.String(), nullable=False),
    )
    op.create_table(
        "aip_studio_releases",
        sa.Column("tenant_id", sa.String(), primary_key=True),
        sa.Column("resource_id", sa.String(), primary_key=True),
        sa.Column("version", sa.Integer(), primary_key=True),
        sa.Column("source_resource_id", sa.String(), nullable=False),
        sa.Column("source_ref", sa.String(), nullable=False),
        sa.Column("source_revision", sa.Integer(), nullable=False),
        sa.Column("author_id", sa.String(), nullable=False),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.Column("note", sa.String(), nullable=False),
    )
    op.create_table(
        "aip_studio_sessions",
        sa.Column("tenant_id", sa.String(), primary_key=True),
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("actor_user_id", sa.String(), nullable=False),
        sa.Column("resource_id", sa.String(), nullable=False),
        sa.Column("resource_ref", sa.String(), nullable=False),
        sa.Column("source_resource_id", sa.String(), nullable=False),
        sa.Column("source_revision", sa.Integer(), nullable=False),
        sa.Column("release_version", sa.Integer(), nullable=True),
        sa.Column("origin", sa.String(), nullable=False),
        sa.Column("status", sa.String(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("active_run_id", sa.String(), nullable=True),
        sa.Column("access_hash", sa.String(), nullable=False),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.Column("updated_at", sa.String(), nullable=False),
    )
    op.create_table(
        "aip_studio_events",
        sa.Column("tenant_id", sa.String(), primary_key=True),
        sa.Column("session_id", sa.String(), primary_key=True),
        sa.Column("sequence", sa.Integer(), primary_key=True),
        sa.Column("event_type", sa.String(), nullable=False),
        sa.Column("run_id", sa.String(), nullable=True),
        sa.Column("created_at", sa.String(), nullable=False),
        sa.Column("summary", sa.JSON(), nullable=False),
        sa.Column("artifact", sa.JSON(), nullable=False),
    )
    op.create_index(
        "ix_aip_studio_sessions_by_actor",
        "aip_studio_sessions",
        ["tenant_id", "actor_user_id", "resource_id", "updated_at"],
    )
    op.create_index(
        "ix_aip_studio_releases_by_draft", "aip_studio_releases", ["tenant_id", "source_resource_id", "created_at"]
    )
    if context.get_context().dialect.name == "postgresql":
        _enable_rls("aip_studio_versions")
        _enable_rls("aip_studio_releases")
        _enable_rls("aip_studio_sessions")
        _enable_rls("aip_studio_events")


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
