"""Caller-scoped tools for the agent loop. An action tool prepares a plan and never applies edits."""

from __future__ import annotations

from dataclasses import dataclass, field

from foundry_lite.application.ports.tool_executor import ToolExecutionRequest, ToolExecutionResult
from foundry_lite.application.services.aip.studio_agent_definition import property_list, tools
from foundry_lite.application.services.aip.studio_context import ContextReader, display_source, object_item
from foundry_lite.application.services.aip.studio_validation import Payload, Values, bounded, json_record, text
from foundry_lite.application.services.aip.tool_broker import (
    ToolBrokerRequest,
    ToolBrokerResult,
    ToolBrokerService,
    ToolSpec,
)
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import PermissionDenied


def _spec(config: Values) -> ToolSpec:
    kind = config["kind"]
    object_type = str(config["objectType"])
    key = "query" if kind == "search" else "objectId"
    fields: Payload = {key: {"type": "string", "minLength": 1, "maxLength": 256}}
    if kind == "action":
        fields["parameters"] = {"type": "object"}
    schema = {"type": "object", "properties": fields, "required": list(fields), "additionalProperties": False}
    permission = "action:execute:" + str(config["actionType"]) if kind == "action" else "object:read"
    action = f" Prepare {config.get('actionType')} for human review. Do not apply edits." if kind == "action" else ""
    return ToolSpec(
        tool_id="studio." + str(config["name"]),
        version="1",
        input_schema=schema,
        output_schema={"type": "object"},
        effect="READ",
        required_permission=permission,
        confirmation_policy="NONE",
        result_classification="internal",
        max_result_items=5,
        description=f"{kind} {object_type}. {config.get('description', '')}{action}",
    )


@dataclass
class StudioBroker:
    """Per-turn broker recording only the results authorized for this caller."""

    service: ToolBrokerService
    reader: ContextReader
    definition: Values
    trace: Payload = field(default_factory=dict)
    sources: list[Payload] = field(default_factory=list)

    def manifest(self) -> tuple[ToolSpec, ...]:
        """Generate the permitted tool schemas from the pinned agent definition."""
        return tuple(_spec(tool) for tool in tools(self.definition))

    def execute(self, ctx: RequestContext, request: ToolBrokerRequest) -> ToolBrokerResult:
        return self.service.execute_with(ctx, request, self._execute)

    def _execute(self, ctx: RequestContext, request: ToolExecutionRequest) -> ToolExecutionResult:
        config = next((t for t in tools(self.definition) if "studio." + str(t["name"]) == request.tool_id), None)
        if config is None:
            raise PermissionDenied("Tool is not configured")
        kind = config["kind"]
        object_type = str(config["objectType"])
        selected = property_list(config)
        args = request.input_json
        if kind == "search":
            query = text(args.get("query"), "query", maximum=256)
            results = self.reader.query.query_objects(object_type, ctx=ctx, limit=5, search_text=query)
            ids = [item["objectId"] for item in results["items"]]
        else:
            ids = [text(args.get("objectId"), "objectId", maximum=256)]
        rows = [self.reader.read_context_object(ctx, object_type, rid, selected) for rid in ids]
        result: Payload = {"items": rows}
        if kind == "action":
            result["plan"] = _plan(config, rows[0], args)
        bounded(result, 12000)
        self.sources = [display_source(object_item(row, f"{ctx.tenant_id}:internal")) for row in rows]
        self.trace = {"name": config["name"], "kind": kind, "arguments": dict(args), "result": result}
        return ToolExecutionResult(output_json=result)


def _plan(config: Values, row: Values, args: Values) -> Payload:
    """Prepare an inert version-checked action for subsequent human review."""
    params = json_record(args.get("parameters"), "parameters")
    bounded(params, 4096)
    return {
        "actionType": config["actionType"],
        "objectType": row["objectType"],
        "objectId": row["objectId"],
        "expectedObjectVersion": row["objectVersion"],
        "parameters": params,
        "status": "requiresReview",
        "applied": False,
    }
