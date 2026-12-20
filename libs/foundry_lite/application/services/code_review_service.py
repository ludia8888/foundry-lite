"""Bind human reviews, line annotations and publication to exactly one checked SQL tree."""

from __future__ import annotations

from collections.abc import Mapping

from foundry_lite.application.ports.code_repository import CodeBranchRow, CodeCommitRow, CodeEventRow, CodePullRow
from foundry_lite.application.ports.transform_repository import TransformRow
from foundry_lite.application.primitives import _new_id
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.code_commands import (
    OPEN_PULL_STATES,
    CodeReview,
    CodeSession,
    CommandReceipt,
    Head,
    message,
    result,
)
from foundry_lite.application.services.code_source_service import CodeSourceService
from foundry_lite.application.services.dataset.registry import DatasetRegistryService
from foundry_lite.application.services.transform_definition_service import TransformDefinitionService
from foundry_lite.domain.errors import ConflictDetected, PermissionDenied, ValidationFailed


class CodeReviewService(CoreService):
    """Apply human review decisions and publish approved SQL definitions atomically."""

    required_dependencies = ("transform_repository",)
    required_collaborators = ("code_source_service", "dataset_registry_service", "transform_definition_service")
    code_source_service: CodeSourceService
    dataset_registry_service: DatasetRegistryService
    transform_definition_service: TransformDefinitionService

    def _review(self, s: CodeSession, review: CodeReview, now: str) -> CommandReceipt:
        pull = s.pull(review.pull_id)
        if pull["status"] not in OPEN_PULL_STATES or pull["head_commit_id"] != review.expected_commit:
            raise ConflictDetected("review target is no longer active")
        branch = s.require_head(Head(pull["branch_id"], review.expected_commit), is_owner_required=False)
        _require_reviewer(s, pull, review)
        base = s.read_commit(branch["id"], branch["base_commit_id"])
        head = s.read_commit(branch["id"], pull["head_commit_id"])
        names = self.code_source_service._validated_changes(
            s, base, head, allow_empty=review.kind in {"close", "comment"}
        )
        self._validate_line(s, review, head, names)
        if review.kind in {"approve", "merge"}:
            self._require_checks(s, head, names)
            self._verify_main(s, base, names)
        if review.kind == "merge":
            self._publish(s, pull, branch, head, names, now)
        updated = _reviewed_pull(s, pull, review, now)
        s.replace_pull(pull, updated)
        _insert_event(s, review, now)
        return result(branch, review.kind, pull["id"], updated["status"], now)

    def _validate_line(self, s: CodeSession, review: CodeReview, head: CodeCommitRow, names: list[str]) -> None:
        if review.kind in {"approve_file", "reject_file"}:
            if review.api_name not in names or review.line_number is not None:
                raise ValidationFailed("select one changed file for review")
            return
        if review.api_name is None and review.line_number is None:
            return
        if review.kind != "comment" or review.api_name not in names or review.api_name is None:
            raise ValidationFailed("only changed files accept a line comment")
        self._validate_comment_line(s, head, review.api_name, review.line_number)

    def _validate_comment_line(self, s: CodeSession, head: CodeCommitRow, name: str, line: int | None) -> None:
        source = self.code_source_service._accessible_source(s.ctx, head["files"][name], head["files"])
        if line is None or not 1 <= line <= len(source.split("\n")):
            raise ValidationFailed("review line does not exist")

    def _require_checks(self, s: CodeSession, head: CodeCommitRow, names: list[str]) -> None:
        """Only the most recent successful run on this specific commit can authorize publication."""
        rows = s.repo.list_branch_checks(
            transaction=s.conn, tenant_id=s.ctx.tenant_id, branch_id=head["branch_id"], limit=1
        )
        if not rows or rows[0]["commit_id"] != head["id"] or rows[0]["status"] != "passed":
            raise ConflictDetected("run passing checks on the current commit")
        if {item["apiName"] for item in rows[0]["evidence"]} != set(names):
            raise ConflictDetected("missing checks for proposed files")
        for item in rows[0]["evidence"]:
            inputs = item.get("inputs")
            if not isinstance(inputs, list):
                raise ConflictDetected("missing sample inputs")
            self._require_fresh_inputs(s, inputs)

    def _require_fresh_inputs(self, s: CodeSession, inputs: list[object]) -> None:
        for sample in inputs:
            if not isinstance(sample, Mapping):
                raise ConflictDetected("invalid sample inputs")
            ref = str(sample["datasetRef"])
            current, _ = self.dataset_registry_service.get_serving_version(ref, ctx=s.ctx)
            if not current or current["id"] != sample["versionId"]:
                raise ConflictDetected("input data changed after the check, run checks again")

    def _verify_main(self, s: CodeSession, base: CodeCommitRow, names: list[str]) -> None:
        for name in sorted(names):
            self.transform_repository.lock_transform_definition(
                transaction=s.conn, tenant_id=s.ctx.tenant_id, api_name=name
            )
            if not self.code_source_service._main_matches(s, name, base["files"].get(name)):
                raise ConflictDetected("main changed on a proposed file", details={"apiName": name})

    def _publish(
        self, s: CodeSession, pull: CodePullRow, branch: CodeBranchRow, head: CodeCommitRow, names: list[str], now: str
    ) -> None:
        """Publish all reviewed definitions together, leaving existing serving versions unchanged."""
        if (
            pull["status"] != "approved"
            or not pull["reviewer_user_id"]
            or pull["reviewer_user_id"] == pull["author_user_id"]
        ):
            raise ConflictDetected("an independent approval is required to merge")
        created: set[str] = set()
        for name in names:
            row = head["files"][name]["row"]
            ref = row["output_dataset_ref"]
            if ref not in created and not self.dataset_registry_service.find_dataset(ref, ctx=s.ctx):
                self.dataset_registry_service._insert_code_output(s.conn, s.ctx, ref)
                created.add(ref)
            self._register(s, row)
        s.replace_branch(branch, {**branch, "status": "merged", "updated_at": now})

    def _register(self, s: CodeSession, row: TransformRow) -> None:
        name = row["api_name"]
        current = self.code_source_service._main_row(s, name)
        self.transform_definition_service._upsert_transform_definition(
            s.conn,
            s.ctx,
            name,
            current,
            entrypoint=row["entrypoint"],
            inputs=row["inputs"],
            output_dataset_ref=row["output_dataset_ref"],
            checks=row["checks"],
            mode=row["mode"],
            language="sql",
        )


