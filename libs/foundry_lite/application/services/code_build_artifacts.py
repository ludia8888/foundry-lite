"""Build assets are isolated from every serving version and never use a branch display name as a path."""

from __future__ import annotations

from collections.abc import Mapping
from contextlib import ExitStack
from dataclasses import dataclass
from time import monotonic

from foundry_lite.application.ports.code_repository import BuildInput, BuildOutput
from foundry_lite.application.ports.compute_adapter import ComputeAdapter, SqlTransformPlan
from foundry_lite.application.ports.dataset_storage import DatasetStorageAdapter, StoredDatasetCommit
from foundry_lite.application.primitives import StagedFileStats, _new_id, _now
from foundry_lite.application.services.code_build_plans import BoundInput, BuildStep
from foundry_lite.application.services.dataset.quality_helpers import (
    _quality_policy_status,
    _validate_dataset_check_config,
)
from foundry_lite.application.services.dataset.schema_evolution import schema_columns_by_name
from foundry_lite.domain.errors import InvariantViolation, ValidationFailed


@dataclass
class ArtifactWriter:
    """Manage per-attempt file cleanup until the caller commits the complete build."""

    storage: DatasetStorageAdapter
    compute: ComputeAdapter
    tenant_id: str
    cleanup: ExitStack

    def materialize(self, step: BuildStep, inputs: Mapping[str, BoundInput]) -> BuildOutput:
        """Execute and verify one full SQL dataset, removing staging files on every exit."""
        started = monotonic()
        dataset_id = _new_id("code_ds")
        tx = _new_id("code_tx")
        try:
            path = self.storage.staging_file(
                tenant_id=self.tenant_id, dataset_id=dataset_id, transaction_id=tx, file_name="part.parquet"
            )
            self.compute.execute_transform(
                SqlTransformPlan(
                    sql_template=step.sql,
                    target_path=path,
                    input_paths_by_ref={ref: i.paths for ref, i in inputs.items()},
                    projected_columns={ref: tuple(i.metadata["columns"]) for ref, i in inputs.items()},
                )
            )
            stats = self.compute.inspect_parquet(path, [])
            columns = schema_columns_by_name(stats.schema_json)
            checks = self._checks(step, stats, set(columns))
            stored = self._store(step, dataset_id, stats)
            return BuildOutput(
                apiName=step.api_name,
                datasetRef=step.snapshot["row"]["output_dataset_ref"],
                side=step.side,
                revision=step.snapshot["revision"],
                versionId=stored.manifest["version_id"],
                datasetId=dataset_id,
                manifestUri=stored.manifest_uri,
                contentHash=stored.content_hash,
                byteSize=stored.byte_size,
                rowCount=stats.row_count,
                columns={name: str(spec.get("type", "string")) for name, spec in columns.items()},
                inputs={ref: i.metadata["versionId"] for ref, i in inputs.items()},
                checks=checks,
                durationMs=int((monotonic() - started) * 1000),
            )
        finally:
            self.storage.delete_staging_transaction(tenant_id=self.tenant_id, dataset_id=dataset_id, transaction_id=tx)

    def _store(self, step: BuildStep, dataset_id: str, stats: StagedFileStats) -> StoredDatasetCommit:
        """Register compensation before storage promotion and confirm the checked bytes were promoted."""
        version_id = _new_id("cbv")
        self.cleanup.callback(
            self.storage.delete_committed_version,
            tenant_id=self.tenant_id,
            dataset_id=dataset_id,
            branch="code",
            version_id=version_id,
        )
        stored = self.storage.commit_staged_file(
            tenant_id=self.tenant_id,
            dataset_id=dataset_id,
            branch="code",
            version_id=version_id,
            dataset_ref=step.snapshot["row"]["output_dataset_ref"],
            schema_hash=stats.schema_hash,
            staged_file=stats.parquet_path,
            row_count=stats.row_count,
            created_at=_now(),
        )
        if stored.content_hash != stats.content_hash or stored.manifest["version_id"] != version_id:
            raise InvariantViolation("branch output differs from checked content")
        return stored

    def _checks(self, step: BuildStep, stats: StagedFileStats, columns: set[str]) -> list[dict[str, str]]:
        """Use the transform's own expectations without writing into production check history."""
        results = []
        for check in step.snapshot["row"]["checks"]:
            _validate_dataset_check_config(check)
            kind = str(check["type"])
            _check_columns(kind, check, columns)
            result = self.compute.execute_check(stats.parquet_path, stats.row_count, check)
            status = _quality_policy_status(result, check)
            if status not in {"PASS", "WARN"}:
                raise ValidationFailed("branch expectation failed", details={"check": kind})
            results.append({"type": kind, "status": status})
        return results


def _check_columns(kind: str, check: Mapping[str, object], columns: set[str]) -> None:
    """Reject unbound expectations before delegating to the compute engine."""
    if kind == "row_count_min":
        if not isinstance(check.get("min"), int):
            raise ValidationFailed("row count requires an integer minimum")
        return
    required = check.get("columns") if kind in {"not_null", "unique_tuple"} else [check.get("column")]
    if (
        not isinstance(required, list)
        or not required
        or not all(isinstance(col, str) and col in columns for col in required)
    ):
        raise ValidationFailed("branch expectation refers to a missing column", details={"check": kind})


def read_output(storage: DatasetStorageAdapter, output: BuildOutput) -> BoundInput:
    """Use only manifest-backed data. Never load a path from the incoming request."""
    uri = output["manifestUri"]
    manifest = storage.load_manifest(uri)
    if manifest["version_id"] != output["versionId"] or manifest["dataset"] != output["datasetRef"]:
        raise InvariantViolation("branch manifest mismatches its recorded output")
    if (
        len(manifest["files"]) != 1
        or manifest["files"][0]["content_hash"] != output["contentHash"]
        or manifest["files"][0]["byte_size"] != output["byteSize"]
        or manifest["branch"] != "code"
    ):
        raise InvariantViolation("branch data no longer matches its build evidence")
    files = tuple(storage.data_file_paths(uri))
    return BoundInput(
        BuildInput(versionId=output["versionId"], columns=list(output["columns"]), rowCount=output["rowCount"]), files
    )
