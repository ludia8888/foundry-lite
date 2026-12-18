"""Repositories backing the interactive workspace share the application's SQL engine."""

from typing import TypedDict

from sqlalchemy.engine import Engine

from foundry_lite.infrastructure.repositories.exploration_repository import SqlAlchemyExplorationRepository
from foundry_lite.infrastructure.repositories.ontology_discovery_repository import SqlAlchemyOntologyDiscoveryRepository
from foundry_lite.infrastructure.repositories.sql_worksheet_repository import SqlAlchemySqlWorksheetRepository
from foundry_lite.infrastructure.repositories.workshop_repository import SqlAlchemyWorkshopRepository

__all__ = ["SqlAlchemyOntologyDiscoveryRepository", "SqlAlchemySqlWorksheetRepository", "workspace_storage"]


class WorkspaceStorage(TypedDict):
    ontology_discovery_repository: SqlAlchemyOntologyDiscoveryRepository
    exploration_repository: SqlAlchemyExplorationRepository
    workshop_repository: SqlAlchemyWorkshopRepository
    sql_worksheet_repository: SqlAlchemySqlWorksheetRepository


def workspace_storage(engine: Engine) -> WorkspaceStorage:
    return WorkspaceStorage(
        ontology_discovery_repository=SqlAlchemyOntologyDiscoveryRepository(engine),
        exploration_repository=SqlAlchemyExplorationRepository(engine),
        workshop_repository=SqlAlchemyWorkshopRepository(engine),
        sql_worksheet_repository=SqlAlchemySqlWorksheetRepository(engine),
    )
