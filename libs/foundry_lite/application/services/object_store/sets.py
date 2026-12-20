"""Application service helpers for sets workflows."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import cast

from foundry_lite.application.ports import (
    ObjectReadRepository,
    ObjectSetPayload,
    ObjectSetQueryResult,
    ObjectSetRow,
    ObjectSetSummaries,
    TransactionContext,
)
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.object_store.row_policies import row_policy_scope, row_visible
from foundry_lite.application.services.object_store.set_creation import ObjectSetCreator, SetSource, require_set_change
from foundry_lite.application.services.object_store.set_links import (
    link_types_by_api_name,
    require_link_read_scope,
)
from foundry_lite.application.services.object_store.set_members import (
    collect_dynamic_object_set_members,
    collect_static_object_set_members,
    resolve_search_around_object_ids,
)
from foundry_lite.application.services.object_store.set_protocols import (
    SetLinkScopeBoundary,
    SetObjectQuery,
    SetOntologyLookup,
    SetRuntimeBoundary,
)
from foundry_lite.application.services.object_store.set_rows import (
    object_set_summaries,
    object_set_summary,
    object_type_by_id,
)
from foundry_lite.application.services.object_store.set_search_around import (
    require_matching_result_type,
    require_search_around_link_reads,
    resolve_search_around_result_type,
    search_around_parts,
    search_around_payload,
    search_around_source_ids,
    transient_search_around_row,
)
from foundry_lite.application.services.object_store.set_semantics import (
    ObjectSetMembers,
    can_read_object_set,
    object_set_is_expired,
)
from foundry_lite.application.services.resource_catalog_access import ResourceCatalogAccessHost
from foundry_lite.application.services.workspace_identity import require_workspace_user
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import NotFound


class ObjectSetsService(CoreService):
    required_dependencies = ("engine", "policy", "object_set_repository", "object_read_repository")
    required_collaborators = (
        "object_query_service",
        "resource_catalog_service",
        "ontology_service",
        "osdk_application_service",
        "runtime_service",
    )
    resource_catalog_service: ResourceCatalogAccessHost
    object_query_service: SetObjectQuery
    object_read_repository: ObjectReadRepository
    ontology_service: SetOntologyLookup
    osdk_application_service: SetLinkScopeBoundary
    runtime_service: SetRuntimeBoundary

    def create_object_set(
        self,
        name: str,
        object_type_api_name: str,
        *,
        set_type: str,
        ctx: RequestContext | None = None,
        definition: Mapping[str, object] | None = None,
        object_ids: list[str] | None = None,
        filter_ast: Mapping[str, object] | None = None,
        visibility: str | None = None,
        access_scope: str | None = None,
        lifecycle: str | None = None,
        ttl_seconds: int | None = None,
        idempotency_key: str | None = None,
    ) -> ObjectSetPayload:
        ctx = ctx or RequestContext()
        require_set_change(self.runtime_service, ctx, "create_object_set", name)
        creator = self._set_creator(ctx, object_type_api_name, idempotency_key)
        with self.engine.begin() as conn:
            source = SetSource(
                name=name,
                type_name=object_type_api_name,
                set_type=set_type,
                definition=definition,
                object_ids=object_ids,
                filter_ast=filter_ast,
                visibility=visibility,
                access_scope=access_scope,
                lifecycle=lifecycle,
                ttl_seconds=ttl_seconds,
            )
            set_id = creator.create(conn, ctx, source, idempotency_key)
            # The receipt only names a set. Recompute visible members under the current request.
            return self._object_set_payload(conn, ctx, set_id, include_items=True)

    def _set_creator(
        self, ctx: RequestContext, object_type_api_name: str, idempotency_key: str | None
    ) -> ObjectSetCreator:
        if idempotency_key is not None:
            self.policy.require(ctx, "object:read")
            self.osdk_application_service.require_resource_scope(
                ctx, resource_type="object", resource_api_name=object_type_api_name, operation="read"
            )
        return ObjectSetCreator(
            repository=self.object_set_repository,
            runtime=self.runtime_service,
            catalog=self.resource_catalog_service,
            ontology=self.ontology_service,
            scopes=self.osdk_application_service,
            policy=self.policy,
        )

    def get_object_set(
        self,
        set_id: str,
        *,
        ctx: RequestContext | None = None,
        include_items: bool = True,
    ) -> ObjectSetPayload:
        ctx = ctx or RequestContext()
        self.policy.require(ctx, "object:read")
        with self.engine.begin() as conn:
            row = self._visible_object_set_row(conn, ctx, set_id)
            if row is None:
                raise NotFound("object set not found", details={"object_set_id": set_id})
            return self._object_set_payload_from_row(conn, ctx, row, include_items=include_items)

    def query_object_set_summaries(
        self, *, ctx: RequestContext, object_type_api_name: str | None = None
    ) -> ObjectSetSummaries:
        require_workspace_user(ctx)
        self.policy.require(ctx, "object:read")
        with self.engine.begin() as conn:
            rows = self._visible_object_set_rows(conn, ctx, object_type_api_name=object_type_api_name)
            return object_set_summaries(self.object_set_repository, conn, ctx, rows)

    def query_object_sets(
        self,
        *,
        ctx: RequestContext | None = None,
        object_type_api_name: str | None = None,
    ) -> ObjectSetQueryResult:
        ctx = ctx or RequestContext()
        self.policy.require(ctx, "object:read")
        with self.engine.begin() as conn:
            rows = self._visible_object_set_rows(conn, ctx, object_type_api_name=object_type_api_name)
            return {"items": [self._object_set_payload_from_row(conn, ctx, row, include_items=False) for row in rows]}

    def cleanup_expired_object_sets(self, *, ctx: RequestContext | None = None) -> dict[str, int]:
        ctx = ctx or RequestContext()
        require_set_change(self.runtime_service, ctx, "cleanup_expired_object_sets", "expired")
        with self.engine.begin() as conn:
            rows = self.object_set_repository.object_sets(transaction=conn, tenant_id=ctx.tenant_id)
            expired_ids = [row["id"] for row in rows if object_set_is_expired(row)]
            if expired_ids:
                self.object_set_repository.delete_object_sets(
                    transaction=conn,
                    tenant_id=ctx.tenant_id,
                    set_ids=expired_ids,
                )
                self.runtime_service._audit(
                    conn,
                    ctx,
                    event_type="object_set.expired_deleted",
                    resource_type="object_set",
                    resource_id=None,
                    action="cleanup",
                    after_ref={"deleted": len(expired_ids), "set_ids": expired_ids},
                )
                self.runtime_service._outbox(
                    conn,
                    ctx,
                    "object_set.expired_deleted",
                    "object_set",
                    "expired",
                    {"deleted": len(expired_ids), "setIds": expired_ids},
                    idempotency_key=f"object_set.cleanup:{ctx.request_id}",
                    correlation_id=ctx.request_id,
                )
            return {"deleted": len(expired_ids)}

    def resolve_search_around(
        self,
        from_object_type_api_name: str,
        link_types: Sequence[str],
        *,
        ctx: RequestContext | None = None,
        filter_ast: Mapping[str, object] | None = None,
        include_items: bool = True,
    ) -> dict[str, object]:
        """Resolve a traversal chain without persisting an ObjectSet row."""
        ctx = ctx or RequestContext()
        self.policy.require(ctx, "object:read")
        hops = [{"link": link_type} for link_type in link_types]
        with self.engine.begin() as conn:
            link_type_rows = link_types_by_api_name(self.ontology_service, conn, ctx)
            result_type = resolve_search_around_result_type(
                from_object_type_api_name,
                hops,
                link_type_rows,
                lambda link_api: require_link_read_scope(self.osdk_application_service, ctx, link_api),
            )
            row = transient_search_around_row(from_object_type_api_name, filter_ast, hops)
            object_ids, items = self._search_around_object_set_members(conn, ctx, result_type, row, include_items)
        return search_around_payload(
            result_type, from_object_type_api_name, link_types, object_ids, items, include_items
        )

    def _object_set_payload(
        self, conn: TransactionContext, ctx: RequestContext, set_id: str, *, include_items: bool
    ) -> ObjectSetPayload:
        row = self._visible_object_set_row(conn, ctx, set_id)
        if row is None:
            raise NotFound("object set not found", details={"object_set_id": set_id})
        return self._object_set_payload_from_row(conn, ctx, row, include_items=include_items)

    def _object_set_payload_from_row(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        row: ObjectSetRow,
        *,
        include_items: bool,
    ) -> ObjectSetPayload:
        object_type = object_type_by_id(self.object_set_repository, conn, ctx, row["object_type_id"])
        self.osdk_application_service.require_resource_scope(
            ctx, resource_type="object", resource_api_name=object_type["api_name"], operation="read"
        )
        object_ids, items = self._object_set_members(conn, ctx, object_type["api_name"], row, include_items)
        payload: ObjectSetPayload = {
            **object_set_summary(row, object_type["api_name"]),
            # A stored snapshot can include members outside this reader's row policy.
            "definition": {"ids": list(object_ids)} if row["set_type"] == "static" else row["definition"],
            "visibility": row["visibility"],
            "ownerUserId": row["owner_user_id"],
            "expiresAt": row["expires_at"],
            "objectIds": object_ids,
        }
        if include_items:
            payload["items"] = items
        return payload

    def _object_set_members(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        object_type_api_name: str,
        row: ObjectSetRow,
        include_items: bool,
    ) -> ObjectSetMembers:
        if row["set_type"] == "static":
            return self._static_object_set_members(conn, ctx, object_type_api_name, row, include_items)
        if row["set_type"] == "search_around":
            return self._search_around_object_set_members(conn, ctx, object_type_api_name, row, include_items)
        return self._dynamic_object_set_members(ctx, object_type_api_name, row, include_items)

    def _static_object_set_members(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        object_type_api_name: str,
        row: ObjectSetRow,
        include_items: bool,
    ) -> ObjectSetMembers:
        object_ids = list(cast(Sequence[str], row["definition"]["ids"]))
        # Restricted callers load records even for id-only reads: hidden ids never surface.
        object_type = self.ontology_service._active_object_type(conn, ctx, object_type_api_name)
        scope = row_policy_scope(
            object_type,
            ctx.roles,
            self.ontology_service._properties_for_object_type(conn, object_type["id"]),
        )
        if scope.is_unrestricted and not include_items:
            return object_ids, []
        records = {
            record["object_id"]: record
            for record in self.object_set_repository.active_object_records_by_ids(
                transaction=conn,
                tenant_id=ctx.tenant_id,
                object_type_api_name=object_type_api_name,
                object_ids=object_ids,
            )
        }
        return collect_static_object_set_members(
            self.object_query_service,
            object_type_api_name,
            ctx=ctx,
            object_ids=object_ids,
            records=records,
            scope=scope,
            include_items=include_items,
        )

    def _dynamic_object_set_members(
        self,
        ctx: RequestContext,
        object_type_api_name: str,
        row: ObjectSetRow,
        include_items: bool,
    ) -> ObjectSetMembers:
        return collect_dynamic_object_set_members(
            self.object_query_service,
            object_type_api_name,
            ctx=ctx,
            filter_ast=cast(Mapping[str, object], row["definition"]["filter"]),
            include_items=include_items,
        )

    def _search_around_object_set_members(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        object_type_api_name: str,
        row: ObjectSetRow,
        include_items: bool,
    ) -> ObjectSetMembers:
        source_type, filter_ast, hops = search_around_parts(row["definition"]["searchAround"])
        source_ids = search_around_source_ids(self.object_query_service, ctx, source_type, filter_ast)
        link_types = link_types_by_api_name(self.ontology_service, conn, ctx)
        require_search_around_link_reads(
            hops,
            lambda link_api: require_link_read_scope(self.osdk_application_service, ctx, link_api),
        )
        resolved_type, object_ids = resolve_search_around_object_ids(
            self.object_read_repository,
            transaction=conn,
            tenant_id=ctx.tenant_id,
            from_object_type_api_name=source_type,
            from_object_ids=source_ids,
            hops=hops,
            link_types_by_api=link_types,
            visible_intermediate_ids=lambda name, ids: self._visible_search_around_members(conn, ctx, name, ids, False)[
                0
            ],
        )
        require_matching_result_type(object_type_api_name, resolved_type)
        return self._visible_search_around_members(conn, ctx, object_type_api_name, object_ids, include_items)

    def _visible_search_around_members(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        object_type_api_name: str,
        object_ids: list[str],
        include_items: bool,
    ) -> ObjectSetMembers:
        self.osdk_application_service.require_resource_scope(
            ctx, resource_type="object", resource_api_name=object_type_api_name, operation="read"
        )
        records = {
            record["object_id"]: record
            for record in self.object_set_repository.active_object_records_by_ids(
                transaction=conn,
                tenant_id=ctx.tenant_id,
                object_type_api_name=object_type_api_name,
                object_ids=object_ids,
            )
        }
        object_type = self.ontology_service._active_object_type(conn, ctx, object_type_api_name)
        scope = row_policy_scope(
            object_type,
            ctx.roles,
            self.ontology_service._properties_for_object_type(conn, object_type["id"]),
        )
        visible_ids = [oid for oid in object_ids if oid in records and row_visible(scope, records[oid]["properties"])]
        if not include_items:
            return visible_ids, []
        items = [
            self.object_query_service._object_query_item(ctx, object_type_api_name, records[oid]) for oid in visible_ids
        ]
        return visible_ids, items

    def _visible_object_set_row(
        self, conn: TransactionContext, ctx: RequestContext, set_id: str
    ) -> ObjectSetRow | None:
        normalized = self.object_set_repository.object_set_by_id(
            transaction=conn,
            tenant_id=ctx.tenant_id,
            set_id=set_id,
        )
        if normalized is None or object_set_is_expired(normalized) or not can_read_object_set(ctx, normalized):
            return None
        return normalized

    def _visible_object_set_rows(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        *,
        object_type_api_name: str | None,
    ) -> list[ObjectSetRow]:
        object_type_id = None
        if object_type_api_name is not None:
            object_type = self.ontology_service._active_object_type(conn, ctx, object_type_api_name)
            object_type_id = object_type["id"]
        rows = self.object_set_repository.object_sets(
            transaction=conn,
            tenant_id=ctx.tenant_id,
            object_type_id=object_type_id,
        )
        return [row for row in rows if not object_set_is_expired(row) and can_read_object_set(ctx, row)]
