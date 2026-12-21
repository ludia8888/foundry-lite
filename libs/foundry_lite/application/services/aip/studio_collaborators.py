"""Dependencies shared by authoring and release validation."""

from __future__ import annotations

from foundry_lite.application.services.aip.logic.service import LogicExecutionService
from foundry_lite.application.services.aip.model_gateway import ModelGatewayService
from foundry_lite.application.services.resource_catalog_service import ResourceCatalogService
from foundry_lite.application.services.runtime_service import RuntimeService


class StudioCollaborators:
    """Catalog and execution authorities available to the Studio command path."""

    logic_execution_service: LogicExecutionService
    runtime_service: RuntimeService
    resource_catalog_service: ResourceCatalogService
    model_gateway_service: ModelGatewayService
