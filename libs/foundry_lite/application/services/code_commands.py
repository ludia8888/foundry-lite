"""Validated user intent for SQL repository operations. No request may supply paths or authors."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Literal, TypedDict

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.code_repository import CodeBranchRow, CodeCommitRow, CodePullRow, CodeRepository
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, NotFound, PermissionDenied, ValidationFailed

OPEN_PULL_STATES = frozenset({"open", "changes_requested", "approved"})


@dataclass(frozen=True)
class SyncChoice:
    """Bind file resolutions to one observed main tree."""

    expected_main: str
    resolutions: dict[str, str]


@dataclass(frozen=True)
class BranchStart:
    """Start on main, or copy the head and the original merge base of a named branch."""

    name: str
    from_branch_id: str | None = None
    from_commit_id: str | None = None
    sync: SyncChoice | None = None


@dataclass(frozen=True)
class Head:
    """Bind a write to the exact snapshot opened by the caller."""

    branch_id: str
    expected_commit: str


@dataclass(frozen=True)
class FileChange:
    """SQL source and its full transform contract as one versioned unit."""

    api_name: str
    sql: str
    inputs: dict[str, str]
    output_dataset_ref: str
    mode: str
    checks: list[dict[str, object]]
    message: str


@dataclass(frozen=True)
class Proposal:
    """Request review of a frozen commit and explain the intended outcome."""

    title: str
    description: str


@dataclass(frozen=True)
class CodeReview:
    """Associate the decision with one pull request head, optionally at a new-file line."""

    pull_id: str
    expected_commit: str
    kind: Literal["comment", "approve", "approve_file", "reject_file", "request_changes", "close", "merge"]
    message: str = ""
    api_name: str | None = None
    line_number: int | None = None


@dataclass(frozen=True)
class Tag:
    """User-facing name for an immutable commit."""

    name: str
    message: str
    commit_id: str | None = None


class CommandReceipt(TypedDict):
    """Stable response saved with the mutation for reuse after a lost response."""

    branchId: str
    commitId: str
    resourceId: str
    action: str
    status: str
    createdAt: str


@dataclass(frozen=True)
class CodeSession:
    """Keep tenant, actor and database transaction identical across repository calls."""

    repo: CodeRepository
    conn: TransactionContext
    ctx: RequestContext

    def branch(self, branch_id: str) -> CodeBranchRow:
        row = self.repo.branch_by_id(transaction=self.conn, tenant_id=self.ctx.tenant_id, branch_id=branch_id)
        if row is None:
            raise NotFound("code branch not found")
        return row

    def read_commit(self, branch_id: str, commit_id: str) -> CodeCommitRow:
        row = self.repo.commit_by_id(transaction=self.conn, tenant_id=self.ctx.tenant_id, commit_id=commit_id)
        if not row or row["branch_id"] != branch_id:
            raise NotFound("code commit not found on this branch")
        return row

    def pull(self, pull_id: str) -> CodePullRow:
        row = self.repo.pull_by_id(transaction=self.conn, tenant_id=self.ctx.tenant_id, pull_id=pull_id)
        if not row:
            raise NotFound("pull request not found")
        return row

    def active_pull(self, branch_id: str) -> CodePullRow | None:
        row = self.repo.latest_pull(transaction=self.conn, tenant_id=self.ctx.tenant_id, branch_id=branch_id)
        return row if row and row["status"] in OPEN_PULL_STATES else None

    def require_head(self, head: Head, *, is_owner_required: bool = True) -> CodeBranchRow:
        """Stop edits to an archived, moved or unowned branch."""
        branch = self.branch(head.branch_id)
        if is_owner_required and branch["owner_user_id"] != self.ctx.actor_user_id:
            raise PermissionDenied("only the branch author can change this branch")
        if branch["status"] != "open" or branch["head_commit_id"] != head.expected_commit:
            raise ConflictDetected("branch has changed, reload before continuing")
        return branch

    def replace_branch(self, before: CodeBranchRow, after: CodeBranchRow) -> None:
        if not self.repo.replace_branch(transaction=self.conn, before=before, after=after):
            raise ConflictDetected("the branch has changed")

    def replace_pull(self, before: CodePullRow, after: CodePullRow) -> None:
        if not self.repo.replace_pull(transaction=self.conn, before=before, after=after):
            raise ConflictDetected("the pull request has changed")


def require_name(value: str) -> str:
    """Validate a short display name without path traversal or reserved references."""
    if not re.fullmatch(r"[\w][\w./-]{0,95}", value) or any(v in value for v in ("..", "//", "/.")):
        raise ValidationFailed("invalid code branch or tag name")
    if value.endswith((".", "/")) or value.casefold() in {"main", "head"}:
        raise ValidationFailed("reserved code branch or tag name")
    return value


def message(value: str, limit: int = 2000, *, allow_empty: bool = False) -> str:
    if (not allow_empty and not value.strip()) or len(value) > limit or "\x00" in value:
        raise ValidationFailed("invalid review or commit message")
    return value.strip()


def changed_names(base: CodeCommitRow, head: CodeCommitRow) -> list[str]:
    """Compare file revisions including inputs, output mode and quality checks."""
    return sorted(
        name
        for name, file in head["files"].items()
        if name not in base["files"] or base["files"][name]["revision"] != file["revision"]
    )


def result(branch: CodeBranchRow, action: str, resource_id: str, status: str, now: str) -> CommandReceipt:
    return CommandReceipt(
        branchId=branch["id"],
        commitId=branch["head_commit_id"],
        resourceId=resource_id,
        action=action,
        status=status,
        createdAt=now,
    )
