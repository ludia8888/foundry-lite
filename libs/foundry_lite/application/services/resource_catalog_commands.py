"""Actor-bound catalog command replay within an existing transaction."""

from __future__ import annotations

from collections.abc import Callable, Mapping

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.primitives import _now
from foundry_lite.application.services.resource_browser import lock_for_change
from foundry_lite.application.services.resource_catalog_access import ResourceCatalogAccessHost, require_replay_access
from foundry_lite.application.services.resource_catalog_payloads import replay_or_conflict, stable_request_hash
from foundry_lite.domain.context import RequestContext

MutationWriter = Callable[[TransactionContext, RequestContext, str], dict[str, object]]


def execute_once(
    host: ResourceCatalogAccessHost,
    conn: TransactionContext,
    actor: RequestContext,
    scope: str,
    idempotency_key: str,
    request: Mapping[str, object],
    writer: MutationWriter,
) -> dict[str, object]:
    request_hash = stable_request_hash({"actor": actor.actor_user_id, "app": actor.application_id, "request": request})
    lock_for_change(host.resource_catalog_repository, conn, actor, request)
    existing = host.resource_catalog_repository.idempotency_record(
        transaction=conn, tenant_id=actor.tenant_id, scope=scope, idempotency_key=idempotency_key
    )
    if existing is not None:
        response = replay_or_conflict(existing, request_hash)
        require_replay_access(host, conn, actor, scope, response)
        return response
    now = _now()
    response = writer(conn, actor, now)
    host.resource_catalog_repository.store_idempotency_record(
        transaction=conn,
        tenant_id=actor.tenant_id,
        scope=scope,
        idempotency_key=idempotency_key,
        request_hash=request_hash,
        response_payload=response,
        now=now,
    )
    return response
