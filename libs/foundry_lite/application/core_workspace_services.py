"""Build the private authoring, exploration and navigation services as a group."""

from __future__ import annotations

from typing import Protocol, TypedDict

from foundry_lite.application.dependencies import CoreDependencies
from foundry_lite.application.services.aip.logic.service import LogicExecutionService
from foundry_lite.application.services.aip.studio_service import StudioService
from foundry_lite.application.services.aip.studio_session_service import StudioSessionService
from foundry_lite.application.services.base import CoreService, build_service
from foundry_lite.application.services.exploration_service import ExplorationService
from foundry_lite.application.services.sql_worksheet_service import SqlWorksheetService
from foundry_lite.application.services.workshop_service import WorkshopService
from foundry_lite.application.services.workspace_navigation_service import WorkspaceNavigationService

__all__ = [
    "ExplorationService",
    "StudioService",
    "StudioSessionService",
    "LogicExecutionService",
    "WorkshopService",
    "WorkspaceNavigationService",
    "SqlWorksheetService",
    "WorkspaceServices",
    "BoundWorkspaceServices",
    "workspace_service_items",
    "create_workspace_services",
]


class WorkspaceServices(TypedDict):
    explorations: ExplorationService
    aip_studio: StudioService
    studio_sessions: StudioSessionService
    logic_functions: LogicExecutionService
    workshop: WorkshopService
    workspace_navigation: WorkspaceNavigationService
    sql_worksheets: SqlWorksheetService


class BoundWorkspaceServices(Protocol):
    @property
    def explorations(self) -> ExplorationService: ...
    @property
    def aip_studio(self) -> StudioService: ...
    @property
    def studio_sessions(self) -> StudioSessionService: ...
    @property
    def logic_functions(self) -> LogicExecutionService: ...
    @property
    def workshop(self) -> WorkshopService: ...
    @property
    def workspace_navigation(self) -> WorkspaceNavigationService: ...
    @property
    def sql_worksheets(self) -> SqlWorksheetService: ...


def workspace_service_items(services: BoundWorkspaceServices) -> list[CoreService]:
    return [
        services.explorations,
        services.aip_studio,
        services.studio_sessions,
        services.logic_functions,
        services.workshop,
        services.workspace_navigation,
        services.sql_worksheets,
    ]


def create_workspace_services(dependencies: CoreDependencies) -> WorkspaceServices:
    return {
        "explorations": build_service(ExplorationService, dependencies),
        "aip_studio": build_service(StudioService, dependencies),
        "studio_sessions": build_service(StudioSessionService, dependencies),
        "logic_functions": build_service(LogicExecutionService, dependencies),
        "workshop": build_service(WorkshopService, dependencies),
        "workspace_navigation": build_service(WorkspaceNavigationService, dependencies),
        "sql_worksheets": build_service(SqlWorksheetService, dependencies),
    }
