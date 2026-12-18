"""Bounded SELECT on projected Arrow inputs. The SQL engine itself has no filesystem access."""

from __future__ import annotations

import json
import re
from pathlib import Path
from threading import Timer
from typing import Any

import duckdb
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.parquet as pq
import sqlglot
from sqlglot import exp
from sqlglot.errors import SqlglotError
from sqlglot.optimizer.scope import traverse_scope

from foundry_lite.application.ports.compute_adapter import (
    InputFilePaths,
    SqlPreviewColumn,
    SqlPreviewPage,
    SqlPreviewPlan,
    SqlSample,
    SqlTableScan,
    SqlTransformPlan,
    TabularRow,
)
from foundry_lite.application.primitives import INPUT_PATTERN, _json_ready
from foundry_lite.domain.errors import ValidationFailed

_ALLOWED_FUNCTIONS = frozenset(
    """
    ABS AVG CAST CEIL COALESCE CONCAT CONCAT_WS COUNT COUNT_IF DATE DATE_ADD DATE_DIFF DATE_SUB
    DATE_TRUNC DENSE_RANK EXTRACT FIRST FIRST_VALUE FLOOR GREATEST IF CASE LAG LAST LAST_VALUE
    LEAD LEAST LEFT LENGTH LOWER MAX MEDIAN MIN MONTH NULLIF PERCENT_RANK RANK REPLACE RIGHT
    ROUND ROW_NUMBER SIGN SPLIT_PART STDDEV STDDEV_POP STDDEV_SAMP STR_TO_TIME SUBSTRING SUM
    TIME_TO_STR TIMESTAMP_TRUNC TRIM TRY_CAST UPPER VARIANCE YEAR DAY DAY_OF_MONTH
""".split()
)
_MAX_SAMPLE_BYTES = 16 * 1024 * 1024
_MAX_RESULT_BYTES = 4 * 1024 * 1024
_MAX_COLUMNS = 500
_DB_CONFIG: dict[str, Any] = {
    "enable_external_access": False,
    "python_enable_replacements": False,
    "threads": 1,
    "memory_limit": "192MB",
    "max_temp_directory_size": "0B",
    "autoload_known_extensions": False,
    "autoinstall_known_extensions": False,
}


def _check_tree(sql: str, views: set[str]) -> None:
    expressions = [x for x in sqlglot.parse(sql, read="duckdb") if x and not isinstance(x, exp.Semicolon)]
    if len(expressions) != 1 or not isinstance(expressions[0], (exp.Select, exp.Union)):
        raise ValidationFailed("preview requires exactly one SELECT query")
    tree = expressions[0]
    _check_operators(tree)
    _check_sources(tree, views)


def _check_operators(tree: exp.Select | exp.Union) -> None:
    if any(with_clause.args.get("recursive") for with_clause in tree.find_all(exp.With)):
        raise ValidationFailed("recursive CTEs are unavailable in preview")
    if tree.find(exp.Into, exp.Pivot, exp.Lateral, exp.Unnest, exp.Array, exp.Lambda):
        raise ValidationFailed("unsupported preview operation")
    for function in tree.find_all(exp.Func):
        if function.sql_name() not in _ALLOWED_FUNCTIONS:
            raise ValidationFailed("unsupported preview function", details={"function": function.sql_name()})


def _check_sources(tree: exp.Select | exp.Union, views: set[str]) -> None:
    for scope in traverse_scope(tree):
        for _, source in scope.selected_sources.values():
            if isinstance(source, exp.Table):
                _check_table(source, views)


def _check_table(table: exp.Table, views: set[str]) -> None:
    if table.db or table.catalog or not isinstance(table.this, exp.Identifier) or table.name not in views:
        raise ValidationFailed("preview can only read declared input datasets")


def _sql(template: str, views: dict[str, str]) -> str:
    def substitute(match: re.Match[str]) -> str:
        value = views.get(match.group(1))
        if value is None:
            raise ValidationFailed("preview SQL references an undeclared input")
        return value

    sql = INPUT_PATTERN.sub(substitute, template)
    _check_tree(sql, set(views.values()))
    return sql


