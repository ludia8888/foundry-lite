"""Runtime values for Logic. No evaluation of code, dynamic attribute access or type coercion."""

from __future__ import annotations

import datetime
import re
from dataclasses import dataclass

from foundry_lite.application.services.aip.studio_validation import (
    Payload,
    Values,
    bounded,
    choice,
    json_record,
    name,
    records,
    text,
    typed_value,
)
from foundry_lite.domain.errors import ValidationFailed

SCALARS = {"boolean", "integer", "double", "string", "date", "timestamp"}
COLLECTIONS = {"list", "array", "set"}
INPUT_KEYS = {"name", "type", "collection", "objectType", "properties", "description", "required", "default"}
MAX_ITEMS = 100
MAX_OBJECTS = 20


@dataclass(frozen=True)
class Shape:
    """A single declared value or a homogeneous collection."""

    kind: str
    collection: str = ""
    object_type: str = ""

    @classmethod
    def read(cls, raw: Values, *, allow_object: bool = True) -> Shape:
        kind = choice(raw.get("type"), SCALARS | ({"object"} if allow_object else set()), "type")
        collection = choice(raw["collection"], COLLECTIONS, "collection") if "collection" in raw else ""
        if collection == "set" and kind != "object":
            raise ValidationFailed("Object sets require an object type")
        if kind == "object":
            return cls(kind, collection, name(raw.get("objectType"), "object type"))
        if "objectType" in raw or "properties" in raw:
            raise ValidationFailed("Only object values have a property selection")
        return cls(kind, collection)

    def one(self) -> Shape:
        """Return the item type when entering a loop scope."""
        if not self.collection:
            raise ValidationFailed("Select a list or array")
        return Shape(self.kind, object_type=self.object_type)

    def many(self) -> Shape:
        """A loop producing collections would create unsupported nested lists."""
        if self.collection:
            raise ValidationFailed("A loop body must return a single value")
        return Shape(self.kind, "list", self.object_type)

    def schema(self) -> Payload:
        """Browser-readable type without source expressions or model settings."""
        result: Payload = {"type": self.kind}
        if self.collection:
            result["collection"] = self.collection
        if self.object_type:
            result["objectType"] = self.object_type
        return result

    def checked(self, raw: object, label: str, *, is_input: bool = False) -> object:
        """Only primary keys can enter from a client. Hydrated objects come from the server."""
        if self.kind == "edits" and not is_input:
            return list(records({"edits": raw}, "edits", limit=20))
        if not self.collection:
            return self._value(raw, label, is_input=is_input)
        return self._collection(raw, label, is_input=is_input)

    def _collection(self, raw: object, label: str, *, is_input: bool) -> list[object]:
        limit = MAX_OBJECTS if self.kind == "object" else MAX_ITEMS
        if not isinstance(raw, list) or len(raw) > limit:
            raise ValidationFailed("Invalid collection size", details={"field": label, "limit": limit})
        values = [self._value(v, label, is_input=is_input) for v in raw]
        if self.collection == "set" and is_input and len(values) != len(set(values)):
            raise ValidationFailed("Duplicate object in a set")
        return values

    def _value(self, raw: object, label: str, *, is_input: bool) -> object:
        if self.kind == "object":
            if is_input:
                key = text(raw, label, maximum=500)
                if key != key.strip():
                    raise ValidationFailed("Use an unpadded object identifier")
                return key
            return json_record(raw, label)
        if self.kind in {"date", "timestamp"}:
            return _temporal(raw, self.kind, label)
        return typed_value(raw, self.kind, label)


def _temporal(raw: object, kind: str, label: str) -> str:
    value = text(raw, label, maximum=64)
    try:
        if kind == "date" and re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            return datetime.date.fromisoformat(value).isoformat()
        pattern = r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)"
        if kind == "timestamp" and re.fullmatch(pattern, value):
            parsed = datetime.datetime.fromisoformat(value).astimezone(datetime.UTC)
            return parsed.isoformat(timespec="microseconds").replace("+00:00", "Z")
    except (ValueError, OverflowError):
        raise ValidationFailed("Invalid calendar value", details={"field": label}) from None
    raise ValidationFailed("Use an ISO date or timestamp with time zone", details={"field": label})


@dataclass(frozen=True)
class Input:
    """Typed argument with an optional author-supplied default."""

    key: str
    shape: Shape
    required: bool
    properties: tuple[str, ...]
    default: object = None
    description: str = ""

    @classmethod
    def read(cls, field: Values) -> Input:
        key = name(field.get("name"), "input")
        shape = Shape.read(field)
        required = field.get("required", True)
        if not isinstance(required, bool):
            raise ValidationFailed("Specify whether the input is required")
        description = text(field.get("description", ""), "description", maximum=1000, is_optional=True)
        props = _properties(field)
        default = shape.checked(field["default"], key, is_input=True) if "default" in field else None
        return cls(key, shape, required, props, default, description)

    def bind(self, args: Values) -> object:
        """A missing optional value is explicit null. False, zero and empty strings remain distinct."""
        raw = args.get(self.key, self.default)
        if raw is None:
            if self.required:
                raise ValidationFailed("Required input missing", details={"field": self.key})
            return None
        return self.shape.checked(raw, self.key, is_input=True)


def _properties(field: Values) -> tuple[str, ...]:
    raw = field.get("properties", [])
    if not isinstance(raw, list) or len(raw) > 64:
        raise ValidationFailed("Choose at most 64 properties")
    fields = tuple(name(item, "property") for item in raw)
    if len(fields) != len(set(fields)):
        raise ValidationFailed("Duplicate property")
    return fields


def arguments(definition: Values) -> tuple[Input, ...]:
    """Read and de-duplicate all function inputs before reading user data."""
    fields = tuple(Input.read(field) for field in records(definition, "inputs", fields=INPUT_KEYS))
    if len({f.key for f in fields}) != len(fields):
        raise ValidationFailed("Duplicate Logic input name")
    return fields


def bind(fields: tuple[Input, ...], args: Values) -> Payload:
    """Validate one execution's inputs. Reject unknown fields before any data lookup."""
    bounded(args, 32768)
    if args.keys() - {f.key for f in fields}:
        raise ValidationFailed("Undeclared Logic input")
    result = {f.key: f.bind(args) for f in fields}
    bounded(result, 32768)
    return result
