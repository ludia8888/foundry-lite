"""SQLAlchemy storage for SQL code changes and pull requests."""

from __future__ import annotations

from typing import Any, cast

from sqlalchemy import func, select, update
from sqlalchemy.engine import Engine

from foundry_lite.application.ports.code_repository import (
    CodeBranchRow,
    CodeBuildRow,
    CodeCheckRow,
    CodeCommitRow,
    CodeEventRow,
    CodePullRow,
    CodeTagRow,
)
from foundry_lite.application.state_transitions import StatusTransition
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.repositories.status_cas import cas_status_update


class SqlAlchemyCodeRepository:
    def __init__(self, engine: Engine) -> None:
        self.engine = engine

    def lock_repository(self, *, transaction: Any, tenant_id: str) -> None:
        if self.engine.dialect.name == "postgresql":
            key = func.hashtextextended(f"code-repository/{tenant_id}", 0)
            transaction.execute(select(func.pg_advisory_xact_lock(key)))
        else:
            # A no-op UPDATE acquires SQLite's writer lock even before the first branch exists.
            transaction.execute(
                update(db.code_branches)
                .where(db.code_branches.c.tenant_id == tenant_id, db.code_branches.c.id == "")
                .values(name="")
            )

    def insert_branch(self, *, transaction: Any, record: CodeBranchRow) -> None:
        transaction.execute(
            db.code_branches.insert().values(
                id=record["id"],
                tenant_id=record["tenant_id"],
                name=record["name"],
                owner_user_id=record["owner_user_id"],
                base_commit_id=record["base_commit_id"],
                head_commit_id=record["head_commit_id"],
                status=record["status"],
                created_at=record["created_at"],
                updated_at=record["updated_at"],
            )
        )

    def branch_by_id(self, *, transaction: Any, tenant_id: str, branch_id: str) -> CodeBranchRow | None:
        table = db.code_branches
        row = (
            transaction.execute(select(table).where(table.c.tenant_id == tenant_id, table.c.id == branch_id))
            .mappings()
            .first()
        )
        return cast(CodeBranchRow, dict(row)) if row else None

    def branch_by_name(self, *, transaction: Any, tenant_id: str, name: str) -> CodeBranchRow | None:
        table = db.code_branches
        row = (
            transaction.execute(select(table).where(table.c.tenant_id == tenant_id, table.c.name == name))
            .mappings()
            .first()
        )
        return cast(CodeBranchRow, dict(row)) if row else None

    def list_branches(self, *, transaction: Any, tenant_id: str, limit: int) -> list[CodeBranchRow]:
        table = db.code_branches
        rows = transaction.execute(
            select(table)
            .where(table.c.tenant_id == tenant_id)
            .order_by(table.c.updated_at.desc(), table.c.id.desc())
            .limit(limit)
        ).mappings()
        return [cast(CodeBranchRow, dict(row)) for row in rows]

    def insert_commit(self, *, transaction: Any, record: CodeCommitRow) -> None:
        transaction.execute(
            db.code_commits.insert().values(
                id=record["id"],
                tenant_id=record["tenant_id"],
                branch_id=record["branch_id"],
                parent_id=record["parent_id"],
                author_user_id=record["author_user_id"],
                message=record["message"],
                files=record["files"],
                created_at=record["created_at"],
            )
        )

    def commit_by_id(self, *, transaction: Any, tenant_id: str, commit_id: str) -> CodeCommitRow | None:
        table = db.code_commits
        row = (
            transaction.execute(select(table).where(table.c.tenant_id == tenant_id, table.c.id == commit_id))
            .mappings()
            .first()
        )
        return cast(CodeCommitRow, dict(row)) if row else None

    def list_commits(self, *, transaction: Any, tenant_id: str, branch_id: str, limit: int) -> list[CodeCommitRow]:
        table = db.code_commits
        rows = transaction.execute(
            select(table)
            .where(table.c.tenant_id == tenant_id, table.c.branch_id == branch_id)
            .order_by(table.c.created_at.desc(), table.c.id.desc())
            .limit(limit)
        ).mappings()
        return [cast(CodeCommitRow, dict(row)) for row in rows]

    def insert_pull(self, *, transaction: Any, record: CodePullRow) -> None:
        transaction.execute(
            db.code_pull_requests.insert().values(
                id=record["id"],
                tenant_id=record["tenant_id"],
                branch_id=record["branch_id"],
                head_commit_id=record["head_commit_id"],
                title=record["title"],
                description=record["description"],
                author_user_id=record["author_user_id"],
                reviewer_user_id=record["reviewer_user_id"],
                status=record["status"],
                created_at=record["created_at"],
                updated_at=record["updated_at"],
            )
        )

    def pull_by_id(self, *, transaction: Any, tenant_id: str, pull_id: str) -> CodePullRow | None:
        table = db.code_pull_requests
        row = (
            transaction.execute(select(table).where(table.c.tenant_id == tenant_id, table.c.id == pull_id))
            .mappings()
            .first()
        )
        return cast(CodePullRow, dict(row)) if row else None

    def list_pull_requests(self, *, transaction: Any, tenant_id: str, limit: int) -> list[CodePullRow]:
        table = db.code_pull_requests
        rows = transaction.execute(
            select(table)
            .where(table.c.tenant_id == tenant_id)
            .order_by(table.c.updated_at.desc(), table.c.id.desc())
            .limit(limit)
        ).mappings()
        return [cast(CodePullRow, dict(row)) for row in rows]

    def insert_event(self, *, transaction: Any, record: CodeEventRow) -> None:
        transaction.execute(
            db.code_review_events.insert().values(
                id=record["id"],
                tenant_id=record["tenant_id"],
                pull_id=record["pull_id"],
                commit_id=record["commit_id"],
                actor_user_id=record["actor_user_id"],
                kind=record["kind"],
                message=record["message"],
                api_name=record["api_name"],
                line_number=record["line_number"],
                created_at=record["created_at"],
            )
        )

    def list_review_events(self, *, transaction: Any, tenant_id: str, pull_id: str, limit: int) -> list[CodeEventRow]:
        table = db.code_review_events
        rows = transaction.execute(
            select(table)
            .where(table.c.tenant_id == tenant_id, table.c.pull_id == pull_id)
            .order_by(table.c.created_at.desc(), table.c.id.desc())
            .limit(limit)
        ).mappings()
        return [cast(CodeEventRow, dict(row)) for row in rows]

    def insert_check(self, *, transaction: Any, record: CodeCheckRow) -> None:
        transaction.execute(
            db.code_branch_checks.insert().values(
                id=record["id"],
                tenant_id=record["tenant_id"],
                branch_id=record["branch_id"],
                commit_id=record["commit_id"],
                actor_user_id=record["actor_user_id"],
                status=record["status"],
                evidence=record["evidence"],
                created_at=record["created_at"],
            )
        )

    def latest_checks(self, *, transaction: Any, tenant_id: str, branch_ids: list[str]) -> list[CodeCheckRow]:
        if not branch_ids:
            return []
        table = db.code_branch_checks
        latest = (
            select(
                table.c.id,
                func.row_number()
                .over(partition_by=table.c.branch_id, order_by=(table.c.created_at.desc(), table.c.id.desc()))
                .label("position"),
            )
            .where(table.c.tenant_id == tenant_id, table.c.branch_id.in_(branch_ids))
            .subquery()
        )
        statement = (
            select(table)
            .join(latest, table.c.id == latest.c.id)
            .where(table.c.tenant_id == tenant_id, latest.c.position == 1)
        )
        return [cast(CodeCheckRow, dict(row)) for row in transaction.execute(statement).mappings()]

    def list_branch_checks(self, *, transaction: Any, tenant_id: str, branch_id: str, limit: int) -> list[CodeCheckRow]:
        table = db.code_branch_checks
        rows = transaction.execute(
            select(table)
            .where(table.c.tenant_id == tenant_id, table.c.branch_id == branch_id)
            .order_by(table.c.created_at.desc(), table.c.id.desc())
            .limit(limit)
        ).mappings()
        return [cast(CodeCheckRow, dict(row)) for row in rows]

    def insert_build(self, *, transaction: Any, record: CodeBuildRow) -> None:
        """Use one write so a partial comparison cannot become visible."""
        transaction.execute(
            db.code_branch_builds.insert().values(
                id=record["id"],
                tenant_id=record["tenant_id"],
                branch_id=record["branch_id"],
                commit_id=record["commit_id"],
                base_commit_id=record["base_commit_id"],
                actor_user_id=record["actor_user_id"],
                status=record["status"],
                request_id=record["request_id"],
                started_at=record["started_at"],
                finished_at=record["finished_at"],
                inputs=record["inputs"],
                outputs=record["outputs"],
                selected=record["selected"],
                failure=record["failure"],
            )
        )

    def build_by_id(self, *, transaction: Any, tenant_id: str, build_id: str) -> CodeBuildRow | None:
        table = db.code_branch_builds
        row = (
            transaction.execute(select(table).where(table.c.tenant_id == tenant_id, table.c.id == build_id))
            .mappings()
            .first()
        )
        return cast(CodeBuildRow, dict(row)) if row else None

    def list_builds(self, *, transaction: Any, tenant_id: str, branch_id: str, limit: int) -> list[CodeBuildRow]:
        table = db.code_branch_builds
        rows = transaction.execute(
            select(table)
            .where(table.c.tenant_id == tenant_id, table.c.branch_id == branch_id)
            .order_by(table.c.finished_at.desc(), table.c.id.desc())
            .limit(limit)
        ).mappings()
        return [cast(CodeBuildRow, dict(row)) for row in rows]

    def insert_tag(self, *, transaction: Any, record: CodeTagRow) -> None:
        transaction.execute(
            db.code_tags.insert().values(
                id=record["id"],
                tenant_id=record["tenant_id"],
                name=record["name"],
                branch_id=record["branch_id"],
                commit_id=record["commit_id"],
                author_user_id=record["author_user_id"],
                message=record["message"],
                created_at=record["created_at"],
            )
        )

    def tag_by_name(self, *, transaction: Any, tenant_id: str, name: str) -> CodeTagRow | None:
        table = db.code_tags
        row = (
            transaction.execute(select(table).where(table.c.tenant_id == tenant_id, table.c.name == name))
            .mappings()
            .first()
        )
        return cast(CodeTagRow, dict(row)) if row else None

    def list_tags(self, *, transaction: Any, tenant_id: str, limit: int) -> list[CodeTagRow]:
        table = db.code_tags
        rows = transaction.execute(
            select(table)
            .where(table.c.tenant_id == tenant_id)
            .order_by(table.c.created_at.desc(), table.c.id.desc())
            .limit(limit)
        ).mappings()
        return [cast(CodeTagRow, dict(row)) for row in rows]

    def latest_pull(self, *, transaction: Any, tenant_id: str, branch_id: str) -> CodePullRow | None:
        table = db.code_pull_requests
        row = (
            transaction.execute(
                select(table)
                .where(table.c.tenant_id == tenant_id, table.c.branch_id == branch_id)
                .order_by(table.c.created_at.desc(), table.c.id.desc())
                .limit(1)
            )
            .mappings()
            .first()
        )
        return cast(CodePullRow, dict(row)) if row else None

    def replace_branch(self, *, transaction: Any, before: CodeBranchRow, after: CodeBranchRow) -> bool:
        table = db.code_branches
        return cas_status_update(
            transaction,
            table,
            tenant_id=before["tenant_id"],
            row_id=before["id"],
            transition=StatusTransition((before["status"],), after["status"]),
            values={
                "head_commit_id": after["head_commit_id"],
                "updated_at": after["updated_at"],
                "base_commit_id": after["base_commit_id"],
            },
            conditions=(table.c.head_commit_id == before["head_commit_id"], table.c.updated_at == before["updated_at"]),
        )

    def replace_pull(self, *, transaction: Any, before: CodePullRow, after: CodePullRow) -> bool:
        table = db.code_pull_requests
        return cas_status_update(
            transaction,
            table,
            tenant_id=before["tenant_id"],
            row_id=before["id"],
            transition=StatusTransition((before["status"],), after["status"]),
            values={
                "head_commit_id": after["head_commit_id"],
                "updated_at": after["updated_at"],
                "reviewer_user_id": after["reviewer_user_id"],
            },
            conditions=(table.c.head_commit_id == before["head_commit_id"], table.c.updated_at == before["updated_at"]),
        )
