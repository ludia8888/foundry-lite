"""Bounded SELECT preview on materialized, policy-filtered samples, with no filesystem access."""

from __future__ import annotations

import json
import re
from threading import Timer
from typing import Any

import duckdb
import pyarrow as pa
import sqlglot
from sqlglot import exp
from sqlglot.errors import SqlglotError
from sqlglot.optimizer.scope import traverse_scope

from foundry_lite.application.ports.compute_adapter import (
    SqlPreviewColumn,
    SqlPreviewPage,
    SqlPreviewPlan,
    SqlSample,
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


def _sql(plan: SqlPreviewPlan, views: dict[str, str]) -> str:
    def substitute(match: re.Match[str]) -> str:
        value = views.get(match.group(1))
        if value is None:
            raise ValidationFailed("preview SQL references an undeclared input")
        return value

    sql = INPUT_PATTERN.sub(substitute, plan.sql)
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


def _prepare(con: duckdb.DuckDBPyConnection, plan: SqlPreviewPlan) -> str:
    views = {sample.dataset_ref: f"input_{index}" for index, sample in enumerate(plan.samples)}
    sql = _sql(plan, views)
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
    return sql


def _cell(value: object) -> object:
    normalized = _json_ready(value)
    if isinstance(normalized, bytes):
        return normalized.hex()
    return normalized


def _execute(con: duckdb.DuckDBPyConnection, sql: str, limit: int) -> SqlPreviewPage:
    timer = Timer(5.0, con.interrupt)
    timer.start()
    try:
        query = con.sql(sql).limit(limit + 1)
        columns = [SqlPreviewColumn(name=n, type=str(t)) for n, t in zip(query.columns, query.types, strict=True)]
        names = [field["name"] for field in columns]
        if len(names) > _MAX_COLUMNS or len(set(names)) != len(names):
            raise ValidationFailed("choose unique names for at most 500 output columns")
        results = query.fetchall()
    finally:
        timer.cancel()
        timer.join()
    rows: list[TabularRow] = [dict(zip(names, map(_cell, row), strict=True)) for row in results[:limit]]
    page = SqlPreviewPage(columns=columns, rows=rows, hasMore=len(results) > limit)
    if len(json.dumps(page, allow_nan=False, ensure_ascii=False).encode()) > _MAX_RESULT_BYTES:
        raise ValidationFailed("preview output exceeds 4 MiB, reduce the sample size")
    return page


def preview_sql_samples(plan: SqlPreviewPlan) -> SqlPreviewPage:
    """Return a short-lived sample. DuckDB may only see registered in-memory Arrow tables."""
    if not 1 <= plan.limit <= 1000 or not 0 < len(plan.sql) <= 50_000 or len(plan.samples) > 12:
        raise ValidationFailed("invalid SQL preview size")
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
    except (duckdb.Error, pa.ArrowException, TypeError, ValueError, OverflowError) as exc:
        raise ValidationFailed("cannot evaluate this preview", details={"stage": "execute"}) from exc
