"""Typed collaborators for Logic execution at the application boundary."""

from __future__ import annotations

from dataclasses import dataclass

from foundry_lite.application.services.action_validation_service import ActionValidationService
from foundry_lite.application.services.aip.action_proposal import ActionProposalService
from foundry_lite.application.services.aip.agent_runtime import AgentRuntimeService
from foundry_lite.application.services.aip.model_gateway import ModelGatewayService
from foundry_lite.application.services.aip.studio_session_service import StudioSessionService
from foundry_lite.application.services.aip.tool_broker import ToolBrokerService
from foundry_lite.application.services.function_execution_service import FunctionExecutionService
from foundry_lite.application.services.resource_catalog_service import ResourceCatalogService
from foundry_lite.application.services.runtime_service import RuntimeService


class Collaborators:
    """Injected by the service container, never populated with request data."""

    studio_session_service: StudioSessionService
    resource_catalog_service: ResourceCatalogService
    runtime_service: RuntimeService
    model_gateway_service: ModelGatewayService
    agent_runtime_service: AgentRuntimeService
    tool_broker_service: ToolBrokerService
    function_execution_service: FunctionExecutionService
    action_validation_service: ActionValidationService
    action_proposal_service: ActionProposalService


@dataclass(frozen=True)
class ExecutionServices:
    """Restricted access for executing already authorized blocks, without file editing or proposal submission."""

    studio_session_service: StudioSessionService
    agent_runtime_service: AgentRuntimeService
    tool_broker_service: ToolBrokerService
