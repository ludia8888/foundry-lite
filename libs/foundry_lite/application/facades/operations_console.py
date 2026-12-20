"""Thin facade entrypoints for operations console workflows."""

from __future__ import annotations

from collections.abc import Mapping, Sequence

from foundry_lite.application.admin_overview import (
    AdminReadinessOverview,
    AdminTaskPlan,
    build_admin_readiness_overview,
    build_admin_task_plan,
)
from foundry_lite.application.core_retry import retry_materialization_name, retry_materialization_result
from foundry_lite.application.facades.operations_console_backup import OperationsConsoleBackupMixin
from foundry_lite.application.facades.operations_console_protocols import (
    ActionWritebackReconciler,
    BackupRestoreReporter,
    OutboxPublisher,
    PromptArtifactReader,
    PromptArtifactReadPayload,
)
from foundry_lite.application.ports import (
    ActionWritebackQueueResult,
    ActionWritebackRecoveryResult,
    DeadLetterRecordBulkRetryResult,
    DeadLetterRecordDiscardResult,
    DeadLetterRecordRetryResult,
    DeadLetterRecordRow,
    LineageEdgeRow,
    ObservabilityDetectorConfig,
    ObservabilityReport,
    ObservabilityStoredReport,
    ProductWorkflowRun,
    RuntimeRetryResult,
    RuntimeRunDetail,
    RuntimeRunQueryResult,
    RuntimeRunSnapshot,
    StoredObservabilityIncident,
)
from foundry_lite.application.ports.iceberg_maintenance import IcebergMaintenancePlan, IcebergMaintenanceRun
from foundry_lite.application.services.dataset_lineage import DatasetLineageService
from foundry_lite.application.services.dataset_lineage_payloads import LineageGraph, LineageLogic
from foundry_lite.application.services.iceberg_maintenance_service import (
    DEFAULT_FILE_COUNT_THRESHOLD,
    DEFAULT_READ_AMPLIFICATION_THRESHOLD,
    DEFAULT_RETENTION_MIN_SNAPSHOTS,
    DEFAULT_SMALL_FILE_THRESHOLD_BYTES,
    IcebergMaintenanceService,
)
from foundry_lite.application.services.lineage_file_document import LineageDocument
from foundry_lite.application.services.lineage_file_service import GraphDestination, LineageFileService
from foundry_lite.application.services.materialization_service import MaterializationService
from foundry_lite.application.services.outbox_publisher_service import OutboxPublishBatchResult
from foundry_lite.application.services.record_dlq_service import RecordDlqService
from foundry_lite.application.services.runtime_service import RuntimeService
from foundry_lite.application.services.workflow_orchestration_service import WorkflowOrchestrationService
from foundry_lite.domain.context import RequestContext
from foundry_lite.observability.tracing import trace_public_methods


