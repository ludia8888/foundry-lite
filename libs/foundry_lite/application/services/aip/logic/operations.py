"""Small deterministic Transform and condition vocabulary shared by authoring and execution."""

from __future__ import annotations

import math
import operator
from collections.abc import Callable, Sequence
from typing import cast

from foundry_lite.application.services.aip.logic.expressions import Expression, compatible, require_type
from foundry_lite.application.services.aip.logic.values import Shape
from foundry_lite.domain.errors import ValidationFailed

_NUMERIC = {"integer", "double"}
_ORDERED = _NUMERIC | {"string", "date", "timestamp"}
_COMPARE: dict[str, Callable[[int, int], bool]] = {
    "greater": operator.gt,
    "greaterOrEqual": operator.ge,
    "less": operator.lt,
    "lessOrEqual": operator.le,
}
_ARITHMETIC: dict[str, Callable[[float, float], float]] = {
    "add": operator.add,
    "subtract": operator.sub,
    "multiply": operator.mul,
    "divide": operator.truediv,
}
_TEXT: dict[str, Callable[[str], str]] = {"trim": str.strip, "uppercase": str.upper, "lowercase": str.lower}
_AGGREGATIONS = {"count", "sum", "first", "last", "minimum", "maximum", "arrayToList"}
TRANSFORMS = set(_ARITHMETIC) | _AGGREGATIONS | set(_TEXT) | {"concat", "join", "coalesce"}
CONDITIONS = set(_COMPARE) | {"equals", "notEquals", "contains", "isEmpty", "isPresent"}


def _scalar(shape: Shape, types: set[str]) -> None:
    if shape.collection or shape.kind not in types:
        raise ValidationFailed("Choose a compatible scalar", details={"allowed": sorted(types)})


def condition(op: str, left: Shape, right: Shape | None) -> None:
    """Type check a conditional before any reads or model calls."""
    if op in {"isEmpty", "isPresent"}:
        if right is not None:
            raise ValidationFailed("This condition takes one argument")
        return
    if right is None:
        raise ValidationFailed("Choose a right-hand value")
    if op == "contains":
        if left.collection:
            require_type(right, left.one())
        else:
            _scalar(left, {"string"})
            require_type(right, left)
        return
    if op not in CONDITIONS:
        raise ValidationFailed("Choose a supported comparison")
    if op not in {"equals", "notEquals"}:
        _scalar(left, _ORDERED)
    if not compatible(left, right):
        require_type(right, left)


def matches(op: str, left: object, right: object = None) -> bool:
    """Evaluate just the condition. The unselected branch is never invoked."""
    if op == "isEmpty":
        return left is None or left == "" or left == []
    if op == "isPresent":
        return left is not None
    if op == "contains":
        return _contains(left, right)
    if op == "equals":
        return left == right
    if op == "notEquals":
        return left != right
    if left is None or right is None:
        return False
    return _COMPARE[op](_order(left, right), 0)


def _order(left: object, right: object) -> int:
    if isinstance(left, str) and isinstance(right, str):
        return (left > right) - (left < right)
    if isinstance(left, (int, float)) and isinstance(right, (int, float)):
        return (left > right) - (left < right)
    raise ValidationFailed("Operands must be both text or both numbers")


def _contains(left: object, right: object) -> bool:
    if isinstance(left, list):
        return right in left
    return isinstance(left, str) and isinstance(right, str) and right in left


def _collection_type(op: str, source: Shape) -> Shape:
    item = source.one()
    if op == "count":
        return Shape("integer")
    if op == "sum":
        _scalar(item, _NUMERIC)
    if op in {"minimum", "maximum"}:
        _scalar(item, _ORDERED)
    if op == "arrayToList":
        if source.collection != "array":
            raise ValidationFailed("Choose an array")
        return item.many()
    return item


def _binary(op: str, left: Shape, right: Shape) -> Shape:
    if op == "join":
        require_type(left.one(), Shape("string"))
        require_type(right, Shape("string"))
        return Shape("string")
    if op == "coalesce":
        require_type(right, left)
        return left
    if op not in _ARITHMETIC:
        raise ValidationFailed("Unsupported transform")
    _scalar(left, _NUMERIC)
    _scalar(right, _NUMERIC)
    return Shape("double" if op == "divide" or "double" in (left.kind, right.kind) else "integer")


def output(op: str, arguments: Sequence[Expression]) -> Shape:
    """Validate arity as well as homogeneous input and output types."""
    if op == "concat" and 2 <= len(arguments) <= 12:
        for item in arguments:
            require_type(item.shape, Shape("string"))
        return Shape("string")
    if len(arguments) == 1 and op in _AGGREGATIONS:
        return _collection_type(op, arguments[0].shape)
    if len(arguments) == 1 and op in _TEXT:
        require_type(arguments[0].shape, Shape("string"))
        return Shape("string")
    if len(arguments) == 2:
        return _binary(op, arguments[0].shape, arguments[1].shape)
    raise ValidationFailed("Choose the required number of arguments for this transform")


def _aggregate(op: str, value: object) -> object:
    items = cast(list[float], value)
    if op == "count":
        return len(items)
    if op == "arrayToList":
        return list(items)
    if op == "sum":
        return sum(items)
    if not items:
        raise ValidationFailed("Cannot select a value from an empty list")
    if op == "first":
        return items[0]
    if op == "last":
        return items[-1]
    return min(items) if op == "minimum" else max(items)


def calculate(op: str, values: list[object]) -> object:
    """Use only the prevalidated primitive operator. No dynamic function lookup."""
    first = values[0]
    if op == "coalesce":
        return first if first is not None else values[1]
    if any(v is None for v in values):
        raise ValidationFailed("A transform argument is missing")
    if op in _AGGREGATIONS:
        return _aggregate(op, first)
    if op in _TEXT:
        return _TEXT[op](str(first))
    if op == "concat":
        return "".join(cast(list[str], values))
    if op == "join":
        return str(values[1]).join(cast(list[str], first))
    return _arithmetic(op, cast(float, first), cast(float, values[1]))


def _arithmetic(op: str, left: float, right: float) -> float:
    if op == "divide" and right == 0:
        raise ValidationFailed("Division by zero")
    result = _ARITHMETIC[op](left, right)
    if not math.isfinite(result):
        raise ValidationFailed("The calculated number is not finite")
    return result