def _arrow(sample: SqlSample) -> pa.Table:
    # Rows have already passed column projection and masking. Never re-open a backing parquet file here.
    if not sample.columns or len(sample.columns) > _MAX_COLUMNS:
        raise ValidationFailed("preview requires between 1 and 500 visible input columns")
    arrays: dict[str, pa.Array] = {}
    for name, kind in sample.columns.items():
        values = [row.get(name) for row in sample.rows]
        empty_type = {
            "integer": pa.int64(),
            "long": pa.int64(),
            "double": pa.float64(),
            "float": pa.float64(),
            "number": pa.float64(),
            "boolean": pa.bool_(),
        }.get(kind, pa.string())
        arrays[name] = pa.array(values, type=None if any(v is not None for v in values) else empty_type)
    return pa.table(arrays)


def _register_scan(con: duckdb.DuckDBPyConnection, name: str, source: SqlTableScan) -> None:
    """The SQL binder only sees Arrow's projected schema, never a raw dataset or path."""
    columns = source.columns
    if not source.paths or not 1 <= len(columns) <= _MAX_COLUMNS:
        raise ValidationFailed("SQL requires a committed input with 1 to 500 visible columns")
    if len({key.casefold() for key in columns}) != len(columns) or not set(source.replacements).issubset(columns):
        raise ValidationFailed("ambiguous input columns or invalid projection")
    files = [str(path) for path in source.paths]
    schema = pa.unify_schemas([pq.read_schema(path) for path in files], promote_options="permissive")
    data = ds.dataset(files, format="parquet", schema=schema)
    fields = {
        column: pc.scalar(source.replacements[column]) if column in source.replacements else pc.field(column)
        for column in columns
    }
    scan = data.scanner(columns=fields, use_threads=False, batch_size=8192, batch_readahead=1, fragment_readahead=1)
    con.register(name, scan)


def _prepare(con: duckdb.DuckDBPyConnection, plan: SqlPreviewPlan) -> str:
    sources = [sample.dataset_ref for sample in plan.samples] + [scan.dataset_ref for scan in plan.scans]
    if len(sources) != len(set(sources)):
        raise ValidationFailed("ambiguous SQL inputs")
    views = {ref: f"input_{index}" for index, ref in enumerate(sources)}
    sql = _sql(plan.sql, views)
    statements = con.extract_statements(sql)
    if len(statements) != 1 or statements[0].type != duckdb.StatementType.SELECT:
        raise ValidationFailed("preview requires exactly one SELECT query")
    size = 0
    for sample in plan.samples:
        table = _arrow(sample)
        size += table.nbytes
        if size > _MAX_SAMPLE_BYTES:
            raise ValidationFailed("input sample exceeds 16 MiB, reduce the sample size")
        con.register(views[sample.dataset_ref], table)
    for source in plan.scans:
        _register_scan(con, views[source.dataset_ref], source)
    return sql


def execute_projected_sql(plan: SqlTransformPlan) -> None:
    """Stream a complete, explicitly projected version to a private staging path."""
    if plan.projected_columns is None or set(plan.projected_columns) != set(plan.input_paths_by_ref):
        raise ValidationFailed("every build input needs its authorized columns")
    if len(plan.input_paths_by_ref) > 12 or not 0 < len(plan.sql_template) <= 50_000:
        raise ValidationFailed("invalid SQL build size")
    try:
        with duckdb.connect(config={**_DB_CONFIG, "memory_limit": "384MB"}) as con:
            views = {ref: f"input_{i}" for i, ref in enumerate(plan.input_paths_by_ref)}
            sql = _sql(plan.sql_template, views)
            statements = con.extract_statements(sql)
            if len(statements) != 1 or statements[0].type != duckdb.StatementType.SELECT:
                raise ValidationFailed("a build requires a single SELECT query")
            for ref, paths in plan.input_paths_by_ref.items():
                _register_projection(con, views[ref], paths, plan.projected_columns[ref])
            _write_projected(con, sql, plan.target_path)
    except (SqlglotError, duckdb.Error, pa.ArrowException, RecursionError, ValueError, OverflowError, TypeError) as exc:
        raise ValidationFailed("could not build this SQL definition", details={"stage": "execute"}) from exc


def _register_projection(
    con: duckdb.DuckDBPyConnection, view: str, paths: InputFilePaths, columns: tuple[str, ...]
) -> None:
    if not columns or len(columns) > _MAX_COLUMNS:
        raise ValidationFailed("invalid projected SQL input")
    files = [str(paths)] if isinstance(paths, Path) else [str(p) for p in paths]
    source = ds.dataset(files, format="parquet")
    con.register(view, source.scanner(columns=list(columns), use_threads=False, batch_size=8192))


