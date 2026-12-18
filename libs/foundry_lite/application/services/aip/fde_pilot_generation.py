"""Fence one Pilot generation while the existing services commit their recoverable steps."""

from __future__ import annotations

from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timedelta

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.resource_catalog_repository import ResourceIdempotencyRow
from foundry_lite.application.primitives import _new_id, _utc_now
from foundry_lite.application.services.resource_catalog_access import require_project, resource_by_rid
from foundry_lite.application.services.resource_catalog_payloads import (
    resource_payload,
    resource_request,
    stable_request_hash,
)
from foundry_lite.application.services.resource_catalog_service import ResourceCatalogService
from foundry_lite.application.services.resource_catalog_tree import require_active
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, ValidationFailed

type JsonObject = Mapping[str, object]
_SCOPE = "aip.pilot.generate"
_LEASE = timedelta(minutes=15)


def _request(ctx: RequestContext, plan: JsonObject, project_id: str | None) -> str:
    # Generated files, projections and transport metadata are recompiled on the server.
    return stable_request_hash(
        {
            "actor": ctx.actor_user_id,
            "application": ctx.application_id,
            "servicePrincipal": ctx.originating_service_principal_id,
            "projectId": project_id,
            "applicationName": plan["applicationName"],
            "domainDescription": plan["domainDescription"],
            "domainBrief": plan["domainBrief"],
        }
    )


def _mapping(value: object) -> JsonObject:
    if not isinstance(value, Mapping):
        raise ConflictDetected("incomplete Pilot registration receipt")
    return {str(k): v for k, v in value.items()}


def _registered(
    catalog: ResourceCatalogService, conn: TransactionContext, ctx: RequestContext, key: str, project_id: str | None
) -> dict[str, object] | None:
    receipt = catalog.resource_catalog_repository.idempotency_record(
        transaction=conn, tenant_id=ctx.tenant_id, scope="resources.register", idempotency_key=key + ":pilot-resource"
    )
    if not receipt:
        return None
    saved = _mapping(receipt["response_payload"].get("resource"))
    metadata = _mapping(saved.get("metadata"))
    project = str(saved.get("projectId"))
    if project_id is not None and project_id != project:
        raise ConflictDetected("pilot generation key belongs to another project")
    if saved.get("resourceType") != "pilot_application" or saved.get("sourceSurface") != "ai_fde_pilot":
        raise ConflictDetected("generation key belongs to another resource")
    original = resource_request(
        "pilot_application",
        str(saved["displayName"]),
        project,
        None,
        "ai_fde_pilot",
        str(saved["sourceRef"]),
        str(saved["operationsPath"]),
        metadata,
    )
    request_hash = stable_request_hash({"actor": ctx.actor_user_id, "app": ctx.application_id, "request": original})
    if receipt["request_hash"] != request_hash or metadata.get("pilotIdempotencyKey") != key:
        raise ConflictDetected("pilot generation key belongs to another request")
    row = resource_by_rid(catalog, conn, ctx, str(saved["rid"]))
    require_active(require_project(catalog, conn, ctx, project, "editor")["status"])
    require_active(row["status"])
    if row["project_id"] != project or row["metadata"] != metadata:
        raise ConflictDetected("the Pilot application changed since generation")
    return {**metadata, "resource": resource_payload(row)}


def current_component(catalog: ResourceCatalogService, ctx: RequestContext, saved: JsonObject) -> dict[str, object]:
    """Replay binds the identity of a component, not a copy of its historical layout."""
    with catalog.engine.begin() as conn:
        row = resource_by_rid(catalog, conn, ctx, str(saved["rid"]))
        require_active(require_project(catalog, conn, ctx, row["project_id"], "editor")["status"])
        require_active(row["status"])
        if (
            row["project_id"] != saved["projectId"]
            or row["resource_type"] != saved["resourceType"]
            or row["source_surface"] != saved["sourceSurface"]
            or row["source_ref"] != saved["sourceRef"]
        ):
            raise ConflictDetected("the generated application component moved or changed")
        return resource_payload(row)


