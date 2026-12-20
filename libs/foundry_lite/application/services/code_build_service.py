"""Build a private pair of SQL trees and inspect the effect on directly and indirectly affected outputs."""

from __future__ import annotations

from contextlib import ExitStack

from foundry_lite.application.ports import DatasetExplorationQuery, DatasetExplorationResult
from foundry_lite.application.ports.code_repository import CodeBuildRow, CodeCheckRow, CodeCommitRow
from foundry_lite.application.primitives import _new_id, _now
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.code_build_artifacts import ArtifactWriter, read_output
from foundry_lite.application.services.code_build_comparison import (
    MAX_ROWS,
    Comparison,
    compare_rows,
    require_comparable,
    suggested_key,
)
from foundry_lite.application.services.code_build_plans import (
    BoundInput,
    BuildAccess,
    BuildChoice,
    BuildStep,
    bind_version,
    execution_order,
    impact_plan,
)
from foundry_lite.application.services.code_build_views import (
    Payload,
    build_view,
    check_evidence,
    explore_build_output,
    impact_view,
    validate_column_names,
)
from foundry_lite.application.services.code_commands import CodeSession, CommandReceipt, result
from foundry_lite.application.services.code_source_service import CodeSourceService
from foundry_lite.application.services.dataset.registry import DatasetRegistryService
from foundry_lite.application.services.dataset.transactions import DatasetTransactionService
from foundry_lite.application.services.transform_workspace_service import TransformWorkspaceService
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, FoundryLiteError, NotFound, PermissionDenied, ValidationFailed


