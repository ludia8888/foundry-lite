"""Foundry-lite API composition root.

Assembles the FastAPI app from the per-resource routers and keeps the
historical ``foundry_lite_api.main`` import surface (request models, route
handlers, helpers) as re-exports so existing tests and tooling keep working.
"""

from __future__ import annotations

import asyncio
import logging
import os
import time
import traceback
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager, suppress
from pathlib import Path

from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.application.services.runtime_error_payloads import runtime_error_payload, runtime_operations_evidence
from foundry_lite.observability.logging import log_event
from foundry_lite.observability.metrics import prometheus_payload, record_http_request
from foundry_lite.observability.tracing import instrument_fastapi_app, instrument_sqlalchemy_engine

from foundry_lite_api import runtime
from foundry_lite_api.errors import (  # noqa: F401
    _code_for_error,
    _handle_error,
    _status_for_error,
    _validation_errors,
)
from foundry_lite_api.request_context import (  # noqa: F401
    _header_or_request,
    _request_id,
    _websocket_subprotocol_bearer,
)
from foundry_lite_api.routers import (
    actions,
    aip,
    aip_logic,
    aip_studio,
    auth,
    builder_mcp,
    code_repositories,
    connectors,
    datasets,
    developer_console,
    explorations,
    functions,
    insights,
    lineage_files,
    media,
    object_sets,
    objects,
    ontology,
    ontology_discovery,
    ontology_mcp,
    operations,
    pipelines,
    release_mcp,
    resources,
    sources,
    sql_worksheets,
    transforms,
    virtual_tables,
    workshop,
    workspace_navigation,
)
from foundry_lite_api.routers.aip import (  # noqa: F401
    promote_aip_release,
    run_aip_eval,
)
from foundry_lite_api.routers.auth import (  # noqa: F401
    _scope_query,
)
from foundry_lite_api.routers.connectors import (  # noqa: F401
    create_connector_connection,
    get_connector_connection,
    list_connector_connections,
    start_connector_resource_sync,
    test_connector_resource,
    update_connector_connection,
    upsert_connector_resource,
)
from foundry_lite_api.routers.datasets import (  # noqa: F401
    create_dataset_quality_contract_check,
    get_dataset_quality_result_summary,
    list_dataset_quality_contract_checks,
    list_dataset_quality_results,
    update_dataset_quality_contract_check,
)
from foundry_lite_api.routers.insights import (  # noqa: F401
    execute_approved_action,
)
from foundry_lite_api.routers.media import (  # noqa: F401
    bind_media_reference,
    commit_media_transaction,
    create_media_set,
    get_media_derivative,
    get_media_processing_run,
    get_media_set,
    index_media_derivative,
    index_media_visual_derivative,
    inspect_media_version_content,
    list_media_derivative_content_units,
    list_media_processing_runs,
    open_media_transaction,
    process_media_version,
    promote_media_visual_generation,
    read_media_version_content,
    resolve_media_reference,
    search_media_content,
    search_media_visual,
    upload_media_file,
)
from foundry_lite_api.routers.operations import (  # noqa: F401
    list_action_writeback_reconciliation_queue,
    resolve_action_writeback_reconciliation,
)
from foundry_lite_api.routers.sources import (  # noqa: F401
    _source_batch_uploads,
    create_debezium_source,
    create_source_credential,
    create_source_managed_sync,
    create_source_network_policy,
    create_webhook_listener_source,
    explore_source,
    get_debezium_operation_plan,
    get_source,
    get_source_credential,
    get_source_managed_sync,
    get_source_managed_sync_run,
    get_webhook_listener_source,
    heartbeat_source_agent,
    list_source_agents,
    list_source_credentials,
    list_source_managed_sync_runs,
    list_source_managed_syncs,
    list_source_network_policies,
    list_source_templates,
    list_sources,
    pause_source_managed_sync_schedule,
    register_source_agent,
    resume_source_managed_sync_schedule,
    start_debezium_source_object_index,
    start_debezium_source_sync,
    start_source_managed_sync_run,
    update_source_managed_sync_schedule,
    upload_batch_file_source,
    upload_media_source,
)
from foundry_lite_api.routers.transforms import (  # noqa: F401
    register_sql_transform,
    run_transform,
)
from foundry_lite_api.runtime import (  # noqa: F401
    ALLOWED_BROWSER_ORIGINS,
    _ApiWindowRateLimiter,
)
from foundry_lite_api.schemas import (  # noqa: F401
    ActionWritebackReconciliationRequest,
    AipEvalCaseRequest,
    AipEvalRunRequest,
    AipReleasePromotionRequest,
    ApprovalExecutionRequest,
    ConnectorResourceSyncStartRequest,
    DatasetQualityContractCheckCreateRequest,
    DatasetQualityContractCheckUpdateRequest,
    MediaBindReferenceRequest,
    MediaIndexDerivativeRequest,
    MediaOpenTransactionRequest,
    MediaProcessRequest,
    MediaSearchRequest,
    MediaSetCreateRequest,
    MediaVisualPromoteRequest,
    MediaVisualSearchRequest,
    PipelineBranchCreateRequest,
    PipelineBranchProposeRequest,
    PipelineBranchRebaseRequest,
    PipelineDeployRequest,
    PipelineGraphUpdateRequest,
    PipelinePreviewNodeRequest,
    PipelineProposalAssignRequest,
    PipelineProposalDecisionRequest,
    PipelineRunStartRequest,
    PipelineScheduleUpsertRequest,
    ProjectCreateRequest,
    ProjectFolderCreateRequest,
    ProjectFolderMoveRequest,
    ProjectGrantUpsertRequest,
    ResourceMoveRequest,
    ResourceReconcileRequest,
    ResourceRegisterRequest,
    RestConnectorConnectionCreateRequest,
    RestConnectorConnectionUpdateRequest,
    RestConnectorResourceUpsertRequest,
    SourceAgentRegisterRequest,
    SourceBatchFileManifest,
    SourceCredentialCreateRequest,
    SourceDebeziumCreateRequest,
    SourceDebeziumObjectIndexStartRequest,
    SourceDebeziumSyncStartRequest,
    SourceExploreRequest,
    SourceManagedSyncCreateRequest,
    SourceManagedSyncRunStartRequest,
    SourceManagedSyncScheduleUpdateRequest,
    SourceNetworkPolicyCreateRequest,
    SourceWebhookListenerCreateRequest,
    TransformSqlRegisterRequest,
)
from foundry_lite_api.serializers import (  # noqa: F401
    _json_form_object,
    _json_form_string_list,
    _optional_json_form_object,
    _sse_json_events,
    _with_first_event,
)
from foundry_lite_api.webhooks import (  # noqa: F401
    WEBHOOK_SERVICE_ACTOR_PREFIX,
    WEBHOOK_SERVICE_PRINCIPAL_HEADER,
    WEBHOOK_SERVICE_TENANT_HEADER,
    WEBHOOK_SIGNING_KEY_ENV,
    _bounded_webhook_body,
    _derive_tenant_webhook_signing_key,
    _request_content_length,
    _webhook_identity_header,
    _webhook_request_context,
)

