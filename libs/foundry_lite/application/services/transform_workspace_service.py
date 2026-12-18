"""SQL file browser, immutable build revisions and non-materializing preview."""

from __future__ import annotations

from collections.abc import Mapping
from time import monotonic
from typing import TypedDict

from foundry_lite.application.ports.compute_adapter import SqlPreviewPage, SqlPreviewPlan, SqlSample
from foundry_lite.application.ports.transform_repository import TransformRow, TransformRunRow
from foundry_lite.application.primitives import INPUT_PATTERN
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.dataset.registry import DatasetRegistryService
from foundry_lite.application.services.dataset.schema_evolution import schema_columns_by_name
from foundry_lite.application.services.dataset.serving_projection import serving_fieldnames
from foundry_lite.application.services.transform_revisions import read_sql, sql_revision, verified_sql
from foundry_lite.application.services.transform_runs import transform_from_run_snapshot
from foundry_lite.application.services.transform_sql_guards import validate_sql_transform_uses_declared_inputs
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import NotFound, PermissionDenied, ValidationFailed


class SqlBuildRevision(TypedDict):
    runId: str
    status: str
    createdAt: str
    completedAt: str | None
    inputVersions: dict[str, str]
    outputVersionId: str | None
    outputDatasetRef: str
    revision: str


class SqlFile(TypedDict):
    transformId: str
    apiName: str
    sql: str
    inputs: dict[str, str]
    outputDatasetRef: str
    mode: str
    checks: list[dict[str, object]]
    revision: str
    currentRevision: str
    runId: str | None
    history: list[SqlBuildRevision]


class PreviewInput(TypedDict):
    datasetRef: str
    versionId: str
    rowCount: int
    sampledRows: int


class TransformPreview(SqlPreviewPage):
    inputs: list[PreviewInput]
    durationMs: int
    sampleRows: int
    outputLimit: int


def _input_refs(sql: str, inputs: Mapping[str, str]) -> list[str]:
    validate_sql_transform_uses_declared_inputs(sql)
    refs = set(INPUT_PATTERN.findall(sql))
    if not refs.issubset(inputs.values()):
        raise ValidationFailed(
            "SQL references undeclared inputs", details={"dataset_refs": sorted(refs.difference(inputs.values()))}
        )
    if len(inputs) > 12 or not 0 < len(sql) <= 50_000:
        raise ValidationFailed("preview supports up to 12 inputs and 50,000 characters")
    return sorted(refs)


def _file(row: TransformRow, sql: str, current: str, history: list[SqlBuildRevision], run_id: str | None) -> SqlFile:
    return SqlFile(
        transformId=row["id"],
        apiName=row["api_name"],
        sql=sql,
        inputs=row["inputs"],
        outputDatasetRef=row["output_dataset_ref"],
        mode=row["mode"],
        checks=row["checks"],
        revision=sql_revision(row, sql),
        currentRevision=current,
        runId=run_id,
        history=history,
    )


def _sample_info(sample: SqlSample) -> PreviewInput:
    return PreviewInput(
        datasetRef=sample.dataset_ref,
        versionId=sample.version_id,
        rowCount=sample.total_rows,
        sampledRows=len(sample.rows),
    )


