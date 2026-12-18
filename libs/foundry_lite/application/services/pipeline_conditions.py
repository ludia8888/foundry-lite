"""Typed row predicates shared by interactive previews and generated batch SQL."""

from __future__ import annotations

import math
import operator
import re
from collections.abc import Callable, Mapping
from dataclasses import dataclass

from foundry_lite.application.primitives import SQL_IDENTIFIER_PATTERN, _sql_identifier, _sql_literal
from foundry_lite.domain.error_redaction import scrub_error_text
from foundry_lite.domain.errors import ValidationFailed

MAX_CONDITIONS = 32
_NUMERIC_TEXT = r"[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?"
_ORDER: dict[str, Callable[[float, float], bool]] = {
    "gt": operator.gt,
    "ge": operator.ge,
    "lt": operator.lt,
    "le": operator.le,
}
_SQL_OPERATORS = {"gt": ">", "ge": ">=", "lt": "<", "le": "<=", "eq": "=", "ne": "<>"}
_NULL_OPERATORS = ("is_null", "not_null")
Scalar = float | str | bool


@dataclass(frozen=True)
class Condition:
    column: str
    operation: str
    value: Scalar | None
    is_null_safe: bool

    def matches(self, row: Mapping[str, object]) -> bool:
        if self.column not in row:
            raise ValidationFailed("filter column missing from input", details={"column": self.column})
        raw = row[self.column]
        if self.operation in _NULL_OPERATORS:
            return (raw is None) == (self.operation == "is_null")
        actual = _coerce(raw, self.value)
        if actual is None:
            return self.is_null_safe and self.operation == "ne"
        if self.operation in ("eq", "ne"):
            return (actual == self.value) == (self.operation == "eq")
        if self.operation == "contains":
            return str(self.value) in str(actual)
        if not isinstance(actual, float) or not isinstance(self.value, float):
            raise ValidationFailed("ordered comparison requires a number")
        return _ORDER[self.operation](actual, self.value)

    def sql(self) -> str:
        name = _sql_identifier(self.column)
        if self.operation in _NULL_OPERATORS:
            return f"{name} IS NULL" if self.operation == "is_null" else f"{name} IS NOT NULL"
        left, right = _sql_operands(name, self.value)
        if self.operation == "contains":
            return f"contains({left}, {right})"
        comparison = _SQL_OPERATORS[self.operation]
        if self.is_null_safe:
            comparison = "IS DISTINCT FROM" if self.operation == "ne" else "IS NOT DISTINCT FROM"
        return f"{left} {comparison} {right}"


@dataclass(frozen=True)
class RowPredicate:
    conditions: tuple[Condition, ...]
    match: str

    def matches(self, row: Mapping[str, object]) -> bool:
        # Check every referenced column, even if the first comparison would settle the result.
        results = [condition.matches(row) for condition in self.conditions]
        return all(results) if self.match == "all" else any(results)

    def sql(self, *, include_matches: bool = True) -> str:
        conjunction = " AND " if self.match == "all" else " OR "
        predicate = conjunction.join(f"({condition.sql()})" for condition in self.conditions)
        # Unknown never satisfies a condition. Include it in the complementary split.
        return f"({predicate}) IS TRUE" if include_matches else f"({predicate}) IS NOT TRUE"


def row_predicate(config: Mapping[str, object]) -> RowPredicate:
    match = config.get("match", "all")
    if not isinstance(match, str) or match not in ("all", "any"):
        raise ValidationFailed("match must be all or any")
    conditions = config.get("conditions")
    if not isinstance(conditions, list) or not 1 <= len(conditions) <= MAX_CONDITIONS:
        raise ValidationFailed(f"expected between 1 and {MAX_CONDITIONS} row conditions")
    return RowPredicate(tuple(_condition(item) for item in conditions), match)


def predicate_errors(
    node_id: str, config: Mapping[str, object], columns: set[str] | None = None
) -> list[dict[str, object]]:
    if "splitNodeId" in config or "splitPort" in config:
        return [{"code": "reserved_split_metadata", "nodeId": node_id}]
    try:
        predicate = row_predicate(config)
    except ValidationFailed as exc:
        return [{"code": "invalid_row_predicate", "nodeId": node_id, "message": scrub_error_text(str(exc))}]
    if columns is None:
        return []
    missing = sorted({term.column for term in predicate.conditions} - columns)
    return [{"code": "filter_column_missing", "nodeId": node_id, "column": name} for name in missing]


