"""Compile an ordered Logic function with scoped values and lazy conditional paths."""

from __future__ import annotations

from dataclasses import dataclass

from foundry_lite.application.services.aip.logic import block_types, drafts, operations, values
from foundry_lite.application.services.aip.logic.expressions import Expression, Symbols
from foundry_lite.application.services.aip.logic.program import Block, Path, Program
from foundry_lite.application.services.aip.logic.values import Shape
from foundry_lite.application.services.aip.model_catalog import ModelChoice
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
from foundry_lite.domain.error_redaction import scrub_error_text
from foundry_lite.domain.errors import ValidationFailed

_KEYS = {"inputs", "blocks", "output", "modelAlias", "tests"}
_TEST = drafts.TEST_KEYS
_EXPECT = drafts.EXPECT_KEYS
MAX_BLOCKS = drafts.MAX_BLOCKS
MAX_NESTING = drafts.MAX_NESTING


def _unique(raw: object, scope: Symbols) -> str:
    key = name(raw, "variable")
    if key in scope:
        raise ValidationFailed("Choose an unused variable name", details={"variable": key})
    return key


def _condition(raw: Values, scope: Symbols) -> tuple[Expression, ...]:
    left = Expression.parse(raw.get("left"), scope)
    op = choice(raw.get("op"), operations.CONDITIONS, "comparison")
    right = Expression.parse(raw["right"], scope) if "right" in raw else None
    operations.condition(op, left.shape, right.shape if right else None)
    return (left, right) if right else (left,)


@dataclass
class Compiler:
    """Limit depth and total size even for branches that are never executed."""

    model: ModelChoice
    count: int = 0

    def sequence(self, raw: Values, scope: dict[str, Shape], depth: int) -> tuple[Block, ...]:
        if depth > MAX_NESTING:
            raise ValidationFailed("Logic paths exceed the nesting limit")
        blocks = []
        for config in records(raw, "blocks", limit=MAX_BLOCKS):
            self.count += 1
            if self.count > MAX_BLOCKS:
                raise ValidationFailed("Use at most 48 blocks across all paths")
            key, kind = block_types.header(config)
            _unique(key, scope)
            step = self._compile(key, kind, config, scope, depth)
            blocks.append(step)
            scope[key] = step.shape
        return tuple(blocks)

    def _path(self, value: object, scope: Symbols, depth: int) -> Path:
        data = json_record(value, "branch", fields={"blocks", "value", "skipEdits"})
        local = dict(scope)
        steps = self.sequence(data, local, depth + 1)
        if data.get("skipEdits") is True and not steps and "value" not in data:
            return Path((), Expression(block_types.EDITS, literal=[]))
        if "skipEdits" in data:
            raise ValidationFailed("Choose a return value or take no action")
        result = data.get("value", {"ref": steps[-1].key} if steps else None)
        return Path(steps, Expression.parse(result, local))

    def _compile(self, key: str, kind: str, raw: Payload, scope: Symbols, depth: int) -> Block:
        if kind == "llm":
            return block_types.llm(key, raw, scope, self.model)
        if kind == "condition":
            args = _condition(raw, scope)
            yes = self._path(raw.get("yes"), scope, depth)
            no = self._path(raw.get("no"), scope, depth)
            if yes.value.shape != no.value.shape:
                raise ValidationFailed("Both paths must return the same type", details={"block": key})
            return Block(key, kind, yes.value.shape, raw, args, paths=(yes, no))
        if kind == "loop":
            return self._loop(key, raw, scope, depth)
        return block_types.leaf(key, kind, raw, scope)

    def _loop(self, key: str, raw: Payload, scope: Symbols, depth: int) -> Block:
        source = Expression.parse(raw.get("source"), scope)
        local = dict(scope)
        local[_unique(raw.get("element"), local)] = source.shape.one()
        local[_unique(raw.get("index"), local)] = Shape("integer")
        path = self._path(raw.get("body"), local, depth)
        inner = path.value.shape
        result = inner if inner == block_types.EDITS else inner.many()
        return Block(key, "loop", result, raw, (source,), paths=(path,))


def _expectation(raw: object, shape: Shape) -> None:
    expectation = json_record(raw, "expectation", fields=_EXPECT)
    op = choice(expectation.get("kind"), {"succeeds", "equals", "contains", "between"}, "expectation")
    if op == "succeeds":
        if len(expectation) != 1:
            raise ValidationFailed("A success check does not take a value")
        return
    if op == "between":
        _range(expectation, shape)
        return
    if "upper" in expectation or shape.kind in {"object", "edits"}:
        raise ValidationFailed("Select a compatible expectation")
    if op == "contains" and shape != Shape("string"):
        raise ValidationFailed("Substring checks require a text output")
    shape.checked(expectation.get("value"), "expected result")


def _range(spec: Values, shape: Shape) -> None:
    if shape.kind not in {"integer", "double"} or shape.collection:
        raise ValidationFailed("Range checks require one number")
    low = float(str(typed_value(spec.get("value"), "double", "lower bound")))
    high = float(str(typed_value(spec.get("upper"), "double", "upper bound")))
    if low > high:
        raise ValidationFailed("Use ascending range bounds")


def compile_program(definition: Payload, model: ModelChoice) -> Program:
    """Validate the entire document and declared unit tests without executing any block."""
    bounded(definition)
    json_record(definition, "Logic", fields=_KEYS)
    if definition.get("modelAlias") != model.alias:
        raise ValidationFailed("Select an available model")
    fields = values.arguments(definition)
    scope = {f.key: f.shape for f in fields}
    steps = Compiler(model).sequence(definition, scope, 0)
    output = name(definition.get("output"), "function output")
    if output not in {b.key for b in steps}:
        raise ValidationFailed("Choose an output block")
    shape = scope[output]
    tests = records(definition, "tests", limit=30, fields=_TEST)
    for test in tests:
        text(test.get("name"), "test case")
        values.bind(fields, json_record(test.get("inputs"), "inputs"))
        _expectation(test.get("expect", {"kind": "succeeds"}), shape)
    return Program(fields, steps, output, shape, tests)


def check_definition(definition: Payload, model: ModelChoice, *, is_publishing: bool) -> list[str]:
    """Permit incomplete work to be saved. Reject unsupported keys, invalid JSON and oversized drafts."""
    bounded(definition)
    json_record(definition, "Logic", fields=_KEYS)
    drafts.validate(definition)
    try:
        compile_program(definition, model)
    except ValidationFailed as exc:
        if is_publishing:
            raise
        return [scrub_error_text(str(exc))[:240]]
    return []


def public_definition(definition: Payload) -> Payload:
    """A publication viewer can provide typed inputs without reading private prompts or test examples."""
    fields = records(definition, "inputs")
    return {
        "modelAlias": definition["modelAlias"],
        "inputs": [{k: v for k, v in row.items() if k != "properties"} for row in fields],
    }
