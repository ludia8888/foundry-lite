"""Read an explicit, authorized object projection for a pinned Ontology function."""

from __future__ import annotations

from dataclasses import dataclass

from foundry_lite.application.ports.tool_executor import ToolExecutionRequest, ToolExecutionResult
from foundry_lite.application.services.aip.studio_context import ContextReader, display_source, object_item
from foundry_lite.application.services.aip.studio_validation import Payload, Values, bounded, json_record, name, text
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import PermissionDenied, ValidationFailed


@dataclass(frozen=True)
class FunctionReads:
    """Server-selected executor. The broker still checks capability, scope, effects and budgets."""

    reader: ContextReader
    arguments: Values
    sources: list[Payload]

    def read(self, ctx: RequestContext, request: ToolExecutionRequest) -> ToolExecutionResult:
        if request.tool_id != "ontology.get_object":
            raise PermissionDenied("Choose a supported read-only Ontology function")
        args = json_record(request.input_json, "function tool", fields={"object_type", "object_id", "property_names"})
        object_type = name(args.get("object_type"), "object type")
        object_id = text(args.get("object_id"), "object ID", maximum=500)
        if self.arguments.get("objectId", object_id) != object_id:
            raise ValidationFailed("The fixed object does not match this input")
        fields = args.get("property_names")
        if not isinstance(fields, list) or not 1 <= len(fields) <= 32:
            raise ValidationFailed("Select the properties to read")
        props = tuple(name(p, "property") for p in fields)
        row = self.reader.read_context_object(ctx, object_type, object_id, props)
        bounded(row, 4096)
        source = object_item(row, f"{ctx.tenant_id}:internal")
        self.sources.append(display_source(source))
        return ToolExecutionResult(output_json=row, result_ref=source.context_id)


def select_output(data: Values, key: object) -> object:
    """Only expose values, never broker envelopes, execution IDs or hashes as function results."""
    if set(data) == {"value"}:
        output = data["value"]
        if not isinstance(output, dict):
            if key is None or key == "value":
                return output
            raise ValidationFailed("Select the single output value")
        fields = json_record(output, "output")
    elif "toolCallId" in data:
        if data.get("status") != "succeeded":
            raise ValidationFailed("Function tool did not complete")
        obj = json_record(data.get("output"), "object read")
        fields = json_record(obj.get("properties"), "function properties")
    else:
        fields = dict(data)
    return _property(fields, key)


def _property(fields: Values, key: object) -> object:
    if key is None:
        key = "value" if "value" in fields else next(iter(fields), None) if len(fields) == 1 else None
    if not isinstance(key, str) or key not in fields:
        raise ValidationFailed("Select an output property from this function")
    return fields[key]
