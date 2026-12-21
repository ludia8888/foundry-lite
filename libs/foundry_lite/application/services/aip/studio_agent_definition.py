"""Agent Builder and Chatbot Studio definitions and publish-time checks."""

from __future__ import annotations

from foundry_lite.application.services.aip import studio_selections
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
from foundry_lite.application.services.aip.thread_settings import selection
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
    "placeholder",
    "citations",
    "searchDocuments",
    "pdfContext",
}
_VARIABLE_FIELDS = {"name", "kind", "objectType", "input", "property", "source", "limit", "linkType", "properties"}
_TOOL_FIELDS = {"kind", "name", "objectType", "actionType", "description", "properties"}


def variables(definition: Values) -> tuple[Payload, ...]:
    return records(definition, "variables", limit=12, fields=_VARIABLE_FIELDS)


def tools(definition: Values) -> tuple[Payload, ...]:
    return records(definition, "tools", limit=12, fields=_TOOL_FIELDS)


def property_list(item: Values) -> tuple[str, ...]:
    """Validate the projection before passing any property name to object lookup."""
    selected = item.get("properties", [])
    if not isinstance(selected, list) or len(selected) > 64:
        raise ValidationFailed("Choose at most 64 properties")
    return tuple(name(key, "property") for key in selected)


def check_definition(definition: Payload, model: ModelChoice, *, is_publishing: bool) -> list[str]:
    """Return editable draft problems and enforce them when executing or publishing."""
    json_record(definition, "Agent configuration", fields=_AGENT_FIELDS)
    sampling(definition, model.output_limit)
    declared = {str(i["name"]) for i in parameters(definition)}
    selection(definition)
    _check_presentation(definition)
    system, initial = prompts(definition)
    problems = []
    if not system.strip():
        problems.append("Add a system prompt.")
    _check_variables(definition, declared, problems)
    _check_tools(definition)
    for reference in sorted(set(REFERENCE.findall(system + "\n" + initial)) - declared):
        problems.append(f"Unknown reference {reference}.")
    _check_output(definition, initial, problems)
    if is_publishing and problems:
        raise ValidationFailed("Resolve the configuration problems before publishing", details={"problems": problems})
    return problems


def _check_output(definition: Values, initial: str, problems: list[str]) -> None:
    """Let authors save an incomplete output definition but block testing and publication."""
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


def _check_presentation(definition: Values) -> None:
    text(definition.get("welcomeMessage", ""), "welcomeMessage", maximum=2000, is_optional=True)
    text(definition.get("placeholder", ""), "placeholder", maximum=300, is_optional=True)
    for flag in ("citations", "searchDocuments"):
        if type(definition.get(flag, False)) is not bool:
            raise ValidationFailed(f"{flag} must be a boolean")
    suggestions = definition.get("suggestions", [])
    if not isinstance(suggestions, list) or len(suggestions) > 10:
        raise ValidationFailed("A chatbot supports up to ten suggestions")
    for item in suggestions:
        text(item, "suggestion", maximum=500)


def _check_variables(definition: Values, declared: set[str], problems: list[str]) -> None:
    """Walk the pre-computation chain in declaration order so forward references are rejected."""
    sets: set[str] = set()
    for var in variables(definition):
        key = name(var.get("name"), "variable")
        if key in declared:
            raise ValidationFailed("Input and pre-computed variable names must be unique")
        kind = choice(var.get("kind"), {"object", "objectSet", "selection", "count", "sum", "links"}, "variable kind")
        number(var.get("limit", 5), "limit", 1, 20)
        property_list(var)
        if kind in {"object", "objectSet", "selection"}:
            _object_input(var, declared, key, problems)
        elif var.get("source") not in tuple(sets):
            problems.append(f"Choose a previous object variable for {key}.")
        if kind == "sum":
            name(var.get("property"), "property")
        if kind == "links":
            name(var.get("linkType"), "link type")
        if kind in {"object", "objectSet", "links", "selection"}:
            sets.add(key)
        declared.add(key)


def _object_input(var: Values, declared: set[str], key: str, problems: list[str]) -> None:
    """Check scalar bindings before a variable is added to its own scope."""
    name(var.get("objectType"), "object type")
    if var["kind"] == "selection" and var.keys() - {"name", "kind", "objectType", "properties", "limit"}:
        raise ValidationFailed("Object selection variables only accept an application selection")
    if var["kind"] == "object" or var.get("property"):
        if var.get("input") not in tuple(declared):
            problems.append(f"Choose a valid input for {key}.")
    if var.get("property"):
        name(var.get("property"), "property")


def _check_tools(definition: Values) -> None:
    """Limit the model to declared tools with unique names and supported effects."""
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
    """Project the form and conversation settings without revealing the system prompt."""
    return (
        {
            key: definition[key]
            for key in (
                "inputs",
                "welcomeMessage",
                "suggestions",
                "placeholder",
                "completion",
                "outputFields",
                "outputType",
                "citations",
            )
            if key in definition
        }
        | {"hasInitialMessage": bool(definition.get("initialMessage"))}
        | selection_interface(definition)
    )


def selection_interface(definition: Values) -> Payload:
    """Share the minimum inputs required by an embedding application."""
    slots = studio_selections.declared(definition)
    return {"selectionInputs": slots} if slots else {}