@dataclass(frozen=True)
class Generation:
    catalog: ResourceCatalogService
    ctx: RequestContext
    key: str
    digest: str
    owner: str

    def _locked(self, conn: TransactionContext) -> ResourceIdempotencyRow | None:
        repo = self.catalog.resource_catalog_repository
        repo.lock_source(transaction=conn, tenant_id=self.ctx.tenant_id, source_surface=_SCOPE, source_ref=self.key)
        return repo.idempotency_record(
            transaction=conn, tenant_id=self.ctx.tenant_id, scope=_SCOPE, idempotency_key=self.key
        )

    def _save(
        self,
        conn: TransactionContext,
        row: ResourceIdempotencyRow | None,
        *,
        is_active: bool,
        progress: JsonObject | None = None,
    ) -> None:
        repo = self.catalog.resource_catalog_repository
        now = _utc_now()
        state = {
            **(row["response_payload"] if row else {}),
            **(progress or {}),
            "owner": self.owner if is_active else None,
            "expiresAt": (datetime.fromisoformat(now) + _LEASE).isoformat().replace("+00:00", "Z")
            if is_active
            else None,
        }
        if row is None:
            repo.store_idempotency_record(
                transaction=conn,
                tenant_id=self.ctx.tenant_id,
                scope=_SCOPE,
                idempotency_key=self.key,
                request_hash=self.digest,
                response_payload=state,
                now=now,
            )
        elif not repo.update_idempotency_response(transaction=conn, record=row, response_payload=state, now=now):
            raise ConflictDetected("Pilot generation changed concurrently")

    def claim(self, key: str, plan: JsonObject, project_id: str | None) -> JsonObject | None:
        with self.catalog.engine.begin() as conn:
            row = self._locked(conn)
            existing = _registered(self.catalog, conn, self.ctx, key, project_id)
            if row is not None:
                if row["request_hash"] != self.digest:
                    raise ConflictDetected("pilot generation key belongs to another request")
                state = row["response_payload"]
                if state.get("owner") and str(state.get("expiresAt")) > _utc_now():
                    raise ConflictDetected("Pilot generation is already running", details={"inProgress": True})
            elif existing is not None:
                # Older bundles predate request binding. Accept only the same recompiled design.
                saved = _mapping(existing.get("businessSystemDefinition"))
                proposed = _mapping(plan.get("businessSystemDefinition"))
                if not saved.get("definitionFingerprint") or saved.get("definitionFingerprint") != proposed.get(
                    "definitionFingerprint"
                ):
                    raise ConflictDetected("pilot generation key belongs to another design")
            self._save(conn, row, is_active=True)
            return existing

    def checkpoint(
        self, *, should_release: bool = False, seed: JsonObject | None = None, branch: JsonObject | None = None
    ) -> JsonObject:
        with self.catalog.engine.begin() as conn:
            row = self._locked(conn)
            if row is None or row["request_hash"] != self.digest or row["response_payload"].get("owner") != self.owner:
                if should_release:
                    return {}
                raise ConflictDetected("Pilot generation is no longer owned by this request")
            progress: dict[str, object] = {}
            if branch is not None:
                progress["branch"] = {"id": branch["id"], "contentFingerprint": branch["contentFingerprint"]}
            if seed is not None:
                progress["seeds"] = {
                    **_mapping(row["response_payload"].get("seeds", {})),
                    str(seed["datasetRef"]): seed["versionId"],
                }
            self._save(conn, row, is_active=not should_release, progress=progress)
            return {**row["response_payload"], **progress}


@contextmanager
def generation(
    catalog: ResourceCatalogService, ctx: RequestContext, plan: JsonObject, key: str, project_id: str | None
) -> Iterator[tuple[Generation, JsonObject | None]]:
    if not key.strip():
        raise ValidationFailed("Pilot generation requires an idempotency key")
    attempt = Generation(
        catalog, ctx, stable_request_hash({"key": key}), _request(ctx, plan, project_id), _new_id("pilot")
    )
    previous = attempt.claim(key, plan, project_id)
    try:
        yield attempt, previous
    finally:
        attempt.checkpoint(should_release=True)