class CodeBuildService(CoreService):
    """Resolve dependencies against the selected branch and fall back to pinned main data."""

    required_dependencies = ("engine", "policy", "code_repository", "dataset_storage", "compute_adapter")
    required_collaborators = (
        "code_source_service",
        "dataset_registry_service",
        "dataset_transaction_service",
        "transform_workspace_service",
    )
    code_source_service: CodeSourceService
    dataset_registry_service: DatasetRegistryService
    dataset_transaction_service: DatasetTransactionService
    transform_workspace_service: TransformWorkspaceService

    def get_code_impact(self, branch_id: str, *, ctx: RequestContext, commit_id: str | None = None) -> Payload:
        """Advertise only visible dependencies. Exclude stale check results from readiness."""
        self.transform_workspace_service._access(ctx)
        with self.engine.begin() as conn:
            s = CodeSession(self.code_repository, conn, ctx)
            branch = s.branch(branch_id)
            current = s.read_commit(branch_id, commit_id or branch["head_commit_id"])
            base = s.read_commit(branch_id, branch["base_commit_id"])
            access = self.code_source_service._tree_access(s, base["files"], current["files"])
            names = self.code_source_service._validated_changes(s, base, current, allow_empty=True, access=access)
            tree = self.code_source_service._visible_tree(s, current, access)
            plan = impact_plan(tree, names, ())
            history = s.repo.list_builds(transaction=conn, tenant_id=ctx.tenant_id, branch_id=branch_id, limit=30)
            stale = self.code_source_service._stale_sources(s, base, [*plan.direct, *plan.derived])
            return impact_view(current, base, plan, stale, history)

    def _input(
        self, ctx: RequestContext, ref: str, version_id: str | None = None, *, include_paths: bool = True
    ) -> BoundInput:
        """Authorize the explicit version and only project columns visible to this user."""
        registry = self.dataset_registry_service
        version, metadata = registry.get_serving_version(ref, ctx=ctx, version_id=version_id)
        if not version:
            raise NotFound("the branch input has no serving version")
        info = registry.inspect_dataset(ref, ctx=ctx, version=version["id"])
        paths = tuple(self.dataset_transaction_service._version_file_paths(version)) if include_paths else ()
        return bind_version(info, metadata, self.policy.masked_column_names(ctx), paths)

    def _steps(self, s: CodeSession, base: CodeCommitRow, head: CodeCommitRow, choice: BuildChoice) -> list[BuildStep]:
        access = self.code_source_service._tree_access(s, base["files"], head["files"])
        names = self.code_source_service._validated_changes(s, base, head, access=access)
        plan = impact_plan(self.code_source_service._visible_tree(s, head, access), names, choice.targets)
        steps = []
        for side, commit, enabled in (("base", base, choice.include_base), ("head", head, choice.include_head)):
            if not enabled:
                continue
            tree = commit["files"]
            for name in execution_order(tree, plan.selected):
                file = tree[name]
                sql = self.code_source_service._accessible_source(s.ctx, file, tree, access=access)
                steps.append(BuildStep(name, side, file, sql))
        if not steps:
            raise ValidationFailed("select a build side with at least one transform")
        return steps

    def _new_build(self, s: CodeSession, choice: BuildChoice, cleanup: ExitStack) -> CodeBuildRow:
        """Materialize without changing serving definitions, version tables, scheduler or search."""
        self.policy.require(s.ctx, "dataset:write")
        target = choice.head
        branch = s.require_head(target, is_owner_required=False)
        base = s.read_commit(target.branch_id, branch["base_commit_id"])
        head = s.read_commit(target.branch_id, target.expected_commit)
        steps = self._steps(s, base, head, choice)
        row = CodeBuildRow(
            id=_new_id("cb"),
            tenant_id=s.ctx.tenant_id,
            branch_id=target.branch_id,
            commit_id=head["id"],
            base_commit_id=base["id"],
            actor_user_id=s.ctx.actor_user_id,
            request_id=s.ctx.request_id,
            status="passed",
            started_at=_now(),
            finished_at="",
            inputs={},
            outputs=[],
            selected=sorted({step.api_name for step in steps}),
            failure=None,
        )
        writer = ArtifactWriter(self.dataset_storage, self.compute_adapter, s.ctx.tenant_id, cleanup)
        self._execute_steps(s.ctx, row, steps, writer)
        row["finished_at"] = _now()
        return row

    def _execute_steps(
        self, ctx: RequestContext, row: CodeBuildRow, steps: list[BuildStep], writer: ArtifactWriter
    ) -> None:
        """Resolve earlier outputs before looking up the same pinned fallback on both sides."""
        fallback: dict[str, BoundInput] = {}
        private: dict[tuple[str, str], BoundInput] = {}
        for step in steps:
            inputs: dict[str, BoundInput] = {}
            stage = "input"
            try:
                for ref in step.snapshot["row"]["inputs"].values():
                    existing = private.get((step.side, ref))
                    if not existing and ref not in fallback:
                        fallback[ref] = self._input(ctx, ref)
                        row["inputs"][ref] = fallback[ref].metadata
                    inputs[ref] = existing or fallback[ref]
                stage = "execute"
                output = writer.materialize(step, inputs)
                stage = "verify"
                if not validate_column_names(output, self._masked(ctx)):
                    raise PermissionDenied("the result contains a protected column")
                private[(step.side, output["datasetRef"])] = read_output(self.dataset_storage, output)
                row["outputs"].append(output)
            except (FoundryLiteError, OSError, ValueError, KeyError, TypeError) as exc:
                _failed_step(row, step, stage, exc)
                return

    def _masked(self, ctx: RequestContext) -> set[str]:
        return {name.casefold() for name in self.policy.masked_column_names(ctx)}

    def _record_build(self, s: CodeSession, choice: BuildChoice, row: CodeBuildRow, now: str) -> CommandReceipt:
        """A baseline alone provides no evidence about the proposed SQL."""
        target = choice.head
        branch = s.require_head(target, is_owner_required=False)
        if row["status"] == "passed" and self._validate_outputs(s, row).changed_inputs:
            raise ConflictDetected("an input advanced during the build, retry on the latest version")
        base = s.read_commit(target.branch_id, row["base_commit_id"])
        head = s.read_commit(target.branch_id, target.expected_commit)
        names = self.code_source_service._validated_changes(s, base, head)
        s.repo.insert_build(transaction=s.conn, record=row)
        if not choice.include_head:
            return result(branch, "built", row["id"], row["status"], now)
        proof = check_evidence(row, head, names, self.code_source_service._evidence_scope(s.ctx))
        s.repo.insert_check(
            transaction=s.conn,
            record=CodeCheckRow(
                id=_new_id("check"),
                tenant_id=s.ctx.tenant_id,
                branch_id=branch["id"],
                commit_id=target.expected_commit,
                status=row["status"],
                actor_user_id=s.ctx.actor_user_id,
                evidence=proof,
                created_at=now,
            ),
        )
        return result(branch, "built", row["id"], row["status"], now)

    def _validate_outputs(self, s: CodeSession, row: CodeBuildRow) -> BuildAccess:
        """Reject evidence if the caller cannot see all source versions and projected columns."""
        access = self._validate_inputs(s, row)
        for commit_id in (row["base_commit_id"], row["commit_id"]):
            commit = s.read_commit(row["branch_id"], commit_id)
            for name in row["selected"]:
                snapshot = commit["files"].get(name)
                if snapshot:
                    self.code_source_service._accessible_source(s.ctx, snapshot, commit["files"])
        if not all(validate_column_names(o, self._masked(s.ctx)) for o in row["outputs"]):
            raise PermissionDenied("one of the build outputs has restricted columns")
        return access

    def _validate_inputs(self, s: CodeSession, row: CodeBuildRow) -> BuildAccess:
        """Resolve current grants, version drift and key hints in a single pass."""
        changes = []
        hints = {}
        for ref, bound in row["inputs"].items():
            granted = self._input(s.ctx, ref, bound["versionId"], include_paths=False)
            if not set(bound["columns"]) <= set(granted.metadata["columns"]):
                raise PermissionDenied("one of the build inputs has restricted columns")
            key = suggested_key(granted.primary_key, bound["columns"])
            if key:
                hints[ref] = key
            current, _ = self.dataset_registry_service.get_serving_version(ref, ctx=s.ctx)
            if not current or current["id"] != bound["versionId"]:
                changes.append(ref)
        return BuildAccess(changes, hints)

    def _read_build(self, s: CodeSession, branch_id: str, build_id: str) -> CodeBuildRow:
        row = s.repo.build_by_id(transaction=s.conn, tenant_id=s.ctx.tenant_id, build_id=build_id)
        if not row or row["branch_id"] != branch_id:
            raise NotFound("unknown branch build")
        return row

    def get_code_build(self, branch_id: str, build_id: str, *, ctx: RequestContext) -> Payload:
        """Inspect a particular comparison with its input freshness warnings."""
        self.transform_workspace_service._access(ctx)
        with self.engine.begin() as conn:
            s = CodeSession(self.code_repository, conn, ctx)
            row = self._read_build(s, branch_id, build_id)
            access = self._validate_outputs(s, row)
            view = build_view(row, s.branch(branch_id), access.changed_inputs)
            return {**view, "inputKeys": access.input_keys}

    def compare_code_rows(
        self, branch_id: str, build_id: str, comparison: Comparison, *, ctx: RequestContext
    ) -> Payload:
        """Only compare the authorized artifacts and fallback inputs recorded on this build."""
        self.transform_workspace_service._access(ctx)
        with self.engine.begin() as conn:
            session = CodeSession(self.code_repository, conn, ctx)
            row = self._read_build(session, branch_id, build_id)
            self._validate_outputs(session, row)
        if row["status"] != "passed":
            raise NotFound("no results for this build")
        keys = comparison.keys()
        if comparison.source == "input":
            return self._compare_input(ctx, row, comparison, keys)
        pair = {o["side"]: o for o in row["outputs"] if o["apiName"] == comparison.name}
        if comparison.source != "output" or set(pair) != {"base", "head"}:
            raise NotFound("select a file with both results in this build")
        pages = []
        for side in ("base", "head"):
            output = pair[side]
            require_comparable(keys, list(output["columns"]), output["rowCount"])
            pages.append(
                explore_build_output(
                    self.dataset_storage,
                    self.compute_adapter,
                    row,
                    output["versionId"],
                    DatasetExplorationQuery(limit=MAX_ROWS),
                )
            )
        return compare_rows(pages[0], pages[1], keys)

    def _compare_input(
        self, ctx: RequestContext, row: CodeBuildRow, comparison: Comparison, keys: tuple[str, ...]
    ) -> Payload:
        ref = comparison.name
        pinned = row["inputs"].get(ref)
        if not pinned:
            raise NotFound("select a fallback input used by this build")
        selected = self._input(ctx, ref, comparison.input_version, include_paths=False).metadata
        pages = []
        for version in (pinned, selected):
            require_comparable(keys, version["columns"], version["rowCount"])
            page = self.dataset_registry_service.query_dataset_preview(
                ref, DatasetExplorationQuery(limit=MAX_ROWS), ctx=ctx, version=version["versionId"]
            )
            pages.append(page)
        return compare_rows(pages[0], pages[1], keys)

    def query_code_output(
        self, branch_id: str, build_id: str, version_id: str, query: DatasetExplorationQuery, *, ctx: RequestContext
    ) -> DatasetExplorationResult:
        """Open a version with filters after rechecking the entire input grant chain."""
        self.transform_workspace_service._access(ctx)
        with self.engine.begin() as conn:
            s = CodeSession(self.code_repository, conn, ctx)
            row = self._read_build(s, branch_id, build_id)
            self._validate_outputs(s, row)
        return explore_build_output(self.dataset_storage, self.compute_adapter, row, version_id, query)


def _failed_step(row: CodeBuildRow, step: BuildStep, stage: str, exc: Exception) -> None:
    """Record the failing step without SQL fragments, raw data, paths or exception text."""
    code = exc.code if isinstance(exc, FoundryLiteError) else "branch_execution_failed"
    details = exc.details if isinstance(exc, FoundryLiteError) else {}
    check = str(details.get("check", ""))
    row["status"] = "failed"
    row["failure"] = {
        "stage": "expectation" if check else stage,
        "apiName": step.api_name,
        "side": step.side,
        "code": code,
        "check": check,
    }
    row["outputs"] = []