_LOGGER = logging.getLogger(__name__)
_PREVIEW_RECOVERY_INTERVAL_SECONDS = max(
    1.0,
    float(os.getenv("FOUNDRY_LITE_PIPELINE_PREVIEW_RECOVERY_INTERVAL_SECONDS", "5")),
)


async def _recover_pipeline_previews(foundry: FoundryLite) -> None:
    while True:
        try:
            await asyncio.to_thread(foundry.pipelines.recover_preview_runs)
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001 - keep the durable recovery scanner alive
            log_event(
                _LOGGER,
                "pipeline.preview.recovery_failed",
                request_id="req-pipeline-preview-recovery",
                tenant_id="system",
                error_type=type(exc).__name__,
            )
        await asyncio.sleep(_PREVIEW_RECOVERY_INTERVAL_SECONDS)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    api_runtime = runtime.initialize_api_runtime()
    instrument_sqlalchemy_engine(api_runtime.foundry.engine)
    preview_recovery = asyncio.create_task(_recover_pipeline_previews(api_runtime.foundry))
    try:
        yield
    finally:
        preview_recovery.cancel()
        with suppress(asyncio.CancelledError):
            await preview_recovery
        runtime.shutdown_api_runtime()


app = FastAPI(title="Foundry-lite API", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(ALLOWED_BROWSER_ORIGINS),
    allow_methods=["*"],
    allow_headers=["*"],
)
instrument_fastapi_app(app)


