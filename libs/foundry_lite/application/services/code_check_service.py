"""Run a scoped SQL compatibility check on samples, never on the serving output."""

from __future__ import annotations

from foundry_lite.application.ports.code_repository import CodeCheckRow, CodeFileSnapshot
from foundry_lite.application.primitives import _new_id
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.code_commands import CodeSession, CommandReceipt, Head, result
from foundry_lite.application.services.code_source_service import CodeSourceService
from foundry_lite.application.services.transform_workspace_service import TransformPreview, TransformWorkspaceService
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, NotFound, ValidationFailed


class CodeCheckService(CoreService):
    """Store check evidence without rows, SQL text or file locations."""

    required_dependencies = ()
    required_collaborators = ("transform_workspace_service", "code_source_service")
    transform_workspace_service: TransformWorkspaceService
    code_source_service: CodeSourceService

    def _sample(self, ctx: RequestContext, file: CodeFileSnapshot) -> TransformPreview:
        sql = self.code_source_service._accessible_source(ctx, file)
        return self.transform_workspace_service.preview_sql(
            sql, file["row"]["inputs"], ctx=ctx, sample_rows=100, limit=100
        )

    def _inspect_change(
        self, ctx: RequestContext, before: CodeFileSnapshot | None, after: CodeFileSnapshot
    ) -> dict[str, object]:
        """Compare sample outputs for the same user and store only aggregate evidence."""
        row = after["row"]
        proof: dict[str, object] = {
            "apiName": row["api_name"],
            "outputDatasetRef": row["output_dataset_ref"],
            "revision": after["revision"],
            "visibility": self.code_source_service._evidence_scope(ctx),
        }
        try:
            preview = self._sample(ctx, after)
        except (ValidationFailed, NotFound) as exc:
            return {**proof, "status": "failed", "reason": exc.code}
        original = self._baseline(ctx, before)
        return {
            **proof,
            "status": "passed",
            "sampleRows": len(preview["rows"]),
            "hasMore": preview["hasMore"],
            "columns": preview["columns"],
            "inputs": preview["inputs"],
            "durationMs": preview["durationMs"],
            "baseAvailable": original is not None,
            "baseSampleRows": len(original["rows"]) if original else None,
            **_schema_changes(original, preview),
        }

    def _baseline(self, ctx: RequestContext, before: CodeFileSnapshot | None) -> TransformPreview | None:
        if before:
            try:
                return self._sample(ctx, before)
            except (ValidationFailed, NotFound):
                return None
        return None

    def _evaluate(self, s: CodeSession, head: Head) -> list[dict[str, object]]:
        branch = s.require_head(head, is_owner_required=False)
        base = s.read_commit(head.branch_id, branch["base_commit_id"])
        current = s.read_commit(head.branch_id, head.expected_commit)
        names = self.code_source_service._validated_changes(s, base, current)
        return [self._inspect_change(s.ctx, base["files"].get(name), current["files"][name]) for name in names]

    def _record(self, s: CodeSession, head: Head, proof: list[dict[str, object]], now: str) -> CommandReceipt:
        """Recheck the branch head after the read-only execution before storing its result."""
        branch = s.require_head(head, is_owner_required=False)
        latest = s.repo.list_branch_checks(
            transaction=s.conn, tenant_id=s.ctx.tenant_id, branch_id=head.branch_id, limit=1
        )
        if (
            latest
            and latest[0]["commit_id"] == head.expected_commit
            and latest[0]["status"] == "failed"
            and any(item.get("buildId") for item in latest[0]["evidence"])
        ):
            raise ConflictDetected("run a full build after a failed branch build")
        status = "passed" if proof and all(item["status"] == "passed" for item in proof) else "failed"
        record = CodeCheckRow(
            id=_new_id("check"),
            tenant_id=s.ctx.tenant_id,
            branch_id=head.branch_id,
            commit_id=head.expected_commit,
            actor_user_id=s.ctx.actor_user_id,
            status=status,
            evidence=proof,
            created_at=now,
        )
        s.repo.insert_check(transaction=s.conn, record=record)
        return result(branch, "checked", record["id"], status, now)


def _schema_changes(before: TransformPreview | None, after: TransformPreview) -> dict[str, object]:
    """Summarize output column differences without storing any source or sample row."""
    left = {c["name"]: c["type"] for c in before["columns"]} if before else {}
    right = {c["name"]: c["type"] for c in after["columns"]}
    return {
        "addedColumns": sorted(right.keys() - left.keys()),
        "removedColumns": sorted(left.keys() - right.keys()),
        "changedTypes": [
            {"name": name, "before": left[name], "after": right[name]}
            for name in sorted(left.keys() & right.keys())
            if left[name] != right[name]
        ],
    }
