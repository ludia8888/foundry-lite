"""Agent Builder and Chatbot Studio definitions and publish-time checks."""

from __future__ import annotations

from foundry_lite.application.services.aip.model_catalog import ModelChoice
from foundry_lite.application.services.aip.studio_validation import (
    REFERENCE,
    Payload,
    Values,
    choice,
    json_record,
    name,
    number,
    output_schema,
    parameters,
    prompts,
    records,
    sampling,
    text,
)
from foundry_lite.domain.errors import ValidationFailed

_AGENT_FIELDS = {
    "modelAlias",
    "systemPrompt",
    "initialMessage",
    "inputs",
    "variables",
    "tools",
    "temperature",
    "maxOutputTokens",
    "completion",
    "outputType",
    "outputFields",
    "welcomeMessage",
    "suggestions",
    "citations",
    "searchDocuments",
}
_VARIABLE_FIELDS = {"name", "kind", "objectType", "input", "property", "source", "limit", "linkType", "properties"}
_TOOL_FIELDS = {"kind", "name", "objectType", "actionType", "description", "properties"}


def variables(definition: Values) -> tuple[Payload, ...]:
    return records(definition, "variables", limit=12, fields=_VARIABLE_FIELDS)


def tools(definition: Values) -> tuple[Payload, ...]:
    return records(definition, "tools", limit=12, fields=_TOOL_FIELDS)


def property_list(item: Values) -> tuple[str, ...]:
    selected = item.get("properties", [])
    if not isinstance(selected, list) or len(selected) > 64:
        raise ValidationFailed("Choose at most 64 properties")
    return tuple(name(key, "property") for key in selected)


def check_definition(definition: Payload, model: ModelChoice, *, is_publishing: bool) -> list[str]:
    json_record(definition, "Agent configuration", fields=_AGENT_FIELDS)
    sampling(definition, model.output_limit)
    declared = {str(i["name"]) for i in parameters(definition)}
    _check_presentation(definition)
    system, initial = prompts(definition)
    problems = []
    if not system.strip():
        problems.append("Add a system prompt.")
    _check_variables(definition, declared, problems)
    _check_tools(definition)
    for reference in sorted(set(REFERENCE.findall(system + "\n" + initial)) - declared):
        problems.append(f"Unknown reference {reference}.")
    if definition.get("completion") == "output" and not initial.strip():
        problems.append("Provide an initial user message for structured output.")
    if (
        definition.get("completion") == "output"
        and definition.get("outputType") == "struct"
        and not parameters(definition, "outputFields")
    ):
        problems.append("Add a field to the structured output.")
    else:
        output_schema(definition)
    if is_publishing and problems:
        raise ValidationFailed("Resolve the configuration problems before publishing", details={"problems": problems})
    return problems


def _check_presentation(definition: Values) -> None:
    text(definition.get("welcomeMessage", ""), "welcomeMessage", maximum=2000, is_optional=True)
    for flag in ("citations", "searchDocuments"):
        if type(definition.get(flag, False)) is not bool:
            raise ValidationFailed(f"{flag} must be a boolean")
    suggestions = definition.get("suggestions", [])
    if not isinstance(suggestions, list) or len(suggestions) > 8:
        raise ValidationFailed("A chatbot supports up to eight suggestions")
    for item in suggestions:
        text(item, "suggestion", maximum=500)


def _check_variables(definition: Values, declared: set[str], problems: list[str]) -> None:
    sets: set[str] = set()
    for var in variables(definition):
        key = name(var.get("name"), "variable")
        if key in declared:
            raise ValidationFailed("Input and pre-computed variable names must be unique")
        kind = choice(var.get("kind"), {"object", "objectSet", "count", "sum", "links"}, "variable kind")
        number(var.get("limit", 5), "limit", 1, 20)
        property_list(var)
        if kind in {"object", "objectSet"}:
            name(var.get("objectType"), "object type")
            if kind == "object" or var.get("property"):
                if var.get("input") not in tuple(declared):
                    problems.append(f"Choose a valid input for {key}.")
            if var.get("property"):
                name(var.get("property"), "property")
        elif var.get("source") not in tuple(sets):
            problems.append(f"Choose a previous object variable for {key}.")
        if kind == "sum":
            name(var.get("property"), "property")
        if kind == "links":
            name(var.get("linkType"), "link type")
        if kind in {"object", "objectSet", "links"}:
            sets.add(key)
        declared.add(key)


def _check_tools(definition: Values) -> None:
    seen: set[str] = set()
    for tool in tools(definition):
        key = name(tool.get("name"), "tool")
        kind = choice(tool.get("kind"), {"lookup", "search", "action"}, "tool type")
        if key in seen:
            raise ValidationFailed("Tool names must be unique")
        seen.add(key)
        text(tool.get("description", ""), "description", maximum=500, is_optional=True)
        name(tool.get("objectType"), "object type")
        property_list(tool)
        if kind == "action":
            name(tool.get("actionType"), "action type")


def public_definition(definition: Values) -> Payload:
    return {
        key: definition[key]
        for key in ("inputs", "welcomeMessage", "suggestions", "completion", "outputFields", "outputType", "citations")
        if key in definition
    } | {"hasInitialMessage": bool(definition.get("initialMessage"))}
