"""Code Repositories surface, kept separate from transform execution and scheduler operations."""

from __future__ import annotations

from foundry_lite.application.ports.compute_adapter import DatasetExplorationQuery, DatasetExplorationResult
from foundry_lite.application.services.code_build_comparison import Comparison
from foundry_lite.application.services.code_build_plans import BuildChoice
from foundry_lite.application.services.code_build_service import CodeBuildService
from foundry_lite.application.services.code_command_service import CodeCommandService
from foundry_lite.application.services.code_commands import (
    BranchStart,
    CodeReview,
    CommandReceipt,
    FileChange,
    Head,
    Proposal,
    Tag,
)
from foundry_lite.application.services.code_reader import CodeReader, Payload
from foundry_lite.application.services.transform_workspace_service import SqlFile
from foundry_lite.domain.context import RequestContext
from foundry_lite.observability.tracing import trace_public_methods


@trace_public_methods
class CodeRepositories:
    def __init__(self, reader: CodeReader, commands: CodeCommandService, builds: CodeBuildService) -> None:
        self._builds = builds
        self._reader = reader
        self._commands = commands

    def impact(self, branch_id: str, *, ctx: RequestContext, commit_id: str | None = None) -> Payload:
        """List affected outputs and the latest builds in this branch."""
        return self._builds.get_code_impact(branch_id, ctx=ctx, commit_id=commit_id)

    def build(self, choice: BuildChoice, *, ctx: RequestContext, idempotency_key: str) -> CommandReceipt:
        """Execute an isolated, immutable baseline and branch comparison."""
        return self._commands.build_code(choice, ctx=ctx, idempotency_key=idempotency_key)

    def get_build(self, branch_id: str, build_id: str, *, ctx: RequestContext) -> Payload:
        return self._builds.get_code_build(branch_id, build_id, ctx=ctx)

    def compare_rows(self, branch_id: str, build_id: str, comparison: Comparison, *, ctx: RequestContext) -> Payload:
        return self._builds.compare_code_rows(branch_id, build_id, comparison, ctx=ctx)

    def query_output(
        self, branch_id: str, build_id: str, version_id: str, query: DatasetExplorationQuery, *, ctx: RequestContext
    ) -> DatasetExplorationResult:
        return self._builds.query_code_output(branch_id, build_id, version_id, query, ctx=ctx)

    def list_repository(self, *, ctx: RequestContext) -> Payload:
        return self._reader.list_code_repository(ctx=ctx)

    def get_branch(
        self, branch_id: str, *, ctx: RequestContext, commit_id: str | None = None, include_sync: bool = False
    ) -> Payload:
        return self._reader.get_code_branch(branch_id, ctx=ctx, commit_id=commit_id, include_sync=include_sync)

    def get_file(self, branch_id: str, api_name: str, *, ctx: RequestContext, commit_id: str | None = None) -> SqlFile:
        return self._reader.get_code_file(branch_id, api_name, ctx=ctx, commit_id=commit_id)

    def get_pull_request(self, pull_id: str, *, ctx: RequestContext) -> Payload:
        return self._reader.get_code_review(pull_id, ctx=ctx)

    def create_branch(self, start: BranchStart, *, ctx: RequestContext, idempotency_key: str) -> CommandReceipt:
        return self._commands.create_code_branch(start, ctx=ctx, idempotency_key=idempotency_key)

    def commit(self, head: Head, change: FileChange, *, ctx: RequestContext, idempotency_key: str) -> CommandReceipt:
        return self._commands.commit_code(head, change, ctx=ctx, idempotency_key=idempotency_key)

    def check(self, head: Head, *, ctx: RequestContext, idempotency_key: str) -> CommandReceipt:
        return self._commands.check_code(head, ctx=ctx, idempotency_key=idempotency_key)

    def archive(self, head: Head, *, ctx: RequestContext, idempotency_key: str) -> CommandReceipt:
        return self._commands.archive_code_branch(head, ctx=ctx, idempotency_key=idempotency_key)

    def tag(self, head: Head, tag: Tag, *, ctx: RequestContext, idempotency_key: str) -> CommandReceipt:
        return self._commands.tag_code(head, tag, ctx=ctx, idempotency_key=idempotency_key)

    def propose(self, head: Head, proposal: Proposal, *, ctx: RequestContext, idempotency_key: str) -> CommandReceipt:
        return self._commands.propose_code(head, proposal, ctx=ctx, idempotency_key=idempotency_key)

    def review(self, review: CodeReview, *, ctx: RequestContext, idempotency_key: str) -> CommandReceipt:
        return self._commands.review_code(review, ctx=ctx, idempotency_key=idempotency_key)
