"""Workshop widget bindings are explicit, typed, and limited to the saved application."""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass

from foundry_lite.application.services.aip.studio_selections import declared
from foundry_lite.application.services.aip.studio_validation import (
    Payload,
    Values,
    choice,
    json_record,
    number,
    parameters,
    records,
    text,
)
from foundry_lite.application.services.workshop_bindings import layout_widgets
from foundry_lite.domain.errors import ValidationFailed

_KEYS = {
    "sourceRef",
    "version",
    "showReasoning",
    "inputs",
    "selections",
    "outputs",
    "textbox",
    "lastUser",
    "lastAssistant",
}
_TYPES = {"integer": "number", "double": "number", "boolean": "boolean", "string": "string"}


def _id(value: object) -> str:
    identifier = text(value, "Workshop identifier", maximum=200)
    if identifier.strip() != identifier or identifier in {"__proto__", "constructor", "prototype"}:
        raise ValidationFailed("Invalid Workshop identifier")
    return identifier


def _variables(layout: Values) -> dict[str, str]:
    result: dict[str, str] = {}
    for row in records(layout, "variables", limit=1000):
        key = _id(row.get("id"))
        if key in result:
            raise ValidationFailed("Duplicate application variable identifier")
        result[key] = choice(row.get("type"), {"string", "boolean", "number"}, "variable type")
    return result


def _config(widget: Values) -> Payload | None:
    raw = widget.get("config")
    entry = raw.get("chatbot") if isinstance(raw, dict) else None
    if entry is None:
        return None
    if widget.get("kind") != "aipChatbot":
        raise ValidationFailed("Chatbot configuration requires an AIP Chatbot widget")
    config = json_record(entry, "Chatbot configuration", fields=_KEYS)
    text(config.get("sourceRef"), "published chatbot", maximum=160)
    if "version" in config:
        number(config["version"], "version")
    if type(config.get("showReasoning", False)) is not bool:
        raise ValidationFailed("Show execution details must be a boolean")
    return config


@dataclass(frozen=True)
class Widget:
    """A named chatbot can refer only to variables and to tables on its own page."""

    key: str
    config: Payload
    variables: dict[str, str]
    tables: dict[str, Payload]

    @property
    def ref(self) -> str:
        return str(self.config["sourceRef"])

    @property
    def version(self) -> int | None:
        return number(self.config["version"], "version") if "version" in self.config else None

    def variable(self, key: object, kind: str) -> str:
        identifier = _id(key)
        if self.variables.get(identifier) != _TYPES[kind]:
            raise ValidationFailed("Choose a compatible Workshop variable", details={"type": _TYPES[kind]})
        return identifier

    def table(self, key: object, output: object) -> str:
        table = self.tables.get(_id(key))
        if table is None:
            raise ValidationFailed("Select an object table on the same page")
        mode = choice(output, {"active", "selected"}, "table output")
        if mode == "selected" and table.get("enableMultiSelect") is False:
            raise ValidationFailed("Enable multi-select on the bound table")
        return text(table.get("objectApiName"), "table object type")


def widgets(layout: Payload) -> dict[str, Widget]:
    """Legacy widgets with no bot remain empty and cannot send requests."""
    rows = list(layout_widgets(layout))
    configured = [(idx, row, cfg) for idx, row in rows if (cfg := _config(row)) is not None]
    if not configured:
        return {}
    if len(configured) > 24:
        raise ValidationFailed("Use at most 24 configured chatbot widgets")
    counts = Counter(str(row.get("id")) for _, row in rows)
    variables = _variables(layout)
    tables = _tables(rows, counts)
    result = {}
    for idx, row, config in configured:
        key = _id(row.get("id"))
        if counts[key] != 1:
            raise ValidationFailed("Choose a unique chatbot widget identifier")
        result[key] = Widget(key, config, variables, tables.get(idx, {}))
    return result


def _mapping(widget: Widget, field: str, keys: set[str]) -> Payload:
    return json_record(widget.config.get(field, {}), field, fields=keys)


def _inputs(widget: Widget, definition: Values) -> set[str]:
    fields = {str(p["name"]): str(p["type"]) for p in parameters(definition)}
    objects = {
        str(v.get("input")): v["objectType"] for v in records(definition, "variables") if v.get("kind") == "object"
    }
    reads = set()
    for key, entry in _mapping(widget, "inputs", set(fields)).items():
        spec = json_record(entry, "input binding", fields={"variableId", "tableId"})
        if set(spec) == {"variableId"}:
            reads.add(widget.variable(spec["variableId"], fields[key]))
        elif set(spec) == {"tableId"} and fields[key] == "string":
            api_name = widget.table(spec["tableId"], "active")
            if key in objects and api_name != objects[key]:
                raise ValidationFailed("The selected table has a different object type")
        else:
            raise ValidationFailed("Map an input to one variable or active row identifier")
    return reads


def _selections(widget: Widget, definition: Values) -> None:
    fields = {str(p["name"]): str(p["objectType"]) for p in declared(definition)}
    for key, entry in _mapping(widget, "selections", set(fields)).items():
        spec = json_record(entry, "object set binding", fields={"tableId", "output"})
        if widget.table(spec.get("tableId"), spec.get("output")) != fields[key]:
            raise ValidationFailed("Choose a table matching the application object set")


def _outputs(widget: Widget, definition: Values) -> list[str]:
    kinds: dict[str, str] = {}
    if definition.get("completion") == "output":
        if definition.get("outputType") == "struct":
            kinds = {str(p["name"]): str(p["type"]) for p in parameters(definition, "outputFields")}
        else:
            kinds = {"value": str(definition.get("outputType", "string"))}
    output = _mapping(widget, "outputs", set(kinds))
    return [widget.variable(value, kinds[name]) for name, value in output.items()]


def validate(widget: Widget, definition: Values) -> set[str]:
    """Disallow self-triggered sends and writes that would reset their own running session."""
    reads = _inputs(widget, definition)
    _selections(widget, definition)
    writes = _outputs(widget, definition)
    for label in ("textbox", "lastUser", "lastAssistant"):
        if label in widget.config:
            writes.append(widget.variable(widget.config[label], "string"))
    if len(writes) != len(set(writes)) or not reads.isdisjoint(writes):
        raise ValidationFailed("Use different variables for inputs, text box and outputs")
    return set(writes)


def _tables(rows: list[tuple[int, Payload]], counts: Counter[str]) -> dict[int, dict[str, Payload]]:
    tables: dict[int, dict[str, Payload]] = {}
    for index, item in rows:
        tid = str(item.get("id"))
        if index >= 0 and item.get("kind") == "objectTable" and counts[tid] == 1:
            tables.setdefault(index, {})[tid] = json_record(item.get("config"), "object table")
    return tables