@trace_public_methods
class OperationsConsole(OperationsConsoleBackupMixin):
    """Operations bounded context: run inspection, lineage, retries, and DLQ reprocessing."""

    def __init__(
        self,
        action: ActionWritebackReconciler,
        runtime: RuntimeService,
        materialization: MaterializationService,
        record_dlq: RecordDlqService,
        backup_restore: BackupRestoreReporter,
        iceberg_maintenance: IcebergMaintenanceService,
        workflow: WorkflowOrchestrationService,
        prompt_artifact: PromptArtifactReader,
        outbox_publisher: OutboxPublisher,
        dataset_lineage: DatasetLineageService,
        lineage_files: LineageFileService,
    ) -> None:
        self._action = action
        self._runtime = runtime
        self._materialization = materialization
        self._record_dlq = record_dlq
        self._backup_restore = backup_restore
        self._iceberg_maintenance = iceberg_maintenance
        self._workflow = workflow
        self._prompt_artifact = prompt_artifact
        self._outbox_publisher = outbox_publisher
        self._dataset_lineage = dataset_lineage
        self._lineage_files = lineage_files

    def create_lineage_file(
        self, destination: GraphDestination, document: LineageDocument, *, ctx: RequestContext, idempotency_key: str
    ) -> dict[str, object]:
        return self._lineage_files.create_lineage_file(destination, document, ctx=ctx, idempotency_key=idempotency_key)

    def update_lineage_file(
        self,
        rid: str,
        document: LineageDocument,
        *,
        expected_updated_at: str,
        ctx: RequestContext,
        idempotency_key: str,
    ) -> dict[str, object]:
        return self._lineage_files.update_lineage_file(
            rid, document, expected_updated_at=expected_updated_at, ctx=ctx, idempotency_key=idempotency_key
        )

    def get_lineage_file(self, rid: str, *, ctx: RequestContext) -> dict[str, object]:
        return self._lineage_files.get_lineage_file(rid, ctx=ctx)

    def lineage_graph(
        self, *, ctx: RequestContext, branch: str = "main", version_id: str | None = None
    ) -> LineageGraph:
        return self._dataset_lineage.query_lineage_graph(ctx=ctx, branch=branch, version_id=version_id)

    def lineage_logic(self, version_id: str, *, ctx: RequestContext) -> LineageLogic:
        return self._dataset_lineage.get_lineage_logic(version_id, ctx=ctx)

    def lineage(self, resource_id: str, *, ctx: RequestContext | None = None) -> list[LineageEdgeRow]:
        resolved_ctx = ctx or RequestContext()
        self._runtime._require_or_audit(resolved_ctx, "operations:read:detail", "lineage", resource_id)
        return self._runtime.lineage_for_resource(resource_id, ctx=resolved_ctx)

    def list_runs(self, *, ctx: RequestContext | None = None) -> RuntimeRunSnapshot:
        return self._runtime.list_runs(ctx=ctx)

    def record_failure_audit(
        self,
        *,
        ctx: RequestContext | None = None,
        event_type: str,
        resource_type: str,
        resource_id: str | None,
        action: str,
        exc: Exception,
        decision: str = "deny",
        before_ref: Mapping[str, object] | None = None,
        after_ref: Mapping[str, object] | None = None,
        adapter: str | None = None,
    ) -> None:
        resolved_ctx = ctx or RequestContext()
        failure_after_ref = dict(after_ref or {})
        failure_after_ref["error"] = self._runtime._error_payload(exc, resolved_ctx, adapter=adapter)
        with self._runtime.engine.begin() as conn:
            self._runtime._audit(
                conn,
                resolved_ctx,
                event_type=event_type,
                resource_type=resource_type,
                resource_id=resource_id,
                action=action,
                decision=decision,
                before_ref=before_ref,
                after_ref=failure_after_ref,
            )

    def query_runs(
        self,
        *,
        ctx: RequestContext | None = None,
        run_type: str | None = None,
        status: str | None = None,
        since: str | None = None,
        until: str | None = None,
        limit: int = 50,
        cursor: str | None = None,
    ) -> RuntimeRunQueryResult:
        return self._runtime.query_runs(
            ctx=ctx,
            run_type=run_type,
            status=status,
            since=since,
            until=until,
            limit=limit,
            cursor=cursor,
        )

    def observability_report(
        self,
        *,
        ctx: RequestContext | None = None,
        configs: list[ObservabilityDetectorConfig] | None = None,
        previous_incidents: Sequence[Mapping[str, object]] | None = None,
        observed_at: str | None = None,
    ) -> ObservabilityReport:
        return self._runtime.observability_report(
            ctx=ctx,
            configs=configs or [],
            previous_incidents=previous_incidents or [],
            observed_at=observed_at,
        )

    def record_observability_report(
        self,
        *,
        ctx: RequestContext | None = None,
        configs: list[ObservabilityDetectorConfig] | None = None,
        observed_at: str | None = None,
    ) -> ObservabilityStoredReport:
        return self._runtime.record_observability_report(ctx=ctx, configs=configs or [], observed_at=observed_at)

    def list_observability_incidents(
        self,
        *,
        ctx: RequestContext | None = None,
        status: str | None = None,
        limit: int = 50,
    ) -> list[StoredObservabilityIncident]:
        return self._runtime.list_observability_incidents(ctx=ctx, status=status, limit=limit)

    def acknowledge_observability_incident(
        self,
        incident_id: str,
        *,
        ctx: RequestContext | None = None,
    ) -> StoredObservabilityIncident:
        return self._runtime.acknowledge_observability_incident(incident_id, ctx=ctx)

    def resolve_observability_incident(
        self,
        incident_id: str,
        *,
        ctx: RequestContext | None = None,
        reason: str | None = None,
    ) -> StoredObservabilityIncident:
        return self._runtime.resolve_observability_incident(incident_id, ctx=ctx, reason=reason)

    def run_detail(self, run_type: str, run_id: str, *, ctx: RequestContext | None = None) -> RuntimeRunDetail:
        return self._runtime.run_detail(run_type, run_id, ctx=ctx)

    def read_prompt_artifact(
        self, run_id: str, artifact_id: str, *, ctx: RequestContext | None = None
    ) -> PromptArtifactReadPayload:
        resolved_ctx = ctx or RequestContext()
        return self._prompt_artifact.read_prompt_artifact(resolved_ctx, artifact_id=artifact_id, ai_run_id=run_id)

    def publish_pending_outbox(
        self,
        *,
        ctx: RequestContext | None = None,
        stream_name: str = "foundry-lite-outbox",
        limit: int = 100,
    ) -> OutboxPublishBatchResult:
        return self._outbox_publisher.publish_pending_outbox(ctx=ctx, stream_name=stream_name, limit=limit)

    def admin_readiness_overview(self, *, ctx: RequestContext | None = None) -> AdminReadinessOverview:
        resolved_ctx = ctx or RequestContext()
        self._runtime._require_or_audit(resolved_ctx, "operations:read:detail", "admin", "overview")
        return build_admin_readiness_overview()

    def admin_task_plan(self, *, ctx: RequestContext | None = None) -> AdminTaskPlan:
        resolved_ctx = ctx or RequestContext()
        self._runtime._require_or_audit(resolved_ctx, "operations:read:detail", "admin", "task-plan")
        return build_admin_task_plan()

    def list_dead_letter_records(
        self,
        *,
        ctx: RequestContext | None = None,
        status: str | None = None,
    ) -> list[DeadLetterRecordRow]:
        return self._record_dlq.list_dead_letter_records(ctx=ctx, status=status)

    def dead_letter_record(self, record_id: str, *, ctx: RequestContext | None = None) -> DeadLetterRecordRow:
        return self._record_dlq.dead_letter_record(record_id, ctx=ctx)

    def retry_dead_letter_record(
        self,
        record_id: str,
        *,
        idempotency_key: str,
        ctx: RequestContext | None = None,
    ) -> DeadLetterRecordRetryResult:
        return self._record_dlq.retry_dead_letter_record(record_id, idempotency_key=idempotency_key, ctx=ctx)

    def bulk_retry_dead_letter_records(
        self,
        record_ids: list[str],
        *,
        idempotency_key: str,
        ctx: RequestContext | None = None,
    ) -> DeadLetterRecordBulkRetryResult:
        return self._record_dlq.bulk_retry_dead_letter_records(
            record_ids,
            idempotency_key=idempotency_key,
            ctx=ctx,
        )

    def discard_dead_letter_record(
        self,
        record_id: str,
        *,
        ctx: RequestContext | None = None,
    ) -> DeadLetterRecordDiscardResult:
        return self._record_dlq.discard_dead_letter_record(record_id, ctx=ctx)

    def plan_iceberg_maintenance(
        self,
        dataset_ref: str,
        *,
        ctx: RequestContext | None = None,
        branch: str = "main",
        small_file_threshold_bytes: int | None = None,
        file_count_threshold: int | None = None,
        read_amplification_threshold: float | None = None,
        retention_min_snapshots: int | None = None,
    ) -> IcebergMaintenancePlan:
        return self._iceberg_maintenance.plan_iceberg_maintenance(
            dataset_ref,
            ctx=ctx,
            branch=branch,
            small_file_threshold_bytes=_default_int(small_file_threshold_bytes, DEFAULT_SMALL_FILE_THRESHOLD_BYTES),
            file_count_threshold=_default_int(file_count_threshold, DEFAULT_FILE_COUNT_THRESHOLD),
            read_amplification_threshold=_default_float(
                read_amplification_threshold,
                DEFAULT_READ_AMPLIFICATION_THRESHOLD,
            ),
            retention_min_snapshots=_default_int(retention_min_snapshots, DEFAULT_RETENTION_MIN_SNAPSHOTS),
        )

    def run_iceberg_maintenance(
        self,
        dataset_ref: str,
        *,
        ctx: RequestContext | None = None,
        branch: str = "main",
        small_file_threshold_bytes: int | None = None,
        file_count_threshold: int | None = None,
        read_amplification_threshold: float | None = None,
        retention_min_snapshots: int | None = None,
    ) -> IcebergMaintenanceRun:
        return self._iceberg_maintenance.run_iceberg_maintenance(
            dataset_ref,
            ctx=ctx,
            branch=branch,
            small_file_threshold_bytes=_default_int(small_file_threshold_bytes, DEFAULT_SMALL_FILE_THRESHOLD_BYTES),
            file_count_threshold=_default_int(file_count_threshold, DEFAULT_FILE_COUNT_THRESHOLD),
            read_amplification_threshold=_default_float(
                read_amplification_threshold,
                DEFAULT_READ_AMPLIFICATION_THRESHOLD,
            ),
            retention_min_snapshots=_default_int(retention_min_snapshots, DEFAULT_RETENTION_MIN_SNAPSHOTS),
        )

    def start_connector_sync_workflow(
        self,
        dataset_ref: str,
        *,
        connector_name: str,
        resource_name: str,
        idempotency_key: str,
        ctx: RequestContext | None = None,
        sync_name: str | None = None,
    ) -> ProductWorkflowRun:
        return self._workflow.start_connector_sync_workflow(
            dataset_ref,
            connector_name=connector_name,
            resource_name=resource_name,
            idempotency_key=idempotency_key,
            ctx=ctx,
            sync_name=sync_name,
        )

    def start_media_processing_workflow(
        self,
        *,
        media_item_version_id: str,
        processor_spec: Mapping[str, object],
        idempotency_key: str,
        ctx: RequestContext | None = None,
    ) -> ProductWorkflowRun:
        return self._workflow.start_media_processing_workflow(
            media_item_version_id=media_item_version_id,
            processor_spec=processor_spec,
            idempotency_key=idempotency_key,
            ctx=ctx,
        )

    def product_workflow_run(
        self,
        workflow_run_id: str,
        *,
        ctx: RequestContext | None = None,
    ) -> ProductWorkflowRun:
        return self._workflow.product_workflow_run(workflow_run_id, ctx=ctx)

    def cancel_product_workflow(
        self,
        workflow_run_id: str,
        *,
        reason: str | None = None,
        ctx: RequestContext | None = None,
    ) -> ProductWorkflowRun:
        return self._workflow.cancel_product_workflow(workflow_run_id, reason=reason, ctx=ctx)

    def reconcile_action_writeback(
        self,
        writeback_id: str,
        *,
        remote_status: str | None = None,
        remote_resource_id: str | None = None,
        external_writeback_uri: str | None = None,
        ctx: RequestContext | None = None,
    ) -> Mapping[str, object]:
        return self._action.reconcile_action_writeback(
            writeback_id,
            remote_status=remote_status,
            remote_resource_id=remote_resource_id,
            external_writeback_uri=external_writeback_uri,
            ctx=ctx,
        )

    def list_unresolved_action_writebacks(
        self,
        *,
        status: str | None = None,
        limit: int = 50,
        ctx: RequestContext | None = None,
    ) -> ActionWritebackQueueResult:
        return self._action.list_unresolved_action_writebacks(status=status, limit=limit, ctx=ctx)

    def recover_action_writebacks(
        self,
        *,
        limit: int = 50,
        ctx: RequestContext | None = None,
    ) -> ActionWritebackRecoveryResult:
        return self._action.recover_action_writebacks(limit=limit, ctx=ctx)

    def approve_action_writeback_recovery(
        self,
        writeback_id: str,
        *,
        approval_id: str,
        reason: str,
        external_writeback_uri: str | None = None,
        ctx: RequestContext | None = None,
    ) -> Mapping[str, object]:
        return self._action.approve_action_writeback_recovery(
            writeback_id,
            approval_id=approval_id,
            reason=reason,
            external_writeback_uri=external_writeback_uri,
            ctx=ctx,
        )

    def retry_dead_letter_event(self, event_id: str, *, ctx: RequestContext | None = None) -> RuntimeRetryResult:
        ctx = ctx or RequestContext()
        plan = self._runtime.dead_letter_event_retry_plan(event_id, ctx=ctx)
        materialization_name = retry_materialization_name(plan)
        materialization_result = None
        if materialization_name is not None:
            commit = self._materialization.materialize(materialization_name, ctx=ctx)
            materialization_result = retry_materialization_result(materialization_name, commit)
        result = self._runtime.retry_dead_letter_event(event_id, ctx=ctx)
        if materialization_result is not None:
            result["materializationResult"] = materialization_result
        return result


def _default_int(value: int | None, default: int) -> int:
    return default if value is None else value


def _default_float(value: float | None, default: float) -> float:
    return default if value is None else value
