"""Single transactional boundary for code commits, review state, audit and idempotent receipts."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from contextlib import ExitStack
from dataclasses import asdict
from typing import cast

from foundry_lite.application.primitives import _json_hash, _now
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.code_branch_service import CodeBranchService
from foundry_lite.application.services.code_build_plans import BuildChoice
from foundry_lite.application.services.code_build_service import CodeBuildService
from foundry_lite.application.services.code_check_service import CodeCheckService
from foundry_lite.application.services.code_commands import (
    BranchStart,
    CodeReview,
    CodeSession,
    CommandReceipt,
    FileChange,
    Head,
    Proposal,
    Tag,
)
from foundry_lite.application.services.code_review_service import CodeReviewService
from foundry_lite.application.services.runtime_evidence_boundary import RuntimeEvidenceBoundary
from foundry_lite.application.services.transform_workspace_service import TransformWorkspaceService
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, ValidationFailed

type Writer = Callable[[CodeSession, str], CommandReceipt]


class CodeCommandService(CoreService):
    """Serialize SQL workspace writes with transactional evidence and replay protection."""

    required_dependencies = ("engine", "code_repository")
    required_collaborators = (
        "transform_workspace_service",
        "runtime_service",
        "code_branch_service",
        "code_review_service",
        "code_build_service",
        "code_check_service",
    )
    transform_workspace_service: TransformWorkspaceService
    runtime_service: RuntimeEvidenceBoundary
    code_branch_service: CodeBranchService
    code_review_service: CodeReviewService
    code_build_service: CodeBuildService
    code_check_service: CodeCheckService

    def create_code_branch(self, start: BranchStart, *, ctx: RequestContext, idempotency_key: str) -> CommandReceipt:
        return self._write(
            ctx,
            "sync" if start.sync else "create",
            idempotency_key,
            {k: v for k, v in asdict(start).items() if k != "sync" or v is not None},
            lambda s, now: self.code_branch_service._create(s, start, now),
        )

    def commit_code(
        self, head: Head, change: FileChange, *, ctx: RequestContext, idempotency_key: str
    ) -> CommandReceipt:
        return self._write(
            ctx,
            "commit",
            idempotency_key,
            {**asdict(head), "file": asdict(change)},
            lambda s, now: self.code_branch_service._commit(s, head, change, now),
        )

    def tag_code(self, head: Head, tag: Tag, *, ctx: RequestContext, idempotency_key: str) -> CommandReceipt:
        return self._write(
            ctx,
            "tag",
            idempotency_key,
            {**asdict(head), "tag": asdict(tag)},
            lambda s, now: self.code_branch_service._tag(s, head, tag, now),
        )

    def propose_code(
        self, head: Head, proposal: Proposal, *, ctx: RequestContext, idempotency_key: str
    ) -> CommandReceipt:
        return self._write(
            ctx,
            "propose",
            idempotency_key,
            {**asdict(head), "proposal": asdict(proposal)},
            lambda s, now: self.code_branch_service._propose(s, head, proposal, now),
        )

    def archive_code_branch(self, head: Head, *, ctx: RequestContext, idempotency_key: str) -> CommandReceipt:
        return self._write(
            ctx, "archive", idempotency_key, asdict(head), lambda s, now: self.code_branch_service._close(s, head, now)
        )

    def review_code(self, review: CodeReview, *, ctx: RequestContext, idempotency_key: str) -> CommandReceipt:
        return self._write(
            ctx,
            review.kind,
            idempotency_key,
            asdict(review),
            lambda s, now: self.code_review_service._review(s, review, now),
        )

    def build_code(self, choice: BuildChoice, *, ctx: RequestContext, idempotency_key: str) -> CommandReceipt:
        """Retain artifacts only if this attempt owns a successful durable receipt."""
        request = asdict(choice)
        key, digest = self._guard(ctx, "build", idempotency_key, request)
        with ExitStack() as cleanup:
            with self.engine.begin() as conn:
                session = CodeSession(self.code_repository, conn, ctx)
                replay = self._replay(session, key, digest)
                if replay:
                    return replay
                build = self.code_build_service._new_build(session, choice, cleanup)
            receipt = self._write(
                ctx,
                "build",
                idempotency_key,
                request,
                lambda s, now: self.code_build_service._record_build(s, choice, build, now),
            )
            if receipt["resourceId"] == build["id"] and build["status"] == "passed":
                cleanup.pop_all()
            return receipt

    def check_code(self, head: Head, *, ctx: RequestContext, idempotency_key: str) -> CommandReceipt:
        # Do the actual computation before acquiring a repository writer lock. The record operation
        # verifies the head again, so a slow result can never become evidence for a different tree.
        """Evaluate samples outside the writer lock and require the same head when recording them."""
        key, digest = self._guard(ctx, "check", idempotency_key, asdict(head))
        with self.engine.begin() as conn:
            session = CodeSession(self.code_repository, conn, ctx)
            replay = self._replay(session, key, digest)
            if replay:
                return replay
            proof = self.code_check_service._evaluate(session, head)
        return self._write(
            ctx,
            "check",
            idempotency_key,
            asdict(head),
            lambda s, now: self.code_check_service._record(s, head, proof, now),
        )

    def _guard(self, ctx: RequestContext, op: str, key: str, request: Mapping[str, object]) -> tuple[str, str]:
        """Check capability and write availability before accepting or replaying a command."""
        self.transform_workspace_service._access(ctx)
        permission = {
            "approve_file": "pipeline:review",
            "reject_file": "pipeline:review",
            "approve": "pipeline:review",
            "request_changes": "pipeline:review",
            "merge": "pipeline:deploy",
            "build": "dataset:write",
            "check": "transform:run",
            "comment": "transform:run",
        }.get(op, "pipeline:write")
        self.runtime_service._require_or_audit(ctx, permission, "code_repository", op)
        self.runtime_service._require_write_traffic_open(
            ctx, operation=op, resource_type="code_repository", resource_id=op
        )
        if not key.strip() or len(key) > 256:
            raise ValidationFailed("invalid Idempotency-Key")
        identity = _json_hash({"tenant": ctx.tenant_id, "operation": op, "key": key})
        digest = _json_hash({"actor": ctx.actor_user_id, "request": request})
        return "code:" + identity, digest

    def _write(
        self, ctx: RequestContext, op: str, idempotency_key: str, request: Mapping[str, object], writer: Writer
    ) -> CommandReceipt:
        """Commit one command, its receipt and its audit and outbox records together."""
        key, digest = self._guard(ctx, op, idempotency_key, request)
        with self.engine.begin() as conn:
            self.code_repository.lock_repository(transaction=conn, tenant_id=ctx.tenant_id)
            session = CodeSession(self.code_repository, conn, ctx)
            previous = self._replay(session, key, digest)
            if previous:
                return previous
            receipt = writer(session, _now())
            event = "code." + receipt["action"]
            payload = {"requestHash": digest, "receipt": dict(receipt)}
            self.runtime_service._audit(
                conn,
                ctx,
                event_type=event,
                resource_type="code_branch",
                resource_id=receipt["branchId"],
                action=op,
                after_ref=payload,
            )
            published = self.runtime_service._outbox(
                conn,
                ctx,
                event,
                "code_branch",
                receipt["branchId"],
                payload,
                idempotency_key=key,
                correlation_id=ctx.request_id,
            )
            if published is None:
                raise ConflictDetected("the same command is being recorded, retry with its original key")
            return receipt

    def _replay(self, s: CodeSession, key: str, digest: str) -> CommandReceipt | None:
        """Only replay an identical request issued by the original actor."""
        event = self.runtime_service._outbox_event_by_idempotency_key(s.conn, s.ctx, key)
        if not event:
            return None
        data = event.get("payload")
        if (
            not isinstance(data, Mapping)
            or data.get("requestHash") != digest
            or not isinstance(data.get("receipt"), Mapping)
        ):
            raise ConflictDetected("Idempotency-Key already used for another code operation")
        return cast(CommandReceipt, data["receipt"])
