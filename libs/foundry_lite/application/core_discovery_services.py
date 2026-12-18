"""Construct independently permissioned workspace discovery and lineage services for the composition root."""

from __future__ import annotations

from typing import Protocol, TypedDict

from foundry_lite.application.dependencies import CoreDependencies
from foundry_lite.application.services.base import CoreService, build_service
from foundry_lite.application.services.dataset_lineage import DatasetLineageService
from foundry_lite.application.services.exploration_service import ExplorationService
from foundry_lite.application.services.lineage_file_service import LineageFileService
from foundry_lite.application.services.ontology_discovery_service import OntologyDiscoveryService
from foundry_lite.application.services.ontology_search import OntologySearchService
from foundry_lite.application.services.quicksearch import QuicksearchService
from foundry_lite.application.services.sql_object_service import SqlObjectService
from foundry_lite.application.services.sql_worksheet_service import SqlWorksheetService
from foundry_lite.application.services.workshop_service import WorkshopService

__all__ = [
    "OntologySearchService",
    "OntologyDiscoveryService",
    "QuicksearchService",
    "DatasetLineageService",
    "LineageFileService",
    "SqlObjectService",
    "ExplorationService",
    "WorkshopService",
    "SqlWorksheetService",
    "create_discovery_services",
    "discovery_service_items",
]


class DiscoveryServices(TypedDict):
    ontology_search: OntologySearchService
    ontology_discovery: OntologyDiscoveryService
    quicksearch: QuicksearchService
    dataset_lineage: DatasetLineageService
    lineage_files: LineageFileService
    sql_objects: SqlObjectService
    explorations: ExplorationService
    workshop: WorkshopService
    sql_worksheets: SqlWorksheetService


class BoundDiscoveryServices(Protocol):
    @property
    def ontology_search(self) -> OntologySearchService: ...
    @property
    def ontology_discovery(self) -> OntologyDiscoveryService: ...
    @property
    def quicksearch(self) -> QuicksearchService: ...
    @property
    def dataset_lineage(self) -> DatasetLineageService: ...
    @property
    def lineage_files(self) -> LineageFileService: ...
    @property
    def sql_objects(self) -> SqlObjectService: ...
    @property
    def explorations(self) -> ExplorationService: ...
    @property
    def workshop(self) -> WorkshopService: ...
    @property
    def sql_worksheets(self) -> SqlWorksheetService: ...


def discovery_service_items(services: BoundDiscoveryServices) -> list[CoreService]:
    return [
        services.ontology_search,
        services.ontology_discovery,
        services.quicksearch,
        services.dataset_lineage,
        services.lineage_files,
        services.sql_objects,
        services.explorations,
        services.workshop,
        services.sql_worksheets,
    ]


def create_discovery_services(dependencies: CoreDependencies) -> DiscoveryServices:
    return {
        "ontology_search": build_service(OntologySearchService, dependencies),
        "ontology_discovery": build_service(OntologyDiscoveryService, dependencies),
        "quicksearch": build_service(QuicksearchService, dependencies),
        "dataset_lineage": build_service(DatasetLineageService, dependencies),
        "lineage_files": build_service(LineageFileService, dependencies),
        "sql_objects": build_service(SqlObjectService, dependencies),
        "explorations": build_service(ExplorationService, dependencies),
        "workshop": build_service(WorkshopService, dependencies),
        "sql_worksheets": build_service(SqlWorksheetService, dependencies),
    }
