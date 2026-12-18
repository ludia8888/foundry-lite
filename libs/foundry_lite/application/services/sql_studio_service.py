"""Execute SQL Studio SELECTs on committed versions and record authorized exports."""

from __future__ import annotations

from collections.abc import Mapping
from time import monotonic

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.compute_adapter import SqlPreviewPlan, SqlTableScan
from foundry_lite.application.primitives import INPUT_PATTERN
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.dataset.registry import DatasetRegistryService
from foundry_lite.application.services.dataset.serving_projection import serving_fieldnames
from foundry_lite.application.services.dataset.transactions import DatasetTransactionService
from foundry_lite.application.services.resource_catalog_commands import execute_once
from foundry_lite.application.services.resource_catalog_payloads import require_text, stable_request_hash
from foundry_lite.application.services.resource_catalog_service import ResourceCatalogService
from foundry_lite.application.services.runtime_service import RuntimeService
from foundry_lite.application.services.sql_studio_results import (
    DatasetSqlResult,
    PreviewInput,
    SqlCsvDownload,
    SqlExport,
    SqlPermissions,
    build_csv,
    result_checksum,
    sample_info,
    scan_info,
)
from foundry_lite.application.services.transform_workspace_service import TransformWorkspaceService
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, NotFound, PermissionDenied, ValidationFailed


