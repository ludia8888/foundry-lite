"""Literal, reference and text substitution nodes. Only explicitly fetched object properties can be read."""

from __future__ import annotations

import json
import re
from collections.abc import Mapping
from dataclasses import dataclass

from foundry_lite.application.services.aip.logic.values import SCALARS, Shape
from foundry_lite.application.services.aip.studio_validation import Values, bounded, choice, json_record, name, text
from foundry_lite.domain.errors import ValidationFailed

type Symbols = Mapping[str, Shape]
_TOKEN = re.compile(r"\{\{\s*([A-Za-z][A-Za-z0-9_]{0,63})(?:\.([A-Za-z][A-Za-z0-9_]{0,63}))?\s*\}\}")


def compatible(found: Shape, expected: Shape) -> bool:
    """Widen safe integers to doubles, keeping collection and object types intact."""
    if found.kind == "integer" and expected.kind == "double":
        return found.collection == expected.collection
    return found == expected


def require_type(found: Shape, expected: Shape) -> None:
    """Report a type error without retaining an argument's contents."""
    if not compatible(found, expected):
        raise ValidationFailed("Incompatible value", details={"expected": expected.schema(), "actual": found.schema()})


def scalar(value: object) -> str:
    kind = {str: "string", bool: "boolean", float: "double", int: "integer"}.get(type(value))
    if not kind:
        raise ValidationFailed("Only a scalar or a homogeneous collection can be entered as a literal")
    return kind


def _infer(value: object) -> Shape:
    if not isinstance(value, list):
        return Shape(scalar(value))
    types = {scalar(v) for v in value}
    if types == {"integer", "double"}:
        types = {"double"}
    if len(types) != 1:
        raise ValidationFailed("Choose a type for an empty collection, or provide one element type")
    return Shape(types.pop(), "list")


def _slot(scope: Symbols, key: str, prop: str) -> Shape:
    label = name(key, "reference")
    if label not in scope:
        raise ValidationFailed("Choose an earlier value", details={"variable": label})
    target = scope[label]
    if prop:
        name(prop, "property")
        if target.kind != "object" or target.collection:
            raise ValidationFailed("Choose one object before reading a property")
    return target


def _read(state: Values, key: str, prop: str) -> object:
    if key not in state:
        raise ValidationFailed("Missing block value", details={"variable": key})
    value = state[key]
    if not prop or value is None:
        return value
    obj = json_record(value, "object")
    fields = json_record(obj.get("properties"), "properties")
    if prop not in fields:
        raise ValidationFailed("Property unavailable on the permitted object", details={"field": prop})
    return fields[prop]


def _check_template(raw: object, scope: Symbols) -> str:
    source = text(raw, "template", maximum=8000, is_optional=True)
    count = 0
    for match in _TOKEN.finditer(source):
        count += 1
        _slot(scope, match[1], match[2] or "")
    stripped = _TOKEN.sub("", source)
    if "{{" in stripped or "}}" in stripped or count > 64:
        raise ValidationFailed("Use up to 64 named references, such as {{order.amount}}")
    return source


def render(template: str, state: Values) -> str:
    """Single substitution pass. Values containing braces are never interpreted again."""
    remaining = 8000

    def replace(match: re.Match[str]) -> str:
        nonlocal remaining
        raw = _read(state, match[1], match[2] or "")
        value = raw if isinstance(raw, str) else json.dumps(raw, ensure_ascii=False, allow_nan=False)
        remaining -= len(value)
        if remaining < 0:
            raise ValidationFailed("Expanded text exceeds the 8000-character budget")
        return value

    return text(_TOKEN.sub(replace, template), "rendered text", maximum=8000, is_optional=True)


@dataclass(frozen=True)
class Expression:
    """Resolved shape plus the bounded instruction to obtain a value at runtime."""

    shape: Shape
    key: str = ""
    prop: str = ""
    literal: object = None
    template: str | None = None

    @classmethod
    def parse(cls, raw: object, scope: Symbols, expected: Shape | None = None) -> Expression:
        """Recognize precisely one expression form."""
        node = json_record(raw, "expression")
        if set(node) == {"literal"}:
            value = node["literal"]
            bounded(value, 32768)
            shape = expected if expected is not None else _infer(value)
            if shape.kind in {"object", "edits"}:
                raise ValidationFailed("Use an authorized object input, not a literal object")
            return cls(shape, literal=shape.checked(value, "literal"))
        if set(node) == {"template"}:
            result = cls(Shape("string"), template=_check_template(node["template"], scope))
        else:
            result = cls._reference(node, scope)
        if expected is not None:
            require_type(result.shape, expected)
        return result

    @classmethod
    def _reference(cls, node: Values, scope: Symbols) -> Expression:
        if set(node) == {"ref"}:
            key = name(node["ref"], "reference")
            return cls(_slot(scope, key, ""), key)
        if set(node) == {"ref", "property", "type"}:
            key = name(node["ref"], "reference")
            prop = name(node["property"], "property")
            _slot(scope, key, prop)
            return cls(Shape(choice(node["type"], SCALARS, "type")), key, prop)
        raise ValidationFailed("Use one literal, reference, property or text template")

    def read(self, state: Values) -> object:
        """Preserve missing optional values for condition tests and defaulting."""
        if self.template is not None:
            return render(self.template, state)
        if not self.key:
            return self.literal
        value = _read(state, self.key, self.prop)
        return None if value is None else self.shape.checked(value, self.key)
