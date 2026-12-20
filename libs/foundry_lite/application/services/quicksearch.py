"""Read-only, bounded Quicksearch across the resources a principal can already open."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import cast

from foundry_lite.application.ports.dataset_repository import DatasetSearchRow
from foundry_lite.application.ports.ontology_definitions import OntologyCatalogObject
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.dataset.serving_projection import serving_fieldnames
from foundry_lite.application.services.dataset.serving_security import require_dataset_serving_access
from foundry_lite.application.services.object_store.query import ObjectQueryService
from foundry_lite.application.services.ontology_catalog_service import OntologyCatalogService
from foundry_lite.application.services.quicksearch_results import (
    QuicksearchResult,
    SearchHit,
    SearchOptions,
    SearchResults,
    checked_object_scope,
    dataset_hit,
    file_hit,
    object_hit,
    object_predicate,
    object_type_hit,
    project_hit,
    visible_projects,
)
from foundry_lite.application.services.resource_catalog_service import ResourceCatalogService
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import NotFound, PermissionDenied, ValidationFailed

MAX_SEARCH_DATASETS = 1000
MAX_OBJECT_TYPES = 16
MAX_OBJECTS_PER_TYPE = 40


class QuicksearchService(CoreService):
    """Compose existing authorized reads. No catalog registration, backfill or content indexing."""

    required_dependencies = ("policy", "dataset_repository")
    required_collaborators = (
        "object_query_service",
        "ontology_catalog_service",
        "resource_catalog_service",
    )
    object_query_service: ObjectQueryService
    ontology_catalog_service: OntologyCatalogService
    resource_catalog_service: ResourceCatalogService

    def query_quicksearch(self, options: SearchOptions, *, ctx: RequestContext) -> QuicksearchResult:
        if len(options.query) > 256 or not 1 <= options.limit <= 200:
            raise ValidationFailed("invalid quicksearch query length or limit")
        scope = checked_object_scope(options)
        results = SearchResults(options)
        # Application credentials must never obtain the tenant-wide file or dataset registry.
        if ctx.application_id is None and scope is None:
            files = self._visible_files(ctx, results)
            self._datasets(ctx, results, files)
        if not options.requires_catalog_item:
            self._objects(ctx, results, scope)
        return results.payload()

    def _visible_files(self, ctx: RequestContext, results: SearchResults) -> dict[str, SearchHit]:
        projects = visible_projects(self.resource_catalog_service.list_projects(ctx=ctx))
        if not results.options.is_trash_only:
            for item in projects.values():
                results.add(project_hit(item))
        data = self.resource_catalog_service.list_resources(
            ctx=ctx, project_id=None, folder_id=None, include_trashed=results.options.is_trash_only
        )
        datasets: dict[str, SearchHit] = {}
        for row in cast(Sequence[Mapping[str, object]], data["items"]):
            if (row["status"] == "trashed") != results.options.is_trash_only:
                continue
            project = projects.get(str(row["projectId"]))
            if project is None:
                continue
            hit = file_hit(row, project)
            if hit["category"] == "datasets":
                datasets[hit["ref"]] = hit
                continue
            results.add(hit)
        return datasets

    def _datasets(self, ctx: RequestContext, results: SearchResults, files: Mapping[str, SearchHit]) -> None:
        if not self.policy.decide(ctx, "dataset:read").allowed:
            return
        datasets = self.dataset_repository.list_dataset_search_rows(
            tenant_id=ctx.tenant_id, limit=MAX_SEARCH_DATASETS + 1
        )
        if len(datasets) > MAX_SEARCH_DATASETS:
            results.is_limited = True
        for dataset in datasets[:MAX_SEARCH_DATASETS]:
            if dataset["version_id"] and not dataset["transaction_id"]:
                continue
            ref = f"{dataset['namespace']}.{dataset['name']}"
            file = files.get(ref) or files.get(dataset["id"])
            if not file and results.options.requires_catalog_item:
                continue
            try:
                columns = self._dataset_columns(ctx, results, dataset)
            except PermissionDenied:
                continue
            results.add(dataset_hit(dataset, ref, file), columns)

    def _dataset_columns(self, ctx: RequestContext, results: SearchResults, dataset: DatasetSearchRow) -> list[str]:
        require_dataset_serving_access(
            ctx=ctx,
            policy=self.policy,
            classification=dataset["classification"],
            transaction_metadata={"securityContract": dataset["security_contract"]},
            version_id=dataset["version_id"] or "",
        )
        if results.options.mode != "full" or not results.options.query:
            return []
        fields = serving_fieldnames(dataset["serving_columns"], dataset["schema_columns"])
        masked = self.policy.masked_column_names(ctx)
        return [name for name in fields if name not in masked]

    def _objects(self, ctx: RequestContext, results: SearchResults, scope: frozenset[str] | None) -> None:
        if not self.policy.decide(ctx, "object:read").allowed:
            return
        try:
            catalog = self.ontology_catalog_service.release_active_catalog(ctx=ctx)
        except (NotFound, PermissionDenied):
            return
        types = [item for item in catalog["objectTypes"] if not item["config"].get("isSystem")]
        if scope is not None:
            types = [item for item in types if item["apiName"] in scope]
        self._search_types(ctx, results, types, is_scoped=scope is not None)

    def _search_types(
        self,
        ctx: RequestContext,
        results: SearchResults,
        types: Sequence[OntologyCatalogObject],
        *,
        is_scoped: bool,
    ) -> None:
        scanned = 0
        for item in types:
            try:
                self.object_query_service._require_object_read_scope(ctx, item["apiName"])
                if not is_scoped:
                    results.add(object_type_hit(item))
                if not results.options.query:
                    continue
                if not is_scoped and scanned >= MAX_OBJECT_TYPES:
                    results.is_limited = True
                    continue
                self._object_instances(ctx, results, item)
                scanned += 1
            except (PermissionDenied, NotFound):
                continue

    def _object_instances(self, ctx: RequestContext, results: SearchResults, item: OntologyCatalogObject) -> None:
        api_name = item["apiName"]
        masked = self.policy.masked_property_names(ctx, api_name)
        predicate = object_predicate(item, results.options, masked)
        if not predicate:
            return
        response = self.object_query_service.query_objects(
            api_name, ctx=ctx, filter_ast=predicate, limit=min(results.options.limit, MAX_OBJECTS_PER_TYPE)
        )
        if response["nextCursor"]:
            results.is_limited = True
        for obj in response["items"]:
            hit = object_hit(item, obj, masked)
            results.add(hit, is_object_match=True)
