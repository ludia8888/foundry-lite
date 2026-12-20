"""Read-only SQL access to the current user's published ontology and object storage."""

from __future__ import annotations

from foundry_lite.application.services.sql_object_catalog import SqlObjectCatalog
from foundry_lite.application.services.sql_object_service import SqlObjectService
from foundry_lite.application.services.sql_studio_results import DatasetSqlResult
from foundry_lite.domain.context import RequestContext


class SqlObjects:
    def __init__(self, service: SqlObjectService) -> None:
        self._service = service

    def object_sql_catalog(self, *, ctx: RequestContext) -> SqlObjectCatalog:
        return self._service.object_sql_catalog(ctx=ctx)

    def query_objects_sql(
        self, sql: str, *, ctx: RequestContext, limit: int = 1000, ontology_version: str | None = None
    ) -> DatasetSqlResult:
        return self._service.query_objects_sql(sql, ctx=ctx, limit=limit, ontology_version=ontology_version)