@app.middleware("http")
async def telemetry_middleware(request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
    started_at = time.perf_counter()
    request_id = request.headers.get("X-Request-ID") or f"api-{time.time_ns()}"
    request.state.request_id = request_id
    status_code = 500
    try:
        response = await call_next(request)
        status_code = response.status_code
        response.headers["X-Request-ID"] = request_id
        return response
    finally:
        record_http_request(
            request.method,
            _metrics_route_path(request),
            status_code,
            time.perf_counter() - started_at,
        )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    request_id = _request_id(request, f"api-{time.time_ns()}")
    return JSONResponse(
        status_code=422,
        content={
            "detail": {
                "code": "VALIDATION_FAILED",
                "message": "request validation failed",
                "details": {"validation_errors": _validation_errors(exc)},
                "request_id": request_id,
            }
        },
        headers={"X-Request-ID": request_id},
    )


def _cors_headers_for_request(request: Request) -> dict[str, str]:
    """CORS headers for responses that bypass CORSMiddleware (unhandled 5xx).

    ServerErrorMiddleware sits OUTSIDE CORSMiddleware, so responses built by the
    generic exception handler never pass through it; without these headers the
    browser hides the 500 body and misreports it as a network error.
    """
    origin = request.headers.get("origin")
    if origin in ALLOWED_BROWSER_ORIGINS:
        return {"Access-Control-Allow-Origin": origin, "Vary": "Origin"}
    return {}


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    request_id = _request_id(request, f"api-{time.time_ns()}")
    log_event(
        _LOGGER,
        "api.request.unhandled_exception",
        level=logging.ERROR,
        request_id=request_id,
        method=request.method,
        route=_metrics_route_path(request),
        error_type=type(exc).__name__,
        stack=_exception_stack_summary(exc),
        cleanup_failures=_cleanup_failure_summary(exc),
    )
    return JSONResponse(
        status_code=500,
        content={
            "detail": {
                "code": "INTERNAL",
                "message": "internal server error",
                "details": _unhandled_error_details(exc),
                "request_id": request_id,
            }
        },
        headers={"X-Request-ID": request_id, **_cors_headers_for_request(request)},
    )


def _unhandled_error_details(exc: Exception) -> dict[str, object]:
    evidence = runtime_operations_evidence(exc)
    return {"operationsEvidence": evidence} if evidence is not None else {}


def _cleanup_failure_summary(exc: Exception) -> list[dict[str, object]]:
    details = runtime_error_payload(exc).get("details")
    if not isinstance(details, dict):
        return []
    failures = details.get("cleanupFailures")
    if not isinstance(failures, list):
        return []
    return [dict(item) for item in failures if isinstance(item, dict)]


def _exception_stack_summary(exc: Exception) -> list[dict[str, object]]:
    frames = traceback.extract_tb(exc.__traceback__)[-8:]
    return [
        {
            "file": Path(frame.filename).name,
            "function": frame.name,
            "line": frame.lineno,
        }
        for frame in frames
    ]


def _metrics_route_path(request: Request) -> str:
    route = request.scope.get("route")
    path = getattr(route, "path", None)
    if isinstance(path, str) and path:
        return path
    return "__unmatched__"


@app.get("/healthz")
def healthz() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/readyz")
def readyz() -> JSONResponse:
    """Report process composition + metadata DB readiness without exposing config."""

    try:
        report = runtime.probe_api_readiness()
    except Exception:  # noqa: BLE001 - provider details must not cross this unauthenticated endpoint
        return JSONResponse(status_code=503, content={"status": "not_ready"})
    return JSONResponse(
        status_code=200,
        content={
            "status": "ready",
            "runtimeProfile": report.runtime_profile,
            "databaseBackend": report.database_backend,
        },
    )


@app.get("/metrics")
def metrics() -> Response:
    payload, media_type = prometheus_payload()
    return Response(content=payload, media_type=media_type)


# Routers are included in the original single-module registration order so
# path-matching precedence is unchanged.
for resource_router in (
    datasets.router,
    ontology.router,
    ontology_discovery.router,
    aip.router,
    aip_studio.router,
    aip_logic.router,
    media.router,
    objects.router,
    auth.router,
    developer_console.router,
    insights.router,
    object_sets.router,
    code_repositories.router,
    lineage_files.router,
    operations.router,
    pipelines.router,
    resources.router,
    sources.router,
    virtual_tables.router,
    connectors.router,
    explorations.router,
    workshop.router,
    workspace_navigation.router,
    sql_worksheets.router,
    transforms.router,
    actions.router,
    functions.router,
    builder_mcp.router,
    ontology_mcp.router,
    release_mcp.router,
):
    app.include_router(resource_router)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8000)
