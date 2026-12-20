"""Transactional receipts for Pipeline Builder branch creation and graph saves."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.pipeline_repository import PipelineBranchRow
from foundry_lite.application.primitives import _json_hash, _new_id
from foundry_lite.application.services.runtime_evidence_boundary import RuntimeEvidenceBoundary
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, ValidationFailed


@dataclass(frozen=True)
class BranchReceipt:
    """The outbox carries only identifiers and hashes, never the graph or SQL."""

    operation: str
    key: str
    digest: str

    def lookup(
        self, runtime: RuntimeEvidenceBoundary, conn: TransactionContext, ctx: RequestContext
    ) -> Mapping[str, object] | None:
        event = runtime._outbox_event_by_idempotency_key(conn, ctx, self.key)
        if event is None:
            return None
        payload = event.get("payload")
        if not isinstance(payload, Mapping) or payload.get("requestHash") != self.digest:
            raise ConflictDetected("pipeline idempotency key belongs to a different request")
        if not isinstance(payload.get("branchId"), str):
            raise ConflictDetected("pipeline branch receipt is incomplete")
        return payload

    def record(
        self,
        runtime: RuntimeEvidenceBoundary,
        conn: TransactionContext,
        ctx: RequestContext,
        row: PipelineBranchRow,
        *,
        event: str | None = None,
    ) -> None:
        event_id = runtime._outbox(
            conn,
            ctx,
            "pipeline.branch." + (event or self.operation),
            "pipeline_branch",
            row["id"],
            {
                "requestHash": self.digest,
                "branchId": row["id"],
                "graphFingerprint": row["graph_fingerprint"],
                "updatedAt": row["updated_at"],
            },
            idempotency_key=self.key,
            correlation_id=ctx.request_id,
        )
        if event_id is None:
            raise ConflictDetected("pipeline receipt is being recorded, retry the same request")


def branch_receipt(
    ctx: RequestContext, operation: str, key: str | None, request: Mapping[str, object]
) -> BranchReceipt:
    """Older unkeyed graph clients retain their expected-fingerprint guard."""
    if key is not None and (not key.strip() or len(key) > 256):
        raise ValidationFailed("invalid Idempotency-Key")
    identity = _json_hash({"tenant": ctx.tenant_id, "operation": operation, "key": key or _new_id("save")})
    digest = _json_hash({"actor": ctx.actor_user_id, "request": request})
    return BranchReceipt(operation, "pipeline.branch:" + identity, digest)


def require_current_receipt(payload: Mapping[str, object], row: PipelineBranchRow) -> None:
    """A delayed save receipt must not replace a newer draft in the editor."""
    if (
        row["id"] != payload.get("branchId")
        or row["graph_fingerprint"] != payload.get("graphFingerprint")
        or row["updated_at"] != payload.get("updatedAt")
        or row["status"] != "open"
    ):
        raise ConflictDetected("pipeline graph changed since this save, reload the latest branch")
