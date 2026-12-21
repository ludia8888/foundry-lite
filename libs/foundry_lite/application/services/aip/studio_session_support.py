"""Injected collaborators shared by session commands and queries."""

from __future__ import annotations

from foundry_lite.application.services.aip.action_proposal import ActionProposalService
from foundry_lite.application.services.aip.agent_runtime import AgentRuntimeService
from foundry_lite.application.services.aip.model_gateway import ModelGatewayService
from foundry_lite.application.services.aip.retrieval_orchestrator import RetrievalContentSearch
from foundry_lite.application.services.aip.tool_broker import ToolBrokerService
from foundry_lite.application.services.object_store.links import ObjectLinksService
from foundry_lite.application.services.object_store.query import ObjectQueryService
from foundry_lite.application.services.resource_catalog_service import ResourceCatalogService
from foundry_lite.application.services.runtime_service import RuntimeService
from foundry_lite.application.services.workshop_chat import WorkshopChatAccess as WorkshopChatAccess


class SessionCollaborators:
    """Types for ports wired by CoreService. The session service declares the actual dependency list."""

    resource_catalog_service: ResourceCatalogService
    runtime_service: RuntimeService
    model_gateway_service: ModelGatewayService
    object_query_service: ObjectQueryService
    object_links_service: ObjectLinksService
    content_retrieval_service: RetrievalContentSearch
    tool_broker_service: ToolBrokerService
    action_proposal_service: ActionProposalService
    agent_runtime_service: AgentRuntimeService