class SqlStudioService(CoreService):
    required_dependencies = ("engine", "policy", "compute_adapter", "sql_worksheet_repository")
    required_collaborators = (
        "dataset_registry_service",
        "dataset_transaction_service",
        "runtime_service",
        "resource_catalog_service",
        "transform_workspace_service",
    )
    dataset_registry_service: DatasetRegistryService
    dataset_transaction_service: DatasetTransactionService
    transform_workspace_service: TransformWorkspaceService
    runtime_service: RuntimeService
    resource_catalog_service: ResourceCatalogService

    def sql_permissions(self, *, ctx: RequestContext) -> SqlPermissions:
        if ctx.application_id is not None or not ctx.actor_user_id.strip():
            raise PermissionDenied("SQL Studio requires a user")
        can_read = self.policy.decide(ctx, "dataset:read").allowed
        query = can_read and self.policy.decide(ctx, "sql:query").allowed
        preview = query or (can_read and self.policy.decide(ctx, "sql:preview").allowed)
        worksheets = self.policy.decide(ctx, "sql:worksheet:read").allowed
        return SqlPermissions(
            canPreview=preview,
            canQuery=query,
            canDownload=preview and self.policy.decide(ctx, "sql:download").allowed,
            canReadWorksheets=worksheets,
            canSaveWorksheets=worksheets and self.policy.decide(ctx, "sql:worksheet:write").allowed,
            maxRows=10_000 if query else (1000 if preview else 0),
        )

    def query_datasets(
        self,
        sql: str,
        *,
        ctx: RequestContext,
        sample_rows: int | None = None,
        limit: int = 1000,
        versions: Mapping[str, str] | None = None,
    ) -> DatasetSqlResult:
        """Query authorized committed inputs. Sampling is an explicit choice, distinct from output limits."""
        rights = self.sql_permissions(ctx=ctx)
        if not rights["canPreview"] or (limit > 1000 and not rights["canQuery"]):
            raise PermissionDenied("SQL preview permission or extended query access required")
        if not 1 <= limit <= rights["maxRows"] or (sample_rows is not None and not 1 <= sample_rows <= 1000):
            raise ValidationFailed("invalid SQL sample size or result limit")
        started = monotonic()
        template = self.compute_adapter.prepare_dataset_query(sql)
        refs = sorted(set(INPUT_PATTERN.findall(template)))
        used = {ref: version for ref, version in (versions or {}).items() if ref in refs}
        plan, inputs = self._query_plan(ctx, template, refs, used, sample_rows, limit)
        page = self.compute_adapter.preview_sql_samples(plan)
        page["rows"] = self.policy.mask_columns(ctx, page["rows"])
        return DatasetSqlResult(
            columns=page["columns"],
            rows=page["rows"],
            hasMore=page["hasMore"],
            inputs=inputs,
            durationMs=round((monotonic() - started) * 1000),
            sampleRows=sample_rows,
            outputLimit=limit,
            canDownload=rights["canDownload"],
            checksum=result_checksum(sql, page, inputs, sample_rows, limit),
        )

    def _query_plan(
        self,
        ctx: RequestContext,
        template: str,
        refs: list[str],
        versions: Mapping[str, str],
        sample_rows: int | None,
        limit: int,
    ) -> tuple[SqlPreviewPlan, list[PreviewInput]]:
        if sample_rows is not None:
            samples = tuple(
                self.transform_workspace_service._sample(ctx, ref, sample_rows, versions.get(ref)) for ref in refs
            )
            return SqlPreviewPlan(template, samples, limit, is_studio=True), [sample_info(item) for item in samples]
        scans = tuple(self._scan(ctx, ref, versions.get(ref)) for ref in refs)
        return SqlPreviewPlan(template, (), limit, scans, is_studio=True), [scan_info(item) for item in scans]

    def _scan(self, ctx: RequestContext, ref: str, version_id: str | None) -> SqlTableScan:
        registry = self.dataset_registry_service
        selected, metadata = registry.get_serving_version(ref, ctx=ctx, version_id=version_id)
        if not selected:
            raise NotFound("SQL input has no committed version", details={"dataset_ref": ref})
        info = registry.inspect_dataset(ref, ctx=ctx, version=selected["id"])
        visible = serving_fieldnames(metadata.get("servingColumns"), info["schema"].get("columns"))
        probe: dict[str, object] = {column: None for column in visible}
        placeholder = self.policy.mask_columns(ctx, [probe])[0]
        replacements = {name: str(value) for name, value in placeholder.items() if value is not None}
        paths = tuple(self.dataset_transaction_service._version_file_paths(selected))
        return SqlTableScan(ref, selected["id"], info["version"]["row_count"], paths, visible, replacements)

    def download_sql_preview(self, request: SqlExport, *, ctx: RequestContext, idempotency_key: str) -> SqlCsvDownload:
        self.policy.require(ctx, "sql:download")
        require_text(idempotency_key, "idempotency_key")
        if len(idempotency_key) > 200:
            raise ValidationFailed("idempotency key is too long")
        result = self.query_datasets(
            request.sql, ctx=ctx, sample_rows=request.sample_rows, limit=request.limit, versions=request.versions
        )
        request.validate(result)
        download = build_csv(result)
        proof: dict[str, object] = {
            "resultHash": result["checksum"],
            "rows": download["rowCount"],
            "inputs": len(result["inputs"]),
        }
        with self.engine.begin() as conn:
            self.sql_worksheet_repository.lock_write(
                transaction=conn, tenant_id=ctx.tenant_id, key="download/" + idempotency_key, worksheet_id=None
            )
            execute_once(
                self.resource_catalog_service,
                conn,
                ctx,
                "sql.preview.download",
                idempotency_key,
                proof,
                lambda db, actor, _now: self._download_proof(db, actor, proof, idempotency_key),
            )
        return download

    def _download_proof(
        self, conn: TransactionContext, ctx: RequestContext, proof: dict[str, object], key: str
    ) -> dict[str, object]:
        event = "sql.preview.downloaded"
        reference = stable_request_hash({"actor": ctx.actor_user_id, "key": key})
        self.runtime_service._audit(
            conn,
            ctx,
            event_type=event,
            resource_type="sql_preview",
            resource_id=reference,
            action="download",
            policy_decision={"permission": "sql:download"},
            after_ref=proof,
            correlation_id=ctx.request_id,
        )
        recorded = self.runtime_service._outbox(
            conn,
            ctx,
            event,
            "sql_preview",
            reference,
            proof,
            idempotency_key="sql-download:" + reference,
            correlation_id=ctx.request_id,
        )
        if recorded is None:
            raise ConflictDetected("the download could not be recorded. Retry the same request.")
        return proof
