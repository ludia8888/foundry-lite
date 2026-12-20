"""Compare all executable fields in one SQL definition, without including storage paths."""

from __future__ import annotations

from hashlib import sha256

from foundry_lite.application.ports.transform_repository import TransformRow, TransformRunRow
from foundry_lite.application.ports.transform_source_store import TransformSourceRead, TransformSourceStore
from foundry_lite.application.primitives import _json_hash
from foundry_lite.domain.errors import ConflictDetected, ValidationFailed


def sql_revision(row: TransformRow, sql: str) -> str:
    return _json_hash(
        {
            "id": row["id"],
            "apiName": row["api_name"],
            "language": row["language"],
            "sql": sql,
            "inputs": row["inputs"],
            "output": row["output_dataset_ref"],
            "mode": row["mode"],
            "checks": row["checks"],
        }
    )


def read_sql(row: TransformRow, store: TransformSourceStore) -> str:
    if row["language"] != "sql":
        raise ValidationFailed("only SQL definitions are available in the SQL editor")
    source = store.read_source(TransformSourceRead(row["entrypoint"]))
    if source.byte_size > 1_000_000:
        raise ValidationFailed("SQL file exceeds the editor size limit")
    return source.source_code


def require_revision(
    row: TransformRow | None,
    expected: str | None,
    store: TransformSourceStore,
) -> None:
    """Check once before staging, and again under the database lock immediately before writing."""
    if expected is None:
        return
    if row is None and expected == "absent":
        return
    if (
        row
        and row["language"] == "sql"
        and expected != "absent"
        and sql_revision(row, read_sql(row, store)) == expected
    ):
        return
    raise ConflictDetected("the SQL definition has changed, reopen it or save a new file")


def verified_sql(run: TransformRunRow) -> str | None:
    snapshot = run["definition_snapshot"] or {}
    sql = snapshot.get("sql_template")
    if not isinstance(sql, str) or snapshot.get("language") != "sql" or not snapshot.get("api_name"):
        return None
    return sql if sha256(sql.encode()).hexdigest() == snapshot.get("sql_template_sha256") else None
