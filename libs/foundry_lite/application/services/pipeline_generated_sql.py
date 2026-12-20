"""Safe SQL generation for built-in tabular Pipeline Builder operations."""

from __future__ import annotations

import re
from collections.abc import Mapping

from foundry_lite.application.primitives import SQL_IDENTIFIER_PATTERN, _sql_identifier, _sql_literal
from foundry_lite.application.services.pipeline_conditions import row_predicate
from foundry_lite.application.services.pipeline_join_options import join_options
from foundry_lite.domain.errors import ValidationFailed

SAFE_CAST_TYPE_PATTERN = re.compile(r"^[A-Z][A-Z0-9_]*(\([0-9]+(,[0-9]+)?\))?$")


def _generated_sql(node_type: str, data: Mapping[str, object], inputs: Mapping[str, str]) -> str:
    refs = list(inputs.values())
    if node_type == "filter":
        return _filter_sql(data, refs, include_matches=data.get("splitPort") != "false")
    if node_type == "join":
        return _join_sql(data, refs)
    if node_type == "union":
        return _union_sql(refs)
    if node_type == "select_cast":
        return _select_cast_sql(data, refs)
    if node_type == "output_dataset":
        return _output_dataset_sql(data, refs)
    raise ValidationFailed("unsupported generated SQL node", details={"node_type": node_type})


def _filter_sql(data: Mapping[str, object], refs: list[str], *, include_matches: bool) -> str:
    if len(refs) != 1:
        raise ValidationFailed("filter node requires exactly one input", details={"input_count": len(refs)})
    predicate = row_predicate(data).sql(include_matches=include_matches)
    return f"SELECT * FROM {_input_macro(refs[0])} WHERE {predicate}"  # nosec B608


def _join_sql(data: Mapping[str, object], refs: list[str]) -> str:
    if len(refs) != 2:
        raise ValidationFailed("join node requires exactly two inputs", details={"input_count": len(refs)})
    options = join_options(data)
    join_type = _join_type(str(data.get("joinType") or "inner"))
    left_input = _input_macro(refs[0])
    right_input = _input_macro(refs[1])
    return (
        # A subquery makes DuckDB assign unique names before Arrow/Parquet serialization.
        f"SELECT * FROM (SELECT {options.projection_sql()} FROM {left_input} AS left_input "  # nosec B608
        f"{join_type} JOIN {right_input} AS right_input "
        f"ON {options.predicate_sql()}) AS joined"
    )


def _union_sql(refs: list[str]) -> str:
    if len(refs) < 2:
        raise ValidationFailed("union node requires at least two inputs", details={"input_count": len(refs)})
    return " UNION ALL ".join(f"SELECT * FROM {_input_macro(ref)}" for ref in refs)  # nosec B608


def _select_cast_sql(data: Mapping[str, object], refs: list[str]) -> str:
    if len(refs) != 1:
        raise ValidationFailed("select_cast node requires exactly one input", details={"input_count": len(refs)})
    columns = data.get("columns")
    if not isinstance(columns, list) or not columns:
        raise ValidationFailed("select_cast node requires columns", details={"nodeType": "select_cast"})
    expressions = [_cast_expression(column) for column in columns if isinstance(column, dict)]
    return f"SELECT {', '.join(expressions)} FROM {_input_macro(refs[0])}"  # nosec B608


def _output_dataset_sql(data: Mapping[str, object], refs: list[str]) -> str:
    if len(refs) != 1:
        raise ValidationFailed("output_dataset node requires exactly one input")
    contract = data.get("outputContract")
    columns = contract.get("columns") if isinstance(contract, Mapping) else None
    if not isinstance(columns, list) or not columns:
        return f"SELECT * FROM {_input_macro(refs[0])}"  # nosec B608
    fieldnames = [_safe_column(str(column.get("name") or "")) for column in columns if isinstance(column, Mapping)]
    if len(fieldnames) != len(columns):
        raise ValidationFailed("output_dataset contract columns are invalid")
    return f"SELECT {', '.join(fieldnames)} FROM {_input_macro(refs[0])}"  # nosec B608


def _cast_expression(column: Mapping[str, object]) -> str:
    source = _safe_column(str(column.get("source") or column.get("name") or ""))
    name = _safe_column(str(column.get("name") or column.get("source") or ""))
    target_type = _safe_cast_type(str(column.get("type") or "VARCHAR"))
    return f"CAST({source} AS {target_type}) AS {name}"


def _safe_column(value: str) -> str:
    if not SQL_IDENTIFIER_PATTERN.fullmatch(value):
        raise ValidationFailed("unsafe pipeline column identifier", details={"identifier": value})
    return _sql_identifier(value)


def _safe_dataset_ref(value: str) -> str:
    normalized = value.strip()
    parts = normalized.split(".")
    if len(parts) != 2 or not all(SQL_IDENTIFIER_PATTERN.fullmatch(part) for part in parts):
        raise ValidationFailed("unsafe pipeline dataset reference", details={"datasetRef": value})
    return normalized


def _input_macro(dataset_ref: str) -> str:
    return "{{ input(" + _sql_literal(_safe_dataset_ref(dataset_ref)) + ") }}"


def _safe_cast_type(value: str) -> str:
    normalized = value.strip().upper()
    if not SAFE_CAST_TYPE_PATTERN.fullmatch(normalized):
        raise ValidationFailed("unsafe pipeline cast type", details={"type": value})
    return normalized


def _join_type(value: str) -> str:
    normalized = value.strip().lower().replace("_", " ")
    choices = {"inner": "INNER", "left": "LEFT", "right": "RIGHT", "full outer": "FULL OUTER"}
    if normalized not in choices:
        raise ValidationFailed("unsupported join type", details={"joinType": value})
    return choices[normalized]
