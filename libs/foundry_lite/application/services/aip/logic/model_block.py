"""Execute a single Use LLM block through the real governed Model Gateway and tool broker."""

from __future__ import annotations

from dataclasses import dataclass

from foundry_lite.application.services.aip import studio_run
from foundry_lite.application.services.aip.agent_runtime import AgentRuntimeService
from foundry_lite.application.services.aip.agent_runtime_ledger import new_ai_run_id
from foundry_lite.application.services.aip.logic.execution import Invocation, Returned
from foundry_lite.application.services.aip.logic.model_prompt import model_turn
from foundry_lite.application.services.aip.logic.run_plan import Selected
from foundry_lite.application.services.aip.studio_context import ContextReader
from foundry_lite.application.services.aip.studio_validation import Payload, json_record, records
from foundry_lite.application.services.aip.tool_broker import ToolBrokerService
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ValidationFailed


@dataclass(frozen=True)
class Runtime:
    reader: ContextReader
    tools: ToolBrokerService
    agents: AgentRuntimeService

    def run(
        self,
        ctx: RequestContext,
        call: Invocation,
        choice: Selected,
        session: str,
        sources: list[Payload],
        evidence: list[Payload],
        run_ids: list[str],
    ) -> Returned:
        """A returned model value must meet the declared type and citation schema."""
        model_id = new_ai_run_id()
        turn = model_turn(choice, call, session, model_id, sources)
        run_ids.append(model_id)
        result = studio_run.run_turn(ctx, turn, self.reader, self.tools, self.agents)
        if result.status == "failed":
            raise ValidationFailed(
                "The model did not return a permitted response", details={"reason": result.data.get("reason")}
            )
        response = result.data
        evidence.extend(records(response, "sources", limit=32))
        output = response.get("output")
        answer = json_record(output, "model output").get("value") if output is not None else response.get("message")
        details: Payload = {
            "modelAlias": choice.model.alias,
            "systemPrompt": call.block.settings["systemPrompt"],
            "tools": call.block.settings.get("tools", []),
            "modelRunId": model_id,
            "references": response.get("references", []),
            "tool": response.get("tool"),
        }
        return Returned(answer, details)
