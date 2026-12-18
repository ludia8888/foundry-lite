"""Read graph heads and reconstruct column provenance from the transform that produced each version."""

from __future__ import annotations

from hashlib import sha256

from foundry_lite.application.ports.compute_adapter import SqlLineagePlan
from foundry_lite.application.ports.dataset_repository import (
    DatasetHeadSelection,
    DatasetLineageInput,
    DatasetSearchRow,
)
from foundry_lite.application.ports.transform_repository import TransformRunRow
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.dataset.serving_projection import serving_fieldnames
from foundry_lite.application.services.dataset.serving_security import require_dataset_serving_access
from foundry_lite.application.services.dataset_lineage_payloads import (
    LineageGraph,
    LineageLogic,
    lineage_dataset,
    lineage_dependency,
    unavailable_logic,
)
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import NotFound, PermissionDenied, ValidationFailed

MAX_NODES = 500
MAX_LINKS = 5000
MAX_LOGIC_INPUTS = 100


class DatasetLineageService(CoreService):
    """Resolve heads, recorded input versions and read scopes without exposing raw transaction metadata."""

    required_dependencies = ("policy", "dataset_repository", "transform_repository", "engine", "compute_adapter")
    required_collaborators = ()

    def query_lineage_graph(
        self,
        *,
        ctx: RequestContext,
        branch: str = "main",
        version_id: str | None = None,
    ) -> LineageGraph:
        self._require_access(ctx)
        heads = self._selected_heads(ctx, branch, version_id)
        allowed = [head for head in heads[:MAX_NODES] if self._can_read_head(ctx, head)]
        return self._build_graph(ctx, branch, version_id, allowed, is_limited=len(heads) > MAX_NODES)

    def _selected_heads(self, ctx: RequestContext, branch: str, version_id: str | None) -> list[DatasetSearchRow]:
        if not branch.strip() or len(branch) > 128:
            raise ValidationFailed("A branch name is required")
        return self.dataset_repository.list_dataset_search_rows(
            tenant_id=ctx.tenant_id,
            limit=MAX_NODES + 1,
            selection=DatasetHeadSelection(branch=branch, version_id=version_id),
        )

    def _build_graph(
        self,
        ctx: RequestContext,
        branch: str,
        version_id: str | None,
        allowed: list[DatasetSearchRow],
        *,
        is_limited: bool,
    ) -> LineageGraph:
        versions = [v for head in allowed if (v := head["version_id"]) is not None]
        if version_id and version_id not in versions:
            raise NotFound("dataset version not found")
        visible, limited = self._visible_inputs(ctx, versions, allowed)
        masked = {key.casefold() for key in self.policy.masked_column_names(ctx)}
        return LineageGraph(
            datasets=[lineage_dataset(row, masked) for row in allowed],
            links=[lineage_dependency(e) for e in visible],
            branch=branch,
            pinnedVersionId=version_id,
            isLimited=is_limited or limited,
        )

    def _visible_inputs(
        self, ctx: RequestContext, versions: list[str], heads: list[DatasetSearchRow]
    ) -> tuple[list[DatasetLineageInput], bool]:
        selected = {head["id"] for head in heads}
        edges = self.dataset_repository.list_lineage_inputs(
            tenant_id=ctx.tenant_id,
            version_ids=versions,
            limit=MAX_LINKS + 1,
        )
        visible = [e for e in edges[:MAX_LINKS] if e["from_dataset_id"] in selected and self._can_read_input(ctx, e)]
        return visible, len(edges) > MAX_LINKS

    def get_lineage_logic(self, version_id: str, *, ctx: RequestContext) -> LineageLogic:
        self._require_access(ctx)
        self.policy.require(ctx, "transform:run")
        rows = self.dataset_repository.list_dataset_search_rows(
            tenant_id=ctx.tenant_id,
            limit=1,
            selection=DatasetHeadSelection(version_id=version_id, is_pinned_only=True),
        )
        if not rows or not self._can_read_head(ctx, rows[0]):
            raise NotFound("dataset version not found")
        inputs = self.dataset_repository.list_lineage_inputs(
            tenant_id=ctx.tenant_id,
            version_ids=[version_id],
            limit=MAX_LOGIC_INPUTS + 1,
        )
        if len(inputs) > MAX_LOGIC_INPUTS or not all(self._can_read_input(ctx, edge) for edge in inputs):
            return unavailable_logic(version_id, "unavailable_inputs")
        run = self._producer(ctx, version_id, inputs)
        if not run:
            return unavailable_logic(version_id, "no_transform")
        source = _verified_sql(run)
        if source is None:
            return unavailable_logic(version_id, "no_verified_sql")
        return self._explain_sql(ctx, rows[0], inputs, run, source)

    def _require_access(self, ctx: RequestContext) -> None:
        self.policy.require(ctx, "operations:read:detail")
        self.policy.require(ctx, "dataset:read")
        if ctx.application_id is not None:
            raise PermissionDenied("application credentials cannot browse workspace lineage")

    def _can_read_head(self, ctx: RequestContext, row: DatasetSearchRow) -> bool:
        if row["version_id"] and not row["transaction_id"]:
            return False
        return self._can_read_version(ctx, row["classification"], row["security_contract"], row["version_id"])

    def _can_read_input(self, ctx: RequestContext, row: DatasetLineageInput) -> bool:
        return self._can_read_version(
            ctx, row["from_classification"], row["from_security_contract"], row["from_version_id"]
        )

    def _can_read_version(
        self, ctx: RequestContext, classification: str | None, security: object, version_id: str | None
    ) -> bool:
        try:
            require_dataset_serving_access(
                ctx=ctx,
                policy=self.policy,
                classification=classification,
                transaction_metadata={"securityContract": security},
                version_id=version_id or "",
            )
        except PermissionDenied:
            return False
        return True

    def _producer(
        self, ctx: RequestContext, version_id: str, inputs: list[DatasetLineageInput]
    ) -> TransformRunRow | None:
        ids = {edge["run_id"] for edge in inputs}
        if len(ids) != 1 or not (run_id := ids.pop()):
            return None
        with self.engine.begin() as conn:
            run = self.transform_repository.transform_run_by_id(
                transaction=conn,
                tenant_id=ctx.tenant_id,
                transform_run_id=run_id,
            )
        if not run or run["output_version_id"] != version_id or run["status"] != "SUCCESS":
            return None
        expected = {_input_name(edge): edge["from_version_id"] for edge in inputs}
        return run if expected == run["input_versions"] else None

    def _explain_sql(
        self,
        ctx: RequestContext,
        head: DatasetSearchRow,
        inputs: list[DatasetLineageInput],
        run: TransformRunRow,
        sql: str,
    ) -> LineageLogic:
        version_id = head["version_id"] or ""
        plan = SqlLineagePlan(
            template=sql,
            inputs={
                _input_name(edge): serving_fieldnames(edge["from_serving_columns"], edge["from_schema_columns"])
                for edge in inputs
            },
            outputs=serving_fieldnames(head["serving_columns"], head["schema_columns"]),
            masked=frozenset(self.policy.masked_column_names(ctx)),
        )
        projection = self.compute_adapter.explain_sql_columns(plan)
        if not projection:
            return unavailable_logic(version_id, "unsupported_or_restricted")
        definition = run["definition_snapshot"] or {}
        return LineageLogic(
            versionId=version_id,
            runId=run["id"],
            transform=str(definition["api_name"]),
            sourceHash=str(definition["sql_template_sha256"]),
            language="sql",
            reason=None,
            sql=projection["sql"],
            columns=projection["columns"],
        )


def _input_name(edge: DatasetLineageInput) -> str:
    return f"{edge['from_namespace']}.{edge['from_name']}"


def _verified_sql(run: TransformRunRow) -> str | None:
    snapshot = run["definition_snapshot"] or {}
    sql = snapshot.get("sql_template")
    if not isinstance(sql, str) or snapshot.get("language") != "sql" or not snapshot.get("api_name"):
        return None
    return sql if sha256(sql.encode()).hexdigest() == snapshot.get("sql_template_sha256") else None
