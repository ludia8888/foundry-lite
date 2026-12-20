"""User shortcuts checked against the current row visibility before display or command replay."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import asdict
from typing import cast

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.exploration_repository import ExplorationDocument
from foundry_lite.application.ports.workspace_navigation_repository import Bookmark, NavigationRow
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.exploration_members import ExplorationMembers
from foundry_lite.application.services.object_store.set_protocols import SetOntologyLookup
from foundry_lite.application.services.resource_catalog_commands import execute_once
from foundry_lite.application.services.resource_catalog_payloads import require_text, stable_request_hash
from foundry_lite.application.services.resource_catalog_service import ResourceCatalogService
from foundry_lite.application.services.runtime_service import RuntimeService
from foundry_lite.application.services.workspace_identity import require_workspace_user
from foundry_lite.application.services.workspace_navigation import (
    APP_IDS,
    ShortcutChange,
    ShortcutReceipt,
    WorkspaceShortcuts,
)
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, NotFound, ValidationFailed

_READ = "object:read"


class WorkspaceNavigationService(CoreService):
    required_dependencies = ("engine", "policy", "object_read_repository", "workspace_navigation_repository")
    required_collaborators = ("ontology_service", "runtime_service", "resource_catalog_service")
    ontology_service: SetOntologyLookup
    runtime_service: RuntimeService
    resource_catalog_service: ResourceCatalogService

    def _actor(self, ctx: RequestContext) -> None:
        require_workspace_user(ctx)
        self.policy.require(ctx, _READ)

    def _state(self, conn: TransactionContext, ctx: RequestContext) -> NavigationRow:
        stored = self.workspace_navigation_repository.preferences(
            transaction=conn,
            tenant_id=ctx.tenant_id,
            actor_user_id=ctx.actor_user_id,
        )
        if stored is not None:
            return stored
        return NavigationRow(
            tenant_id=ctx.tenant_id,
            actor_user_id=ctx.actor_user_id,
            version=0,
            app_ids=None,
            object_refs=[],
            updated_at="",
        )

    def _visible(self, conn: TransactionContext, ctx: RequestContext, refs: list[Bookmark]) -> list[Bookmark]:
        reader = ExplorationMembers.for_actor(
            self.ontology_service, self.policy, self.object_read_repository, conn, ctx
        )
        by_type: dict[str, list[str]] = defaultdict(list)
        for ref in refs:
            by_type[ref["objectType"]].append(ref["objectId"])
        available: set[tuple[str, str]] = set()
        for name, ids in by_type.items():
            try:
                result = reader.for_reader(name, ExplorationDocument(description="", layout=None, objectIds=ids))
            except NotFound:
                # A removed type may reappear in a later ontology version.
                continue
            available.update((name, oid) for oid in result["objectIds"] or [])
        return [r for r in refs if (r["objectType"], r["objectId"]) in available]

    def get_shortcuts(self, *, ctx: RequestContext) -> WorkspaceShortcuts:
        self._actor(ctx)
        with self.engine.begin() as conn:
            row = self._state(conn, ctx)
            return WorkspaceShortcuts(
                version=row["version"],
                appIds=None if row["app_ids"] is None else [i for i in row["app_ids"] if i in APP_IDS],
                objects=self._visible(conn, ctx, row["object_refs"]),
            )

    def save_shortcuts(self, change: ShortcutChange, *, ctx: RequestContext, idempotency_key: str) -> ShortcutReceipt:
        self._actor(ctx)
        change.validate()
        require_text(idempotency_key, "idempotency_key")
        if len(idempotency_key) > 200:
            raise ValidationFailed("idempotency key is too long")
        with self.engine.begin() as conn:
            self.workspace_navigation_repository.lock_change(
                transaction=conn, tenant_id=ctx.tenant_id, operation=idempotency_key, target=ctx.actor_user_id
            )
            if change.operation != "apps" and not self._visible(conn, ctx, [change.bookmark()]):
                raise NotFound("shortcut target is unavailable")
            result = execute_once(
                self.resource_catalog_service,
                conn,
                ctx,
                "workspace.shortcuts",
                idempotency_key,
                asdict(change),
                lambda transaction, actor, now: self._update(transaction, actor, change, now),
            )
            return cast(ShortcutReceipt, result)

    def _update(
        self, conn: TransactionContext, ctx: RequestContext, change: ShortcutChange, now: str
    ) -> dict[str, object]:
        row = self._state(conn, ctx)
        change.apply(row)
        row["updated_at"] = now
        if not self.workspace_navigation_repository.put_preferences(
            transaction=conn,
            record=row,
            expected_version=change.expected_version,
        ):
            raise ConflictDetected("refresh your shortcuts before editing")
        target = "nav_" + stable_request_hash({"tenant": ctx.tenant_id, "actor": ctx.actor_user_id})
        event = "workspace.shortcuts." + change.operation
        proof: dict[str, object] = {"version": row["version"], "updatedAt": now}
        self.runtime_service._audit(
            conn,
            ctx,
            event_type=event,
            resource_type="workspace_navigation",
            resource_id=target,
            action=change.operation,
            policy_decision={"permission": _READ},
            after_ref=proof,
            correlation_id=ctx.request_id,
        )
        receipt = self.runtime_service._outbox(
            conn,
            ctx,
            event,
            "workspace_navigation",
            target,
            proof,
            idempotency_key=f"shortcuts:{target}:{row['version']}",
            correlation_id=ctx.request_id,
        )
        if receipt is None:
            raise ConflictDetected("unable to record shortcut changes")
        return proof
