"""Types and pure projections for SQL Studio previews and permission-checked CSV downloads."""

from __future__ import annotations

import csv
import io
import json
from collections.abc import Mapping
from dataclasses import dataclass
from typing import TypedDict

from foundry_lite.application.ports.compute_adapter import SqlPreviewPage, SqlSample, SqlTableScan
from foundry_lite.application.services.resource_catalog_payloads import require_text, stable_request_hash
from foundry_lite.domain.errors import ConflictDetected, ValidationFailed


class SqlPermissions(TypedDict):
    canPreview: bool
    canQuery: bool
    canDownload: bool
    canReadWorksheets: bool
    canSaveWorksheets: bool
    maxRows: int


class PreviewInput(TypedDict):
    datasetRef: str
    versionId: str
    rowCount: int
    sampledRows: int


class DatasetSqlResult(SqlPreviewPage):
    inputs: list[PreviewInput]
    durationMs: int
    sampleRows: int | None
    outputLimit: int
    checksum: str
    canDownload: bool


class SqlCsvDownload(TypedDict):
    csv: str
    rowCount: int


@dataclass(frozen=True)
class SqlExport:
    sql: str
    versions: Mapping[str, str]
    sample_rows: int | None
    limit: int
    expected_checksum: str

    def validate(self, result: DatasetSqlResult) -> None:
        bound = {entry["datasetRef"]: entry["versionId"] for entry in result["inputs"]}
        if bound != self.versions or result["checksum"] != self.expected_checksum:
            raise ConflictDetected("SQL inputs or displayed results have changed. Run the query again.")


def download_reference(actor_user_id: str, idempotency_key: str) -> str:
    """Bind the export receipt to the requester before running the export query."""
    require_text(idempotency_key, "idempotency_key")
    if len(idempotency_key) > 200:
        raise ValidationFailed("idempotency key is too long")
    return stable_request_hash({"actor": actor_user_id, "key": idempotency_key})


def sample_info(sample: SqlSample) -> PreviewInput:
    return PreviewInput(
        datasetRef=sample.dataset_ref,
        versionId=sample.version_id,
        rowCount=sample.total_rows,
        sampledRows=len(sample.rows),
    )


def scan_info(source: SqlTableScan) -> PreviewInput:
    return PreviewInput(
        datasetRef=source.dataset_ref,
        versionId=source.version_id,
        rowCount=source.total_rows,
        sampledRows=source.total_rows,
    )


def result_checksum(
    sql: str, page: SqlPreviewPage, inputs: list[PreviewInput], sample_rows: int | None, limit: int
) -> str:
    return stable_request_hash({"sql": sql, "page": page, "inputs": inputs, "sampleRows": sample_rows, "limit": limit})


def _safe_field(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, (int, float)):
        return str(value)
    if isinstance(value, (dict, list)):
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    text = str(value)
    if text.lstrip("\u200b\ufeff \t\r\n\v\f").startswith(
        ("=", "+", "-", "@", "＝", "＋", "－", "＠")
    ) or text.startswith(("\t", "\r", "\n")):
        return "'" + text
    return text


def build_csv(result: DatasetSqlResult) -> SqlCsvDownload:
    """Use exactly the server-projected page in original order and neutralize spreadsheet formulas."""
    columns = [entry["name"] for entry in result["columns"]]
    if not columns:
        raise ValidationFailed("a SQL download requires result columns")
    rows = result["rows"][:1000]
    output = io.StringIO(newline="")
    writer = csv.writer(output, quoting=csv.QUOTE_ALL)
    writer.writerow([_safe_field(name) for name in columns])
    writer.writerows([_safe_field(row.get(name)) for name in columns] for row in rows)
    return SqlCsvDownload(csv=output.getvalue(), rowCount=len(rows))