def _write_projected(con: duckdb.DuckDBPyConnection, sql: str, path: Path) -> None:
    """Only PyArrow can write the final file. The SQL engine has no external access."""
    timer = Timer(60, con.interrupt)
    timer.start()
    try:
        query = con.sql(sql)
        names = query.columns
        if not names or len(names) > _MAX_COLUMNS or len({n.casefold() for n in names}) != len(names):
            raise ValidationFailed("choose unique names for at most 500 output columns")
        path.parent.mkdir(parents=True, exist_ok=True)
        with query.to_arrow_reader(8192) as reader, pq.ParquetWriter(path, reader.schema) as writer:
            size = 0
            for batch in reader:
                size += batch.nbytes
                if size > 512 * 1024 * 1024:
                    raise ValidationFailed("branch output exceeds 512 MiB")
                writer.write_batch(batch)
    finally:
        timer.cancel()
        timer.join()


def _cell(value: object) -> object:
    normalized = _json_ready(value)
    if isinstance(normalized, bytes):
        return normalized.hex()
    return normalized


def _result_rows(query: duckdb.DuckDBPyRelation, columns: list[SqlPreviewColumn], limit: int) -> SqlPreviewPage:
    """Bound memory while collecting a result. Only the extra row decides truncation."""
    names = [field["name"] for field in columns]
    size = len(json.dumps(columns, ensure_ascii=False).encode()) + 64
    rows: list[TabularRow] = []
    while batch := query.fetchmany(128):
        for record in batch:
            if len(rows) == limit:
                return SqlPreviewPage(columns=columns, rows=rows, hasMore=True)
            row = dict(zip(names, map(_cell, record), strict=True))
            size += len(json.dumps(row, allow_nan=False, ensure_ascii=False).encode()) + 2
            if size > _MAX_RESULT_BYTES:
                raise ValidationFailed("preview output exceeds 4 MiB, reduce the result size")
            rows.append(row)
    return SqlPreviewPage(columns=columns, rows=rows, hasMore=False)


def _execute(con: duckdb.DuckDBPyConnection, sql: str, limit: int) -> SqlPreviewPage:
    timer = Timer(5.0, con.interrupt)
    timer.start()
    try:
        query = con.sql(sql).limit(limit + 1)
        columns = [SqlPreviewColumn(name=n, type=str(t)) for n, t in zip(query.columns, query.types, strict=True)]
        names = [field["name"] for field in columns]
        if len(names) > _MAX_COLUMNS or len(set(names)) != len(names):
            raise ValidationFailed("choose unique names for at most 500 output columns")
        return _result_rows(query, columns, limit)
    finally:
        timer.cancel()
        timer.join()


def _validate_preview_plan(plan: SqlPreviewPlan) -> None:
    maximum = 10_000 if plan.is_studio else 1000
    if plan.scans and (plan.samples or not plan.is_studio):
        raise ValidationFailed("full inputs are restricted to SQL Studio queries")
    if not 1 <= plan.limit <= maximum or not 0 < len(plan.sql) <= 50_000 or len(plan.samples) + len(plan.scans) > 12:
        raise ValidationFailed("invalid SQL preview size")


def preview_sql_samples(plan: SqlPreviewPlan) -> SqlPreviewPage:
    """Apply the output limit after the statement over the authorized input."""
    _validate_preview_plan(plan)
    try:
        with duckdb.connect(config=_DB_CONFIG) as con:
            sql = _prepare(con, plan)
            return _execute(con, sql, plan.limit)
    except (SqlglotError, duckdb.ParserException, RecursionError) as exc:
        raise ValidationFailed("check the SQL syntax", details={"stage": "parse"}) from exc
    except (duckdb.BinderException, duckdb.CatalogException) as exc:
        raise ValidationFailed("check input names, column names and types", details={"stage": "bind"}) from exc
    except (duckdb.InterruptException, duckdb.OutOfMemoryException) as exc:
        raise ValidationFailed("preview resource limit reached, reduce the sample", details={"stage": "limit"}) from exc
    except (duckdb.Error, pa.ArrowException, OSError, TypeError, ValueError, OverflowError) as exc:
        raise ValidationFailed("cannot evaluate this preview", details={"stage": "execute"}) from exc
