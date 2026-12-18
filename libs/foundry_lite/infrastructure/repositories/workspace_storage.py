"""Repositories backing the interactive workspace share the application's SQL engine."""

from typing import TypedDict

from sqlalchemy.engine import Engine

from foundry_lite.infrastructure.repositories.exploration_repository import SqlAlchemyExplorationRepository
from foundry_lite.infrastructure.repositories.ontology_discovery_repository import SqlAlchemyOntologyDiscoveryRepository
from foundry_lite.infrastructure.repositories.sql_worksheet_repository import SqlAlchemySqlWorksheetRepository

__all__ = ["SqlAlchemyOntologyDiscoveryRepository", "SqlAlchemySqlWorksheetRepository", "workspace_storage"]


class WorkspaceStorage(TypedDict):
    ontology_discovery_repository: SqlAlchemyOntologyDiscoveryRepository
    exploration_repository: SqlAlchemyExplorationRepository
    sql_worksheet_repository: SqlAlchemySqlWorksheetRepository


def workspace_storage(engine: Engine) -> WorkspaceStorage:
    return WorkspaceStorage(
        ontology_discovery_repository=SqlAlchemyOntologyDiscoveryRepository(engine),
        exploration_repository=SqlAlchemyExplorationRepository(engine),
        sql_worksheet_repository=SqlAlchemySqlWorksheetRepository(engine),
    )
