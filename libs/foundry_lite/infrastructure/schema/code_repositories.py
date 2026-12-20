"""Tenant SQL repository state. Source code stays in the versioned transform source store."""

from __future__ import annotations

from sqlalchemy import JSON, Column, Index, Integer, String, Table, Text, UniqueConstraint

from foundry_lite.infrastructure.schema.base import metadata

code_branches = Table(
    "code_branches",
    metadata,
    Column("id", String, primary_key=True),
    Column("tenant_id", String, nullable=False),
    Column("name", String, nullable=False),
    Column("owner_user_id", String, nullable=False),
    Column("base_commit_id", String, nullable=False),
    Column("head_commit_id", String, nullable=False),
    Column("status", String, nullable=False),
    Column("created_at", String, nullable=False),
    Column("updated_at", String, nullable=False),
    UniqueConstraint("tenant_id", "name", name="uq_code_branches_name"),
    Index("ix_code_branches_tenant", "tenant_id", "updated_at"),
)

code_commits = Table(
    "code_commits",
    metadata,
    Column("id", String, primary_key=True),
    Column("tenant_id", String, nullable=False),
    Column("branch_id", String, nullable=False),
    Column("parent_id", String, nullable=True),
    Column("author_user_id", String, nullable=False),
    Column("message", Text, nullable=False),
    Column("files", JSON, nullable=False),
    Column("created_at", String, nullable=False),
    Index("ix_code_commits_tenant", "tenant_id", "branch_id", "created_at"),
)

code_pull_requests = Table(
    "code_pull_requests",
    metadata,
    Column("id", String, primary_key=True),
    Column("tenant_id", String, nullable=False),
    Column("branch_id", String, nullable=False),
    Column("head_commit_id", String, nullable=False),
    Column("title", String, nullable=False),
    Column("description", Text, nullable=False),
    Column("author_user_id", String, nullable=False),
    Column("reviewer_user_id", String, nullable=True),
    Column("status", String, nullable=False),
    Column("created_at", String, nullable=False),
    Column("updated_at", String, nullable=False),
    Index("ix_code_pull_requests_tenant", "tenant_id", "branch_id", "updated_at"),
)

code_review_events = Table(
    "code_review_events",
    metadata,
    Column("id", String, primary_key=True),
    Column("tenant_id", String, nullable=False),
    Column("pull_id", String, nullable=False),
    Column("commit_id", String, nullable=False),
    Column("actor_user_id", String, nullable=False),
    Column("kind", String, nullable=False),
    Column("message", Text, nullable=False),
    Column("api_name", String, nullable=True),
    Column("line_number", Integer, nullable=True),
    Column("created_at", String, nullable=False),
    Index("ix_code_review_events_tenant", "tenant_id", "pull_id", "created_at"),
)

code_branch_checks = Table(
    "code_branch_checks",
    metadata,
    Column("id", String, primary_key=True),
    Column("tenant_id", String, nullable=False),
    Column("branch_id", String, nullable=False),
    Column("commit_id", String, nullable=False),
    Column("actor_user_id", String, nullable=False),
    Column("status", String, nullable=False),
    Column("evidence", JSON, nullable=False),
    Column("created_at", String, nullable=False),
    Index("ix_code_branch_checks_tenant", "tenant_id", "branch_id", "commit_id", "created_at"),
)

code_branch_builds = Table(
    "code_branch_builds",
    metadata,
    Column("id", String, primary_key=True),
    Column("tenant_id", String, nullable=False),
    Column("branch_id", String, nullable=False),
    Column("commit_id", String, nullable=False),
    Column("base_commit_id", String, nullable=False),
    Column("actor_user_id", String, nullable=False),
    Column("status", String, nullable=False),
    Column("request_id", String, nullable=False),
    Column("started_at", String, nullable=False),
    Column("finished_at", String, nullable=False),
    Column("inputs", JSON, nullable=False),
    Column("outputs", JSON, nullable=False),
    Column("selected", JSON, nullable=False),
    Column("failure", JSON, nullable=True),
    Index("ix_code_branch_builds_tenant", "tenant_id", "branch_id", "finished_at"),
)

code_tags = Table(
    "code_tags",
    metadata,
    Column("id", String, primary_key=True),
    Column("tenant_id", String, nullable=False),
    Column("name", String, nullable=False),
    Column("branch_id", String, nullable=False),
    Column("commit_id", String, nullable=False),
    Column("author_user_id", String, nullable=False),
    Column("message", Text, nullable=False),
    Column("created_at", String, nullable=False),
    UniqueConstraint("tenant_id", "name", name="uq_code_tags_name"),
    Index("ix_code_tags_tenant", "tenant_id", "created_at"),
)