def _require_reviewer(s: CodeSession, pull: CodePullRow, review: CodeReview) -> None:
    """Separate authors from approvers and protect close rights."""
    author = pull["author_user_id"] == s.ctx.actor_user_id
    if review.kind in {"approve", "request_changes", "approve_file", "reject_file"} and author:
        raise PermissionDenied("authors cannot review their own pull requests")
    if review.kind == "close" and not author and not s.ctx.has_role("admin"):
        raise PermissionDenied("only the author or an administrator can close this pull request")
    if review.kind in {"comment", "request_changes", "reject_file"}:
        message(review.message)


def _reviewed_pull(s: CodeSession, pull: CodePullRow, review: CodeReview, now: str) -> CodePullRow:
    """Keep comment-only activity from replacing a prior decision."""
    statuses = {
        "approve": "approved",
        "request_changes": "changes_requested",
        "reject_file": "changes_requested",
        "merge": "merged",
        "close": "closed",
    }
    reviewer = (
        s.ctx.actor_user_id
        if review.kind in {"approve", "request_changes", "reject_file"}
        else pull["reviewer_user_id"]
    )
    return {
        **pull,
        "status": statuses.get(review.kind, pull["status"]),
        "reviewer_user_id": reviewer,
        "updated_at": now,
    }


def _insert_event(s: CodeSession, review: CodeReview, now: str) -> None:
    event = CodeEventRow(
        id=_new_id("review"),
        tenant_id=s.ctx.tenant_id,
        pull_id=review.pull_id,
        commit_id=review.expected_commit,
        actor_user_id=s.ctx.actor_user_id,
        kind=review.kind,
        message=message(review.message, allow_empty=True),
        api_name=review.api_name,
        line_number=review.line_number,
        created_at=now,
    )
    s.repo.insert_event(transaction=s.conn, record=event)
