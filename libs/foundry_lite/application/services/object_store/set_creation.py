"""Create one authorized object set per actor-bound request, with an ID-only receipt."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass

from foundry_lite.application.ports import ObjectSetRecord, ObjectSetRepository, ObjectTypeRow, TransactionContext
from foundry_lite.application.primitives import _new_id, _now
from foundry_lite.application.services.object_store.set_links import link_types_by_api_name, require_link_read_scope
from foundry_lite.application.services.object_store.set_protocols import (
    SetLinkScopeBoundary,
    SetOntologyLookup,
    SetRuntimeBoundary,
)
from foundry_lite.application.services.object_store.set_semantics import NormalizedObjectSetDefinition
from foundry_lite.application.services.object_store.set_validation import (
    ObjectSetPolicy,
    normalize_object_set_definition,
    validate_object_set_definition,
)
from foundry_lite.application.services.resource_catalog_access import ResourceCatalogAccessHost
from foundry_lite.application.services.resource_catalog_commands import execute_once
from foundry_lite.application.services.write_traffic_gate import require_write_open
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, ValidationFailed


def require_set_change(runtime: SetRuntimeBoundary, ctx: RequestContext, operation: str, ref: str) -> None:
    runtime._require_or_audit(ctx, "object:set:manage", "object_set", ref)
    require_write_open(runtime, ctx, operation, "object_set", ref)


@dataclass(frozen=True)
class SetWrite:
    name: str
    type_name: str
    kind: str
    normalized: NormalizedObjectSetDefinition

    def request(self, ttl_seconds: int | None) -> dict[str, object]:
        # An absolute expiry changes on every retry. The requested lifetime is stable.
        return {
            "name": self.name,
            "objectType": self.type_name,
            "setType": self.kind,
            "definition": self.normalized["definition"],
            "visibility": self.normalized["visibility"],
            "ttlSeconds": ttl_seconds,
        }


@dataclass(frozen=True)
class SetSource:
    name: str
    type_name: str
    set_type: str
    definition: Mapping[str, object] | None
    object_ids: list[str] | None
    filter_ast: Mapping[str, object] | None
    visibility: str | None
    access_scope: str | None
    lifecycle: str | None
    ttl_seconds: int | None

    def normalized_write(self) -> SetWrite:
        normalized = normalize_object_set_definition(
            self.name,
            set_type=self.set_type,
            definition=self.definition,
            object_ids=self.object_ids,
            filter_ast=self.filter_ast,
            visibility=self.visibility,
            access_scope=self.access_scope,
            lifecycle=self.lifecycle,
            ttl_seconds=self.ttl_seconds,
        )
        return SetWrite(self.name.strip(), self.type_name, self.set_type, normalized)


@dataclass(frozen=True)
class ObjectSetCreator:
    repository: ObjectSetRepository
    runtime: SetRuntimeBoundary
    catalog: ResourceCatalogAccessHost
    ontology: SetOntologyLookup
    scopes: SetLinkScopeBoundary
    policy: ObjectSetPolicy

    def create(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        source: SetSource,
        idempotency_key: str | None,
    ) -> str:
        if idempotency_key is not None:
            if not idempotency_key.strip() or len(idempotency_key) > 200 or "\x00" in idempotency_key:
                raise ValidationFailed("invalid idempotency key")
            self.repository.lock_create(transaction=conn, tenant_id=ctx.tenant_id, key=idempotency_key)
        change = source.normalized_write()
        object_type = self._validate(conn, ctx, change)
        if idempotency_key is None:
            return self._insert(conn, ctx, object_type, change, _now())
        response = execute_once(
            self.catalog,
            conn,
            ctx,
            "object_sets.create",
            idempotency_key,
            change.request(source.ttl_seconds),
            lambda transaction, actor, now: {"setId": self._insert(transaction, actor, object_type, change, now)},
        )
        return str(response["setId"])

    def _validate(self, conn: TransactionContext, ctx: RequestContext, change: SetWrite) -> ObjectTypeRow:
        object_type = self.ontology._active_object_type(conn, ctx, change.type_name)
        validate_object_set_definition(
            conn,
            ctx,
            object_type,
            change.normalized,
            object_set_repository=self.repository,
            ontology_service=self.ontology,
            policy=self.policy,
            link_types_by_api=lambda connection, request_ctx: link_types_by_api_name(
                self.ontology, connection, request_ctx
            ),
            require_link_read=lambda request_ctx, link_api: require_link_read_scope(self.scopes, request_ctx, link_api),
        )
        return object_type

    def _insert(
        self, conn: TransactionContext, ctx: RequestContext, object_type: ObjectTypeRow, change: SetWrite, now: str
    ) -> str:
        set_id = _new_id("oset")
        self.repository.create_object_set(
            transaction=conn,
            record=ObjectSetRecord(
                set_id=set_id,
                tenant_id=ctx.tenant_id,
                name=change.name,
                object_type_id=object_type["id"],
                set_type=change.kind,
                definition=change.normalized["definition"],
                visibility=change.normalized["visibility"],
                owner_user_id=ctx.actor_user_id,
                expires_at=change.normalized["expires_at"],
                created_at=now,
            ),
        )
        self._record_creation(conn, ctx, change, set_id)
        return set_id

    def _record_creation(self, conn: TransactionContext, ctx: RequestContext, change: SetWrite, set_id: str) -> None:
        event_ref = {"name": change.name, "objectType": change.type_name, "setType": change.kind}
        self.runtime._audit(
            conn,
            ctx,
            event_type="object_set.created",
            resource_type="object_set",
            resource_id=set_id,
            action="create",
            after_ref=event_ref,
        )
        event_id = self.runtime._outbox(
            conn,
            ctx,
            "object_set.created",
            "object_set",
            set_id,
            event_ref,
            idempotency_key=set_id,
            correlation_id=ctx.request_id,
        )
        if event_id is None:
            raise ConflictDetected("could not record the object set creation event")