class TransformWorkspaceService(CoreService):
    required_dependencies = ("engine", "policy", "compute_adapter", "transform_repository", "transform_source_store")
    required_collaborators = ("dataset_registry_service",)
    dataset_registry_service: DatasetRegistryService

    def _access(self, ctx: RequestContext) -> None:
        self.policy.require(ctx, "transform:run")
        self.policy.require(ctx, "dataset:read")
        if ctx.application_id is not None:
            raise PermissionDenied("application credentials cannot edit workspace transforms")

    def _require_visible(self, ctx: RequestContext, row: TransformRow, run: TransformRunRow | None = None) -> None:
        versions = run["input_versions"] if run else {}
        inputs = set(row["inputs"].values())
        if len(inputs) > 100 or (run and set(versions) != inputs):
            raise ValidationFailed("the transform input snapshot is incomplete")
        for ref in sorted(inputs):
            self.dataset_registry_service.get_serving_version(ref, ctx=ctx, version_id=versions.get(ref))
        self.dataset_registry_service.get_serving_version(
            row["output_dataset_ref"], ctx=ctx, version_id=run["output_version_id"] if run else None
        )

    def _check_source(self, ctx: RequestContext, sql: str) -> None:
        masked = self.policy.masked_column_names(ctx)
        if any(field.casefold() in sql.casefold() for field in masked):
            raise PermissionDenied("SQL source contains restricted columns")

    def get_sql_file(self, api_name: str, *, ctx: RequestContext, run_id: str | None = None) -> SqlFile:
        self._access(ctx)
        with self.engine.begin() as conn:
            row = self.transform_repository.transform_by_api_name(
                transaction=conn, tenant_id=ctx.tenant_id, api_name=api_name
            )
            if row is None or row["language"] != "sql":
                raise NotFound("SQL definition not found")
            runs = self.transform_repository.recent_transform_runs(
                transaction=conn, tenant_id=ctx.tenant_id, transform_id=row["id"], limit=20
            )
        self._require_visible(ctx, row)
        sql = read_sql(row, self.transform_source_store)
        self._check_source(ctx, sql)
        current = sql_revision(row, sql)
        history = self._history(ctx, api_name, runs)
        if run_id:
            row, sql = self._selected_source(ctx, row, run_id)
        return _file(row, sql, current, history, run_id)

    def _selected_source(self, ctx: RequestContext, row: TransformRow, run_id: str) -> tuple[TransformRow, str]:
        with self.engine.begin() as conn:
            run = self.transform_repository.transform_run_by_id(
                transaction=conn, tenant_id=ctx.tenant_id, transform_run_id=run_id
            )
        if not run or run["transform_id"] != row["id"]:
            raise NotFound("version not found for this SQL file")
        return self._snapshot(ctx, row["api_name"], run)

    def _snapshot(self, ctx: RequestContext, api_name: str, run: TransformRunRow) -> tuple[TransformRow, str]:
        sql = verified_sql(run)
        snapshot = run["definition_snapshot"]
        if not sql or not snapshot or snapshot.get("api_name") != api_name or len(sql) > 1_000_000:
            raise NotFound("verified SQL snapshot unavailable")
        row = transform_from_run_snapshot(run, ctx, run["id"], snapshot)
        self._require_visible(ctx, row, run)
        self._check_source(ctx, sql)
        return row, sql

    def _history(self, ctx: RequestContext, api_name: str, runs: list[TransformRunRow]) -> list[SqlBuildRevision]:
        history: list[SqlBuildRevision] = []
        for run in runs:
            try:
                definition, sql = self._snapshot(ctx, api_name, run)
            except (PermissionDenied, NotFound, ValidationFailed):
                continue
            history.append(
                SqlBuildRevision(
                    runId=run["id"],
                    createdAt=run["created_at"],
                    completedAt=run["completed_at"],
                    status=run["status"],
                    inputVersions=run["input_versions"],
                    outputVersionId=run["output_version_id"],
                    outputDatasetRef=definition["output_dataset_ref"],
                    revision=sql_revision(definition, sql),
                )
            )
        return history

    def query_datasets(
        self,
        sql: str,
        *,
        ctx: RequestContext,
        sample_rows: int = 1000,
        limit: int = 1000,
        versions: Mapping[str, str] | None = None,
    ) -> TransformPreview:
        """Read only this statement's inputs, using the viewer's own access and worksheet version pins."""
        self.policy.require(ctx, "sql:query")
        self.policy.require(ctx, "dataset:read")
        if ctx.application_id is not None:
            raise PermissionDenied("SQL Studio requires a user")
        template = self.compute_adapter.prepare_dataset_query(sql)
        refs = sorted(set(INPUT_PATTERN.findall(template)))
        used = {ref: version for ref, version in (versions or {}).items() if ref in refs}
        return self._read_samples(ctx, template, refs, sample_rows, limit, used)

    def preview_sql(
        self,
        sql: str,
        inputs: Mapping[str, str],
        *,
        ctx: RequestContext,
        sample_rows: int = 100,
        limit: int = 200,
        versions: Mapping[str, str] | None = None,
    ) -> TransformPreview:
        self._access(ctx)
        refs = _input_refs(sql, inputs)
        return self._read_samples(ctx, sql, refs, sample_rows, limit, versions)

    def _read_samples(
        self,
        ctx: RequestContext,
        sql: str,
        refs: list[str],
        sample_rows: int,
        limit: int,
        versions: Mapping[str, str] | None,
    ) -> TransformPreview:
        started = monotonic()
        if not 1 <= sample_rows <= 1000 or not 1 <= limit <= 1000 or not set(versions or {}).issubset(refs):
            raise ValidationFailed("invalid input sample, version or output limit")
        samples = tuple(self._sample(ctx, ref, sample_rows, (versions or {}).get(ref)) for ref in refs)
        page = self.compute_adapter.preview_sql_samples(SqlPreviewPlan(sql, samples, limit))
        return TransformPreview(
            columns=page["columns"],
            rows=self.policy.mask_columns(ctx, page["rows"]),
            hasMore=page["hasMore"],
            inputs=[_sample_info(sample) for sample in samples],
            sampleRows=sample_rows,
            outputLimit=limit,
            durationMs=round((monotonic() - started) * 1000),
        )

    def _sample(self, ctx: RequestContext, ref: str, limit: int, version_id: str | None) -> SqlSample:
        registry = self.dataset_registry_service
        selected, metadata = registry.get_serving_version(ref, ctx=ctx, version_id=version_id)
        if not selected:
            raise NotFound("preview input has no committed version", details={"dataset_ref": ref})
        version = selected["id"]
        info = registry.inspect_dataset(ref, ctx=ctx, version=version)
        schema = info["schema"]
        columns = schema_columns_by_name(schema)
        visible = serving_fieldnames(metadata.get("servingColumns"), schema.get("columns"))
        rows = registry.preview_dataset(ref, ctx=ctx, version=version, limit=limit)
        kinds = {name: str(columns.get(name, {}).get("type", "string")) for name in visible}
        return SqlSample(ref, version, selected["row_count"], kinds, rows)
