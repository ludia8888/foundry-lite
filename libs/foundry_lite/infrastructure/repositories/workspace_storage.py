"""Repositories backing the interactive workspace share the application's SQL engine."""

from typing import TypedDict

from sqlalchemy.engine import Engine

from foundry_lite.infrastructure.repositories.aip_studio_repository import SqlAlchemyAipStudioRepository
from foundry_lite.infrastructure.repositories.exploration_repository import SqlAlchemyExplorationRepository
from foundry_lite.infrastructure.repositories.ontology_discovery_repository import SqlAlchemyOntologyDiscoveryRepository
from foundry_lite.infrastructure.repositories.sql_worksheet_repository import SqlAlchemySqlWorksheetRepository
from foundry_lite.infrastructure.repositories.workshop_repository import SqlAlchemyWorkshopRepository
from foundry_lite.infrastructure.repositories.workspace_navigation_repository import (
    SqlAlchemyWorkspaceNavigationRepository,
)

__all__ = ["SqlAlchemyOntologyDiscoveryRepository", "SqlAlchemySqlWorksheetRepository", "workspace_storage"]


class WorkspaceStorage(TypedDict):
    ontology_discovery_repository: SqlAlchemyOntologyDiscoveryRepository
    exploration_repository: SqlAlchemyExplorationRepository
    aip_studio_repository: SqlAlchemyAipStudioRepository
    workshop_repository: SqlAlchemyWorkshopRepository
    workspace_navigation_repository: SqlAlchemyWorkspaceNavigationRepository
    sql_worksheet_repository: SqlAlchemySqlWorksheetRepository


def workspace_storage(engine: Engine) -> WorkspaceStorage:
    return WorkspaceStorage(
        ontology_discovery_repository=SqlAlchemyOntologyDiscoveryRepository(engine),
        exploration_repository=SqlAlchemyExplorationRepository(engine),
        aip_studio_repository=SqlAlchemyAipStudioRepository(engine),
        workshop_repository=SqlAlchemyWorkshopRepository(engine),
        workspace_navigation_repository=SqlAlchemyWorkspaceNavigationRepository(engine),
        sql_worksheet_repository=SqlAlchemySqlWorksheetRepository(engine),
    )
