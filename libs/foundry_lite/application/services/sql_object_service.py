"""Run read-only SQL only on the caller's active, visible object records and relation endpoints."""

from __future__ import annotations

from dataclasses import dataclass
from time import monotonic

from foundry_lite.application.ports import ObjectRecordRow, TransactionContext
from foundry_lite.application.ports.compute_adapter import SqlPreviewPlan, SqlSample, TabularRow
from foundry_lite.application.primitives import INPUT_PATTERN
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.object_store.row_policies import row_policy_scope, scoped_filter_ast
from foundry_lite.application.services.object_store.serving_contract import record_scope_object_type_id
from foundry_lite.application.services.ontology_lookup_service import OntologyLookupService
from foundry_lite.application.services.sql_object_catalog import (
    ObjectDefinition,
    Relation,
    SqlObjectCatalog,
    SqlOntology,
)
from foundry_lite.application.services.sql_studio_results import DatasetSqlResult, result_checksum, sample_info
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, PermissionDenied, ValidationFailed

_MAX_ROWS = 10_000


@dataclass(frozen=True)
class _ObjectRows:
    properties: list[TabularRow]
    keys: dict[str, object]


@dataclass(frozen=True)
class _Snapshot:
    conn: TransactionContext
    ctx: RequestContext
    ontology: SqlOntology
    objects: dict[str, _ObjectRows]


class SqlObjectService(CoreService):
    required_dependencies = ("engine", "policy", "compute_adapter", "object_read_repository", "object_index_repository")
    required_collaborators = ("ontology_lookup_service",)
    ontology_lookup_service: OntologyLookupService

    def object_sql_catalog(self, *, ctx: RequestContext) -> SqlObjectCatalog:
        self._require_object_sql_user(ctx)
        with self.engine.begin() as conn:
            return self._visible_sql_ontology(conn, ctx).catalog()

    def query_objects_sql(
        self, sql: str, *, ctx: RequestContext, limit: int = 1000, ontology_version: str | None = None
    ) -> DatasetSqlResult:
        self._require_object_sql_user(ctx)
        if not 1 <= limit <= 1000:
            raise ValidationFailed("object SQL returns at most 1,000 rows")
        started = monotonic()
        template = self.compute_adapter.prepare_object_query(sql)
        references = sorted(set(INPUT_PATTERN.findall(template)))
        if not references:
            raise ValidationFailed("choose at least one ontology table")
        with self.engine.begin() as conn:
            current = self._visible_sql_ontology(conn, ctx)
            if ontology_version is not None and ontology_version != current.version:
                raise ConflictDetected("the active ontology changed. Refresh the object catalog.")
            state = _Snapshot(conn, ctx, current, {})
            samples = tuple(self._object_sql_sample(state, ref) for ref in references)
            if self.ontology_lookup_service._active_ontology_version(conn, ctx)["id"] != current.version:
                raise ConflictDetected("the active ontology changed while reading")
        inputs = [sample_info(item) for item in samples]
        page = self.compute_adapter.preview_sql_samples(SqlPreviewPlan(template, samples, limit, is_studio=True))
        return DatasetSqlResult(
            columns=page["columns"],
            rows=page["rows"],
            hasMore=page["hasMore"],
            inputs=inputs,
            durationMs=round((monotonic() - started) * 1000),
            sampleRows=None,
            outputLimit=limit,
            checksum=result_checksum(sql, page, inputs, None, limit),
            canDownload=False,
        )

    def _require_object_sql_user(self, ctx: RequestContext) -> None:
        if ctx.application_id is not None or ctx.token_scopes or not ctx.actor_user_id.strip():
            raise PermissionDenied("object SQL requires a user")
        self.policy.require(ctx, "ontology:read")
        self.policy.require(ctx, "object:read")

    def _visible_sql_ontology(self, conn: TransactionContext, ctx: RequestContext) -> SqlOntology:
        lookup = self.ontology_lookup_service
        version = lookup._active_ontology_version(conn, ctx)["id"]
        definitions = {
            item["api_name"]: ObjectDefinition(
                item,
                lookup._properties_for_object_type(conn, item["id"]),
                self.policy.masked_property_names(ctx, item["api_name"]),
            )
            for item in lookup._object_types_for_version(conn, ctx, version)
        }
        return SqlOntology(version, definitions, lookup._link_types_for_version(conn, ctx, version))

    def _object_sql_sample(self, state: _Snapshot, ref: str) -> SqlSample:
        source = state.ontology.table(ref)
        rows = (
            self._visible_sql_pairs(state, source)
            if isinstance(source, Relation)
            else self._visible_sql_objects(state, source).properties
        )
        return SqlSample(ref, state.ontology.version, len(rows), source.table()["columns"], rows)

    def _visible_sql_objects(self, state: _Snapshot, obj: ObjectDefinition) -> _ObjectRows:
        key = obj.row["id"]
        if key not in state.objects:
            records = self._visible_object_records(state, obj)
            if len(records) > _MAX_ROWS:
                raise ValidationFailed("object SQL input exceeds 10,000 visible rows")
            columns = obj.columns
            primary = obj.row["primary_key_property"]
            rows = [{field: r["properties"].get(field) for field in columns} for r in records]
            keys = {
                record["object_id"]: row[primary]
                for record, row in zip(records, rows, strict=True)
                if row.get(primary) is not None
            }
            state.objects[key] = _ObjectRows(rows, keys)
        return state.objects[key]

    def _visible_object_records(self, state: _Snapshot, obj: ObjectDefinition) -> list[ObjectRecordRow]:
        ctx = state.ctx
        scope = row_policy_scope(obj.row, ctx.roles, obj.properties)
        if scope.hides_all_rows:
            return []
        self.object_index_repository.active_index_version(
            transaction=state.conn,
            tenant_id=ctx.tenant_id,
            object_type_id=obj.row["id"],
        )
        return self.object_read_repository.query_active_object_rows(
            transaction=state.conn,
            tenant_id=ctx.tenant_id,
            object_type_api_name=obj.row["api_name"],
            filter_ast=scoped_filter_ast(scope, None),
            order_by=(),
            cursor=None,
            limit=_MAX_ROWS + 1,
            object_type_id=record_scope_object_type_id(obj.row),
            property_object_type_id=obj.row["id"],
        )

    def _visible_sql_pairs(self, state: _Snapshot, link: Relation) -> list[TabularRow]:
        sources = self._visible_sql_objects(state, link.source).keys
        targets = self._visible_sql_objects(state, link.target).keys
        pairs = self.object_read_repository.active_relation_pairs(
            transaction=state.conn,
            tenant_id=state.ctx.tenant_id,
            link_type_id=link.row["id"],
            from_ids=list(sources),
            to_ids=list(targets),
            limit=_MAX_ROWS + 1,
        )
        if len(pairs) > _MAX_ROWS:
            raise ValidationFailed("object SQL input exceeds 10,000 visible links")
        left, right = link.keys
        return [{left: sources[a], right: targets[b]} for a, b in pairs]
