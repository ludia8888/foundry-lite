"""Transform registration, scheduling, run, and materialization routes."""

from __future__ import annotations

from fastapi import APIRouter, Header, Query, Request
from foundry_lite.application.ports import TransformRow
from foundry_lite.application.primitives import CommitResult
from foundry_lite.application.services.sql_object_catalog import SqlObjectCatalog
from foundry_lite.application.services.sql_studio_results import (
    DatasetSqlResult,
    SqlCsvDownload,
    SqlExport,
    SqlPermissions,
)
from foundry_lite.application.services.transform_revisions import sql_revision
from foundry_lite.application.services.transform_workspace_service import SqlFile, TransformPreview
from foundry_lite.domain.errors import FoundryLiteError

from foundry_lite_api import runtime
from foundry_lite_api.errors import _handle_error
from foundry_lite_api.request_context import _ctx
from foundry_lite_api.schemas import JsonObject, TransformSchedulerTickRequest, TransformSqlRegisterRequest
from foundry_lite_api.schemas_pipelines import (
    DatasetSqlQueryRequest,
    ObjectSqlQueryRequest,
    SqlPreviewDownloadRequest,
    TransformSqlPreviewRequest,
)

router = APIRouter()


class RegisteredSqlTransform(TransformRow):
    revision: str


@router.get("/api/transforms/{api_name}/source")
def get_sql_file(
    request: Request,
    api_name: str,
    run_id: str | None = Query(default=None, alias="runId", min_length=1, max_length=160),
) -> SqlFile:
    try:
        return runtime.foundry.transforms.get_sql_file(api_name, run_id=run_id, ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/sql/objects")
def list_object_sql_tables(request: Request) -> SqlObjectCatalog:
    try:
        return runtime.foundry.sql_objects.object_sql_catalog(ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/sql/objects/query")
def query_objects_sql(request: Request, payload: ObjectSqlQueryRequest) -> DatasetSqlResult:
    try:
        return runtime.foundry.sql_objects.query_objects_sql(
            payload.sql,
            ctx=_ctx(request),
            limit=payload.limit,
            ontology_version=payload.ontology_version_id,
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/sql/permissions")
def get_sql_permissions(request: Request) -> SqlPermissions:
    try:
        return runtime.foundry.transforms.sql_permissions(ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/sql/download")
def download_sql_preview(
    request: Request,
    payload: SqlPreviewDownloadRequest,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=200),
) -> SqlCsvDownload:
    try:
        export = SqlExport(payload.sql, payload.versions, payload.sample_rows, payload.limit, payload.expected_checksum)
        return runtime.foundry.transforms.download_sql_preview(
            export, ctx=_ctx(request), idempotency_key=idempotency_key
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/sql/query")
def query_datasets(request: Request, payload: DatasetSqlQueryRequest) -> DatasetSqlResult:
    try:
        return runtime.foundry.transforms.query_datasets(
            payload.sql,
            sample_rows=payload.sample_rows,
            limit=payload.limit,
            versions=payload.versions,
            ctx=_ctx(request),
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/transforms/sql/preview")
def preview_sql_transform(request: Request, payload: TransformSqlPreviewRequest) -> TransformPreview:
    try:
        return runtime.foundry.transforms.preview_sql(
            payload.sql,
            payload.inputs,
            sample_rows=payload.sample_rows,
            limit=payload.limit,
            versions=payload.versions,
            ctx=_ctx(request),
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/transforms/sql")
def register_sql_transform(request: Request, payload: TransformSqlRegisterRequest) -> RegisteredSqlTransform:
    try:
        row = runtime.foundry.transforms.register_sql(
            payload.api_name,
            sql=payload.sql,
            inputs=payload.inputs,
            output_dataset_ref=payload.output_dataset_ref,
            checks=payload.checks,
            mode=payload.mode,
            ctx=_ctx(request),
            expected_revision=payload.expected_revision,
        )
        return RegisteredSqlTransform(**row, revision=sql_revision(row, payload.sql))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/transforms/scheduler/due")
def preview_transform_scheduler_due(
    request: Request,
    max_runs: int = Query(default=50, ge=1, le=500, alias="maxRuns"),
) -> JsonObject:
    try:
        return runtime.foundry.transforms.preview_due(ctx=_ctx(request), max_runs=max_runs)
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/transforms/scheduler/tick")
def run_transform_scheduler_tick(request: Request, payload: TransformSchedulerTickRequest) -> JsonObject:
    try:
        return runtime.foundry.transforms.run_due(ctx=_ctx(request), max_runs=payload.max_runs)
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/transforms/{api_name}/run")
def run_transform(
    request: Request,
    api_name: str,
    expected_revision: str | None = Query(default=None, alias="expectedRevision", pattern="^[a-f0-9]{64}$"),
) -> JsonObject:
    try:
        return _commit_result_payload(
            runtime.foundry.transforms.run(api_name, ctx=_ctx(request), expected_revision=expected_revision)
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/materializations")
def list_materializations(request: Request) -> JsonObject:
    """List runnable materialization specs (built-in plus ontology-declared)."""
    try:
        return {"specs": runtime.foundry.materialization.list_specs(ctx=_ctx(request))}
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/materializations/{api_name}/run")
def run_materialization(request: Request, api_name: str) -> JsonObject:
    try:
        result = runtime.foundry.materialization.run(api_name, ctx=_ctx(request))
        return {
            "dataset_id": result.dataset_id,
            "dataset_ref": result.dataset_ref,
            "transaction_id": result.transaction_id,
            "version_id": result.version_id,
            "version_number": result.version_number,
            "row_count": result.row_count,
            "manifest_uri": result.manifest_uri,
            "schema_hash": result.schema_hash,
        }
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


def _commit_result_payload(result: CommitResult) -> JsonObject:
    return {
        "dataset_id": result.dataset_id,
        "dataset_ref": result.dataset_ref,
        "transaction_id": result.transaction_id,
        "version_id": result.version_id,
        "version_number": result.version_number,
        "row_count": result.row_count,
        "manifest_uri": result.manifest_uri,
        "schema_hash": result.schema_hash,
    }
