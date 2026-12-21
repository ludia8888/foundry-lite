"""Bounded, deterministic AIP authoring values. No model or user-supplied expressions run here."""

from __future__ import annotations

import json
import math
import re
from collections.abc import Mapping, Sequence

from foundry_lite.domain.errors import ValidationFailed

type Payload = dict[str, object]
type Values = Mapping[str, object]

REFERENCE = re.compile(r"\{\{\s*([A-Za-z][A-Za-z0-9_]{0,63})\s*\}\}")
_IDENTIFIER = re.compile(r"[A-Za-z][A-Za-z0-9_]{0,63}")
_PRIMITIVES = {"string", "boolean", "integer", "double"}


def bounded(value: object, limit: int = 131072) -> None:
    """Limit persisted and model-bound data by its actual UTF-8 JSON size."""
    try:
        encoded = json.dumps(value, ensure_ascii=False, allow_nan=False).encode()
    except (ValueError, TypeError, RecursionError):
        raise ValidationFailed("Configuration must be finite JSON") from None
    if len(encoded) > limit or b"\\u0000" in encoded:
        raise ValidationFailed("Configuration exceeds storage limits")


def json_record(value: object, label: str, *, fields: set[str] | None = None) -> Payload:
    if not isinstance(value, dict) or any(not isinstance(k, str) for k in value):
        raise ValidationFailed(f"Expected an object for {label}")
    if fields is not None and value.keys() - fields:
        raise ValidationFailed(f"Unsupported field in {label}")
    return dict(value)


def records(config: Values, key: str, *, limit: int = 24, fields: set[str] | None = None) -> tuple[Payload, ...]:
    """Check list cardinality and reject unsupported fields on each item."""
    raw = config.get(key, [])
    if not isinstance(raw, list) or len(raw) > limit:
        raise ValidationFailed(f"{key} must be a list of at most {limit} items")
    return tuple(json_record(item, key, fields=fields) for item in raw)


def text(value: object, label: str, *, maximum: int = 128, is_optional: bool = False) -> str:
    if not isinstance(value, str) or len(value) > maximum or (not is_optional and not value.strip()) or "\x00" in value:
        raise ValidationFailed(f"Invalid {label}", details={"field": label, "maximum": maximum})
    return value


def name(value: object, label: str) -> str:
    if not isinstance(value, str) or not _IDENTIFIER.fullmatch(value) or value in {"constructor", "prototype"}:
        raise ValidationFailed(f"{label} requires a unique name starting with a letter")
    return value


def number(value: object, label: str, low: int = 1, high: int = 2_147_483_646) -> int:
    if type(value) is not int or not low <= value <= high:
        raise ValidationFailed(f"{label} must be an integer from {low} to {high}")
    return value


def choice(value: object, options: set[str], label: str) -> str:
    if not isinstance(value, str) or value not in options:
        raise ValidationFailed(f"Invalid selection for {label}")
    return value


def prompts(definition: Values) -> tuple[str, str]:
    return (
        text(definition.get("systemPrompt", ""), "systemPrompt", maximum=24000, is_optional=True),
        text(definition.get("initialMessage", ""), "initialMessage", maximum=8000, is_optional=True),
    )


def parameters(definition: Values, key: str = "inputs") -> tuple[Payload, ...]:
    """Validate parameter names, primitive types and uniqueness before binding values."""
    fields = records(definition, key, fields={"name", "type", "description", "required"})
    seen: set[str] = set()
    for field in fields:
        param = name(field.get("name"), key)
        if param in seen:
            raise ValidationFailed(f"Duplicate {key} name", details={"field": param})
        choice(field.get("type"), _PRIMITIVES, key)
        text(field.get("description", ""), key, maximum=500, is_optional=True)
        if type(field.get("required", True)) is not bool:
            raise ValidationFailed("Required must be a boolean")
        seen.add(param)
    return fields


def _finite_decimal(value: object) -> bool:
    """Keep boolean flags and non-finite results out of numeric prompts."""
    return (
        isinstance(value, int | float)
        and not isinstance(value, bool)
        and -1e100 <= value <= 1e100
        and math.isfinite(value)
    )


def typed_value(value: object, kind: object, key: str) -> object:
    """Validate a scalar without converting booleans to numbers or rounding unsafe integers."""
    if kind == "string":
        return text(value, key, maximum=8000, is_optional=True)
    if kind == "boolean" and type(value) is bool:
        return value
    if kind == "integer" and type(value) is int and abs(value) <= 9_007_199_254_740_991:
        return value
    if kind == "double" and _finite_decimal(value):
        return value
    raise ValidationFailed("Value does not match the declared type", details={"field": key, "type": kind})


def bind(fields: Sequence[Values], values: Values) -> Payload:
    """Reject unknown inputs and enforce required values for each declared parameter."""
    bounded(values, 32768)
    if values.keys() - {str(field["name"]) for field in fields}:
        raise ValidationFailed("Received an undeclared input")
    bound = {}
    for field in fields:
        key = str(field["name"])
        value = values.get(key)
        if value is None or (isinstance(value, str) and not value.strip()):
            if field.get("required", True):
                raise ValidationFailed("Required input missing", details={"field": key})
            continue
        bound[key] = typed_value(value, field["type"], key)
    return bound


def sampling(config: Values, output_limit: int) -> None:
    number(config.get("maxOutputTokens", min(512, output_limit)), "maxOutputTokens", 1, min(8192, output_limit))
    temperature = config.get("temperature", 0)
    if not isinstance(temperature, (int, float)) or isinstance(temperature, bool) or not 0 <= temperature <= 1:
        raise ValidationFailed("temperature must be a number between 0 and 1")


def scalar_schema(kind: str) -> Payload:
    return {"type": "number" if kind == "double" else kind}


def output_schema(definition: Values) -> Payload | None:
    """Compile the limited output type supported by the governed runtime."""
    mode = choice(definition.get("completion", "open"), {"open", "output"}, "completion")
    if mode == "open":
        return None
    kind = choice(definition.get("outputType", "string"), _PRIMITIVES | {"struct"}, "outputType")
    props = {"value": scalar_schema(kind)}
    if kind == "struct":
        fields = parameters(definition, "outputFields")
        if not fields:
            raise ValidationFailed("Add at least one output field")
        props = {str(field["name"]): scalar_schema(str(field["type"])) for field in fields}
    return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}


def validated_output(definition: Values, answer: str) -> Payload | None:
    """Check the actual returned values independently of the provider schema promise."""
    if not output_schema(definition):
        return None
    try:
        result = json_record(json.loads(answer), "output")
    except (ValueError, RecursionError):
        raise ValidationFailed("The agent did not return valid structured output") from None
    kind = definition.get("outputType", "string")
    if kind == "struct":
        return bind([{**field, "required": True} for field in parameters(definition, "outputFields")], result)
    if set(result) != {"value"}:
        raise ValidationFailed("Expected a single typed output")
    return {"value": typed_value(result["value"], kind, "value")}
