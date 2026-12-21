"""Preserve editable placeholders, while requiring safe shapes even after an earlier incomplete block."""

from __future__ import annotations

from dataclasses import dataclass

from foundry_lite.application.services.aip import studio_agent_definition
from foundry_lite.application.services.aip.logic import block_types, values
from foundry_lite.application.services.aip.studio_validation import (
    Values,
    json_record,
    records,
    text,
)
from foundry_lite.domain.errors import ValidationFailed

MAX_BLOCKS = 48
MAX_NESTING = 5
TEST_KEYS = {"name", "inputs", "expect"}
EXPECT_KEYS = {"kind", "value", "upper"}
_STRINGS = {
    "variable": ("type",),
    "property": ("type", "source", "property"),
    "transform": ("op",),
    "condition": ("op",),
    "loop": ("element", "index"),
    "llm": ("type", "prompt", "systemPrompt"),
    "action": ("target", "actionType"),
    "function": ("type", "function", "version"),
    "logic": ("type", "ref"),
}


def _strings(row: Values, *fields: str) -> None:
    for field in fields:
        text(row.get(field), field, maximum=8000, is_optional=True)


def _primitive(value: object, label: str, *, nullable: bool = True) -> None:
    if value is None and nullable:
        return
    items = value if isinstance(value, list) else [value]
    if len(items) > values.MAX_ITEMS or any(type(v) not in (str, int, float, bool) for v in items):
        raise ValidationFailed(f"Expected primitive value or flat list for {label}")


def _expression(raw: object) -> None:
    item = json_record(raw, "expression")
    if set(item) == {"literal"}:
        _primitive(item["literal"], "literal", nullable=False)
        return
    if set(item) not in ({"template"}, {"ref"}, {"ref", "property", "type"}):
        raise ValidationFailed("Choose one expression")
    _strings(item, *item)


def _properties(row: Values) -> None:
    items = row.get("properties", [])
    if not isinstance(items, list) or len(items) > 64 or any(not isinstance(item, str) for item in items):
        raise ValidationFailed("Choose property names")


def _input(field: Values) -> None:
    _strings(field, "name", "type")
    for key in ("description", "objectType", "collection"):
        if key in field:
            _strings(field, key)
    if not isinstance(field.get("required", True), bool):
        raise ValidationFailed("Required must be true or false")
    _primitive(field.get("default"), "default")
    _properties(field)


def _case(item: Values) -> None:
    _strings(item, "name")
    for key, value in json_record(item.get("inputs"), "test inputs").items():
        _primitive(value, key)
    if "expect" in item:
        rule = json_record(item["expect"], "expectation", fields=EXPECT_KEYS)
        _strings(rule, "kind")
        _primitive(rule.get("value"), "expected result")
        if "upper" in rule and type(rule["upper"]) not in (int, float):
            raise ValidationFailed("Use a number for the upper bound")


def _model(row: Values) -> None:
    if type(row.get("temperature", 0)) not in (int, float) or type(row.get("maxOutputTokens", 1)) is not int:
        raise ValidationFailed("Use numbers for model controls")
    for key in ("citations", "searchDocuments"):
        if not isinstance(row.get(key, False), bool):
            raise ValidationFailed("Use a boolean for document settings")
    for tool in studio_agent_definition.tools(row):
        _strings(tool, "kind", "name")
        _strings(tool, *(set(tool) - {"properties"}))
        _properties(tool)


def _args(args: object) -> None:
    if not isinstance(args, list) or len(args) > 24:
        raise ValidationFailed("Choose a list of arguments")
    for arg in args:
        _expression(arg)


def _leaf(kind: str, row: Values) -> None:
    if kind == "llm":
        _model(row)
    if kind == "variable":
        _expression(row.get("value"))
    if kind == "transform":
        _args(row.get("args"))
    if kind == "logic" and type(row.get("version")) is not int:
        raise ValidationFailed("Choose a Logic version")
    for key in ("arguments", "parameters"):
        for arg in json_record(row.get(key, {}), key).values():
            _expression(arg)


@dataclass
class _Structure:
    count: int = 0

    def walk(self, node: Values, depth: int) -> None:
        if depth > MAX_NESTING:
            raise ValidationFailed("Too many nested blocks")
        for step in records(node, "blocks", limit=MAX_BLOCKS):
            self.count += 1
            if self.count > MAX_BLOCKS:
                raise ValidationFailed("Too many blocks")
            kind = block_types.kind_of(step)
            _strings(step, "name", *_STRINGS[kind])
            for key in ("collection", "resultKey"):
                if key in step:
                    _strings(step, key)
            if kind == "loop":
                _expression(step.get("source"))
                self.path(step.get("body"), depth)
            elif kind == "condition":
                _expression(step.get("left"))
                if "right" in step:
                    _expression(step["right"])
                self.path(step.get("yes"), depth)
                self.path(step.get("no"), depth)
            else:
                _leaf(kind, step)

    def path(self, raw: object, depth: int) -> None:
        branch = json_record(raw, "branch", fields={"blocks", "value", "skipEdits"})
        self.walk(branch, depth + 1)
        if "value" in branch:
            _expression(branch["value"])
        if "skipEdits" in branch and branch["skipEdits"] is not True:
            raise ValidationFailed("Choose a branch result or take no action")


def validate(definition: Values) -> None:
    """Keep draft structure renderable without requiring complete references or resolvable expressions."""
    if "output" in definition:
        _strings(definition, "output")
    for field in records(definition, "inputs", fields=values.INPUT_KEYS):
        _input(field)
    for item in records(definition, "tests", limit=30, fields=TEST_KEYS):
        _case(item)
    _Structure().walk(definition, 0)