def _condition(raw: object) -> Condition:
    if not isinstance(raw, Mapping):
        raise ValidationFailed("each row condition must be an object")
    column = raw.get("column")
    if not isinstance(column, str) or not SQL_IDENTIFIER_PATTERN.fullmatch(column):
        raise ValidationFailed("invalid filter column name")
    if column.lower() == "securityenvelope":
        raise ValidationFailed("cannot filter on the internal security envelope")
    operation = raw.get("operator")
    if not isinstance(operation, str):
        raise ValidationFailed("a filter operator is required")
    if operation in _NULL_OPERATORS:
        _check_fields(raw, {"column", "operator"})
        return Condition(column, operation, None, False)
    _check_fields(raw, {"column", "operator", "valueType", "value", "nullSafe"})
    return Condition(column, operation, _operand(raw, operation), _null_safe(raw, operation))


def _check_fields(raw: Mapping[str, object], allowed: set[str]) -> None:
    if set(raw) - allowed:
        raise ValidationFailed("unsupported row condition field")


def _null_safe(raw: Mapping[str, object], operation: str) -> bool:
    if operation not in ("eq", "ne"):
        if "nullSafe" in raw:
            raise ValidationFailed("nullSafe is only supported for equality comparisons")
        return False
    value = raw.get("nullSafe", True)
    if not isinstance(value, bool):
        raise ValidationFailed("nullSafe must be boolean")
    return value


def _operand(raw: Mapping[str, object], operation: str) -> Scalar:
    value = raw.get("value")
    kind = raw.get("valueType")
    if operation not in _SQL_OPERATORS and operation != "contains":
        raise ValidationFailed("unknown row condition operator")
    if operation in _ORDER and kind != "number":
        raise ValidationFailed("ordered comparisons require a number")
    if operation == "contains" and kind != "string":
        raise ValidationFailed("contains requires a string")
    return _typed_value(kind, value)


def _typed_value(kind: object, value: object) -> Scalar:
    if kind == "boolean" and isinstance(value, bool):
        return value
    if kind == "string" and isinstance(value, str):
        return _text_operand(value)
    if kind == "number" and isinstance(value, int | float) and not isinstance(value, bool):
        number = _as_number(value)
        if number is not None:
            return number
    raise ValidationFailed("filter value must match its declared type")


def _text_operand(value: str) -> str:
    if len(value) > 1024 or any(token in value for token in ("\x00", "{{", "}}")):
        raise ValidationFailed("invalid filter text")
    return value


def _as_number(value: object) -> float | None:
    text = str(value).strip(" ")
    if not re.fullmatch(_NUMERIC_TEXT, text):
        return None
    number = float(text)
    return number if math.isfinite(number) else None


def _coerce(raw: object, value: Scalar | None) -> Scalar | None:
    if raw is None:
        return None
    if isinstance(value, float):
        return _as_number(raw)
    if isinstance(value, bool):
        return {"true": True, "false": False}.get(str(raw).strip(" ").lower())
    return str(raw).lower() if isinstance(raw, bool) else str(raw)


def _sql_operands(name: str, value: Scalar | None) -> tuple[str, str]:
    text = f"CAST({name} AS VARCHAR)"
    if isinstance(value, float):
        numeric = f"TRY_CAST({text} AS DOUBLE)"
        valid = f"regexp_full_match(trim({text}), {_sql_literal(_NUMERIC_TEXT)}) AND isfinite({numeric})"
        return f"(CASE WHEN {valid} THEN {numeric} END)", f"CAST({_sql_literal(str(value))} AS DOUBLE)"
    if isinstance(value, bool):
        boolean = f"CASE lower(trim({text})) WHEN 'true' THEN TRUE WHEN 'false' THEN FALSE END"
        return f"({boolean})", "TRUE" if value else "FALSE"
    return text, _sql_literal(str(value))
