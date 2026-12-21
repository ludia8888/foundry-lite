"""Compile typed leaf blocks. Model and Ontology operations stay explicit and bounded."""

from __future__ import annotations

from foundry_lite.application.services.aip import studio_agent_definition
from foundry_lite.application.services.aip.logic import operations
from foundry_lite.application.services.aip.logic.expressions import Expression, Symbols
from foundry_lite.application.services.aip.logic.program import Block
from foundry_lite.application.services.aip.logic.values import Shape
from foundry_lite.application.services.aip.model_catalog import ModelChoice
from foundry_lite.application.services.aip.studio_validation import (
    Payload,
    Values,
    choice,
    json_record,
    name,
    number,
    records,
    text,
)
from foundry_lite.domain.errors import ValidationFailed

_BASE = {"kind", "name"}
_FIELDS = {
    "variable": {"type", "collection", "value"},
    "property": {"type", "source", "property"},
    "transform": {"op", "args"},
    "condition": {"left", "op", "right", "yes", "no"},
    "loop": {"source", "element", "index", "body"},
    "llm": {
        "systemPrompt",
        "prompt",
        "type",
        "temperature",
        "maxOutputTokens",
        "citations",
        "tools",
        "searchDocuments",
    },
    "action": {"target", "actionType", "parameters"},
    "function": {"function", "version", "arguments", "type", "collection", "resultKey"},
    "logic": {"ref", "version", "arguments", "type", "collection"},
}
EDITS = Shape("edits")


def kind_of(raw: Values) -> str:
    """Reject unknown blocks or fields before resolving any expressions."""
    kind = choice(raw.get("kind"), set(_FIELDS), "block")
    json_record(raw, kind, fields=_FIELDS[kind] | _BASE)
    return kind


def header(raw: Payload) -> tuple[str, str]:
    """Every executable block needs a binding name."""
    return name(raw.get("name"), "output variable"), kind_of(raw)


def arguments(raw: object, scope: Symbols) -> tuple[tuple[str, Expression], ...]:
    values = json_record(raw, "named arguments")
    if len(values) > 24:
        raise ValidationFailed("Use at most 24 named arguments")
    return tuple((name(k, "parameter"), Expression.parse(v, scope)) for k, v in values.items())


def model_definition(settings: Values) -> Payload:
    """Translate one block to the same bounded, validated model contract as Studio."""
    out: Payload = {
        k: v
        for k, v in settings.items()
        if k in {"temperature", "maxOutputTokens", "tools", "searchDocuments", "citations"}
    }
    out["systemPrompt"] = text(settings.get("systemPrompt"), "system prompt", maximum=8000)
    if "{{" in str(out["systemPrompt"]):
        raise ValidationFailed("Place variables in the task prompt. Use static system instructions.")
    if settings.get("type") != "string":
        if settings.get("citations"):
            raise ValidationFailed("Model-selected citations require a text output")
        out.update(completion="output", outputType=settings["type"], initialMessage="Run")
    return out


def llm(key: str, raw: Payload, scope: Symbols, model: ModelChoice) -> Block:
    """Bind variables only in task text. System instructions are static and never interpolate user data."""
    result = choice(raw.get("type"), {"string", "integer", "double", "boolean"}, "model output")
    task = text(raw.get("prompt"), "task prompt", maximum=8000)
    prompt = Expression.parse({"template": task}, scope)
    definition = model_definition(raw)
    for tool in records(definition, "tools"):
        if tool.get("kind") == "action":
            raise ValidationFailed("Use an Apply action block for reviewed proposals")
    studio_agent_definition.check_definition(definition, model, is_publishing=True)
    return Block(key, "llm", Shape(result), raw, (prompt,))


def leaf(key: str, kind: str, raw: Payload, scope: Symbols) -> Block:
    """Read literals and named inputs. No host functions are selected from user text."""
    if kind == "variable":
        shape = Shape.read(raw, allow_object=False)
        return Block(key, kind, shape, raw, (Expression.parse(raw.get("value"), scope, shape),))
    if kind == "property":
        prop = Expression.parse(
            {"ref": raw.get("source"), "property": raw.get("property"), "type": raw.get("type")}, scope
        )
        return Block(key, kind, prop.shape, raw, (prop,))
    if kind == "transform":
        op = choice(raw.get("op"), operations.TRANSFORMS, "transform")
        args = tuple(Expression.parse(arg, scope) for arg in records(raw, "args", limit=12))
        return Block(key, kind, operations.output(op, args), raw, args)
    if kind == "action":
        return _action(key, raw, scope)
    return _function(key, kind, raw, scope)


def _action(key: str, raw: Payload, scope: Symbols) -> Block:
    name(raw.get("actionType"), "action type")
    target = Expression.parse({"ref": raw.get("target")}, scope)
    if target.shape.kind != "object" or target.shape.collection:
        raise ValidationFailed("Choose a single object target for the action")
    params = arguments(raw.get("parameters", {}), scope)
    return Block(key, "action", EDITS, raw, (target,), params)


def _function(key: str, kind: str, raw: Payload, scope: Symbols) -> Block:
    if kind == "logic":
        text(raw.get("ref"), "Logic publication", maximum=96)
        number(raw.get("version"), "Logic version")
    else:
        name(raw.get("function"), "function")
        if "resultKey" in raw:
            name(raw["resultKey"], "function result key")
        version = text(raw.get("version"), "function version")
        if version[0] in "~^*" or version == "latest":
            raise ValidationFailed("Choose an exact function version")
    params = arguments(raw.get("arguments", {}), scope)
    return Block(key, kind, Shape.read(raw, allow_object=False), raw, named=params)
