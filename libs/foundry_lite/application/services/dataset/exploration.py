"""Validate an interactive preview against the selected version and caller's visible columns."""

from __future__ import annotations

import math
import sys
from collections.abc import Mapping
from datetime import datetime

from foundry_lite.application.ports import DatasetSchemaJson
from foundry_lite.application.ports.compute_adapter import (
    DatasetExplorationPlan,
    DatasetExplorationQuery,
    PreviewFilter,
)
from foundry_lite.application.services.dataset.schema_evolution import schema_columns_by_name
from foundry_lite.domain.errors import PermissionDenied, ValidationFailed

NUMERIC_TYPES = frozenset({"integer", "float", "number", "long", "double", "decimal"})
TIME_TYPES = frozenset({"date", "timestamp", "datetime"})


def build_exploration_plan(
    query: DatasetExplorationQuery,
    schema: DatasetSchemaJson,
    metadata: Mapping[str, object],
    masked: set[str],
) -> DatasetExplorationPlan:
    if not 1 <= query.limit <= 1000 or query.offset < 0 or query.offset > 2**63 - 1 or len(query.filters) > 20:
        raise ValidationFailed("invalid dataset page or filter count")
    columns = schema_columns_by_name(schema)
    visible = metadata.get("servingColumns")
    for name in _selected_columns(query):
        _require_visible(name, columns, visible, masked)
    for condition in query.filters:
        _validate_condition(condition, str(columns[condition.column].get("type", "string")))
    is_numeric = query.profile is not None and str(columns[query.profile].get("type")) in NUMERIC_TYPES
    return DatasetExplorationPlan(query, is_numeric_profile=is_numeric)


def _selected_columns(query: DatasetExplorationQuery) -> set[str]:
    names = {condition.column for condition in query.filters}
    if query.profile is not None:
        names.add(query.profile)
    if query.sort is not None:
        names.add(query.sort.column)
        if query.sort.direction not in ("asc", "desc"):
            raise ValidationFailed("invalid preview sort direction")
    return names


def _require_visible(name: str, columns: Mapping[str, object], visible: object, masked: set[str]) -> None:
    if name not in columns or (isinstance(visible, (list, tuple)) and visible and name not in visible):
        raise ValidationFailed("column unavailable in this version", details={"column": name})
    if name in masked:
        raise PermissionDenied("cannot explore a masked column", details={"column": name})


def _validate_condition(condition: PreviewFilter, kind: str) -> None:
    op, value = condition.operator, condition.value
    if op in ("isNull", "isNotNull"):
        if value is not None:
            raise ValidationFailed("null predicates cannot have a value")
        return
    if op not in ("eq", "neq", "gt", "gte", "lt", "lte", "contains"):
        raise ValidationFailed("unsupported preview predicate")
    if op in ("gt", "gte", "lt", "lte") and kind not in NUMERIC_TYPES | TIME_TYPES:
        raise ValidationFailed("range filters need a number or date column")
    if op == "contains" and kind not in ("string", "text"):
        raise ValidationFailed("contains needs a text column")
    _validate_value(value, kind)


def _validate_value(value: object, kind: str) -> None:
    if isinstance(value, str) and len(value) > 4096:
        raise ValidationFailed("preview filter value too long")
    if kind in NUMERIC_TYPES:
        _require_number(value)
    elif kind == "boolean":
        if not isinstance(value, bool):
            raise ValidationFailed("boolean column requires true or false")
    elif not isinstance(value, str):
        raise ValidationFailed("text and date filters require a string")
    elif kind in TIME_TYPES:
        try:
            datetime.fromisoformat(value)
        except ValueError as exc:
            raise ValidationFailed("date filter must be ISO-8601") from exc


def _require_number(value: object) -> None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValidationFailed("numeric column requires a finite number")
    if abs(value) > sys.float_info.max or not math.isfinite(value):
        raise ValidationFailed("numeric column requires a finite number")
