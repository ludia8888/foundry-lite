"""Typed persistence boundary for SQL branch, review and check history."""

from __future__ import annotations

from typing import Protocol, TypedDict

from foundry_lite.application.ports.transaction_context import TransactionContext
from foundry_lite.application.ports.transform_repository import TransformRow


class CodeFileSnapshot(TypedDict):
    row: TransformRow
    revision: str


class CodeBranchRow(TypedDict):
    id: str
    tenant_id: str
    name: str
    owner_user_id: str
    base_commit_id: str
    head_commit_id: str
    status: str
    created_at: str
    updated_at: str


class CodeCommitRow(TypedDict):
    id: str
    tenant_id: str
    branch_id: str
    parent_id: str | None
    author_user_id: str
    message: str
    files: dict[str, CodeFileSnapshot]
    created_at: str


class CodePullRow(TypedDict):
    id: str
    tenant_id: str
    branch_id: str
    head_commit_id: str
    title: str
    description: str
    author_user_id: str
    reviewer_user_id: str | None
    status: str
    created_at: str
    updated_at: str


class CodeEventRow(TypedDict):
    id: str
    tenant_id: str
    pull_id: str
    commit_id: str
    actor_user_id: str
    kind: str
    message: str
    api_name: str | None
    line_number: int | None
    created_at: str


class CodeCheckRow(TypedDict):
    id: str
    tenant_id: str
    branch_id: str
    commit_id: str
    actor_user_id: str
    status: str
    evidence: list[dict[str, object]]
    created_at: str


class CodeTagRow(TypedDict):
    id: str
    tenant_id: str
    name: str
    branch_id: str
    commit_id: str
    author_user_id: str
    message: str
    created_at: str


class BuildInput(TypedDict):
    """One projected input version on main, pinned for both computations."""

    versionId: str
    columns: list[str]
    rowCount: int


class BuildOutput(TypedDict):
    """A branch-specific immutable artifact. Storage pointers stay server-side."""

    apiName: str
    datasetRef: str
    side: str
    revision: str
    versionId: str
    datasetId: str
    manifestUri: str
    contentHash: str
    rowCount: int
    byteSize: int
    columns: dict[str, str]
    inputs: dict[str, str]
    checks: list[dict[str, str]]
    durationMs: int


class CodeBuildRow(TypedDict):
    """One atomic comparison with an ordered list of materialized outputs or a failure."""

    id: str
    tenant_id: str
    branch_id: str
    commit_id: str
    base_commit_id: str
    actor_user_id: str
    status: str
    request_id: str
    started_at: str
    finished_at: str
    inputs: dict[str, BuildInput]
    outputs: list[BuildOutput]
    selected: list[str]
    failure: dict[str, str] | None


class CodeRepository(Protocol):
    """Actions accept a caller-owned transaction. Every lookup includes the tenant."""

    def lock_repository(self, *, transaction: TransactionContext, tenant_id: str) -> None: ...

    def insert_branch(self, *, transaction: TransactionContext, record: CodeBranchRow) -> None: ...

    def branch_by_id(
        self, *, transaction: TransactionContext, tenant_id: str, branch_id: str
    ) -> CodeBranchRow | None: ...

    def branch_by_name(self, *, transaction: TransactionContext, tenant_id: str, name: str) -> CodeBranchRow | None: ...

    def list_branches(self, *, transaction: TransactionContext, tenant_id: str, limit: int) -> list[CodeBranchRow]: ...

    def insert_commit(self, *, transaction: TransactionContext, record: CodeCommitRow) -> None: ...

    def commit_by_id(
        self, *, transaction: TransactionContext, tenant_id: str, commit_id: str
    ) -> CodeCommitRow | None: ...

    def list_commits(
        self, *, transaction: TransactionContext, tenant_id: str, branch_id: str, limit: int
    ) -> list[CodeCommitRow]: ...

    def insert_pull(self, *, transaction: TransactionContext, record: CodePullRow) -> None: ...

    def pull_by_id(self, *, transaction: TransactionContext, tenant_id: str, pull_id: str) -> CodePullRow | None: ...

    def list_pull_requests(
        self, *, transaction: TransactionContext, tenant_id: str, limit: int
    ) -> list[CodePullRow]: ...

    def insert_event(self, *, transaction: TransactionContext, record: CodeEventRow) -> None: ...

    def list_review_events(
        self, *, transaction: TransactionContext, tenant_id: str, pull_id: str, limit: int
    ) -> list[CodeEventRow]: ...

    def insert_check(self, *, transaction: TransactionContext, record: CodeCheckRow) -> None: ...

    def latest_checks(
        self, *, transaction: TransactionContext, tenant_id: str, branch_ids: list[str]
    ) -> list[CodeCheckRow]:
        """Return at most one latest check for each requested branch of the tenant."""
        ...

    def list_branch_checks(
        self, *, transaction: TransactionContext, tenant_id: str, branch_id: str, limit: int
    ) -> list[CodeCheckRow]: ...

    def insert_build(self, *, transaction: TransactionContext, record: CodeBuildRow) -> None: ...

    def build_by_id(self, *, transaction: TransactionContext, tenant_id: str, build_id: str) -> CodeBuildRow | None: ...

    def list_builds(
        self, *, transaction: TransactionContext, tenant_id: str, branch_id: str, limit: int
    ) -> list[CodeBuildRow]: ...

    def insert_tag(self, *, transaction: TransactionContext, record: CodeTagRow) -> None: ...

    def tag_by_name(self, *, transaction: TransactionContext, tenant_id: str, name: str) -> CodeTagRow | None: ...

    def list_tags(self, *, transaction: TransactionContext, tenant_id: str, limit: int) -> list[CodeTagRow]: ...

    def latest_pull(self, *, transaction: TransactionContext, tenant_id: str, branch_id: str) -> CodePullRow | None: ...

    def replace_branch(
        self, *, transaction: TransactionContext, before: CodeBranchRow, after: CodeBranchRow
    ) -> bool: ...

    def replace_pull(self, *, transaction: TransactionContext, before: CodePullRow, after: CodePullRow) -> bool: ...
