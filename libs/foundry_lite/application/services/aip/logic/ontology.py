"""Use the active Ontology with the caller's permissions. Functions are pinned, edits are previews."""

from __future__ import annotations

from dataclasses import dataclass

from foundry_lite.application.services.action_validation_service import ActionValidationService
from foundry_lite.application.services.aip.logic.execution import Invocation, Returned
from foundry_lite.application.services.aip.logic.function_reads import FunctionReads, select_output
from foundry_lite.application.services.aip.studio_validation import Payload, Values, bounded, json_record, number, text
from foundry_lite.application.services.function_execution_service import FunctionExecutionService
from foundry_lite.application.services.ontology_function_validation import function_logic_blocks, function_tool_specs
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, PermissionDenied, ValidationFailed


@dataclass(frozen=True)
class Ontology:
    """Capability boundary for explicit Apply action and Execute function blocks."""

    functions: FunctionExecutionService
    actions: ActionValidationService

    def version(self, ctx: RequestContext, key: str, required: str) -> Payload:
        row = self.functions.describe_function(key, ctx=ctx)
        function = row["definition"]
        current = str(function.get("version") or "v1")
        if current != required:
            raise ConflictDetected("Function version changed")
        if function.get("runtime") != "logic_dag":
            raise PermissionDenied("Select a Logic DAG function")
        if any(t.effect != "READ" or t.tool_id != "ontology.get_object" for t in function_tool_specs(function)):
            raise PermissionDenied("Use only read-only functions inside Logic")
        if any(b.kind not in {"Input", "Output", "CallFunction", "Condition"} for b in function_logic_blocks(function)):
            raise PermissionDenied("Call functions without nested edits")
        return {"function": key, "version": current, "ontologyVersion": row["ontology_version_id"]}

    def check(self, ctx: RequestContext, dep: Values) -> None:
        ontology, version = self.functions.get_function_pin(str(dep["function"]), ctx=ctx)
        if dep["ontologyVersion"] != ontology or dep["version"] != version:
            raise ConflictDetected("The active Ontology version changed")

    def function(self, ctx: RequestContext, call: Invocation, dep: Values, reads: FunctionReads) -> Returned:
        """Use the exact selected Ontology version after checking roles and operation scope."""
        bounded(call.named, 32768)
        result = self.functions.execute_pinned_function(
            str(dep["function"]),
            function_version=str(dep["version"]),
            ontology_version_id=str(dep["ontologyVersion"]),
            inputs=call.named,
            ctx=ctx,
            read_tool=reads.read,
        )
        output = select_output(result["output"], call.block.settings.get("resultKey"))
        receipt: Payload = {**dep, "runId": result["logicRunId"], "resultHash": result["resultHash"]}
        return Returned(output, {"function": receipt})

    def validate(self, ctx: RequestContext, proposal: Values) -> None:
        """Apply the same permissions, validation and submission criteria as the Action form."""
        proposal_params = json_record(proposal["parameters"], "parameters")
        bounded(proposal_params, 4096)
        validation = self.actions.validate_action(
            str(proposal["actionType"]),
            object_type=str(proposal["objectType"]),
            object_id=text(proposal["objectId"], "object ID", maximum=500),
            expected_object_version=number(proposal["expectedObjectVersion"], "object version"),
            params=proposal_params,
            ctx=ctx,
        )
        if validation["result"] != "VALID":
            raise ValidationFailed("Action does not meet the current submission criteria")

    def action(self, ctx: RequestContext, call: Invocation, model_run: str | None) -> Returned:
        target = json_record(call.args[0], "action target")
        proposal: Payload = {
            "actionType": call.block.settings["actionType"],
            "objectType": target["objectType"],
            "objectId": target["objectId"],
            "expectedObjectVersion": target["objectVersion"],
            "parameters": call.named,
            "status": "requiresReview",
            "applied": False,
            "path": call.path,
            "sourceRun": model_run,
        }
        self.validate(ctx, proposal)
        return Returned([proposal], {"validation": "VALID", "applied": False})
