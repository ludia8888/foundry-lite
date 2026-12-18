"""Ontology discovery with actor-scoped personal settings and live project checks for shared groups."""

from __future__ import annotations

from dataclasses import asdict
from typing import cast
from unicodedata import normalize

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.ontology_discovery_repository import DiscoveryRow, TypeGroupRow
from foundry_lite.application.primitives import _new_id
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.ontology_discovery import (
    DEFAULT_SECTIONS,
    DiscoveryChange,
    DiscoveryHome,
    DiscoveryProject,
    DiscoveryReceipt,
    TypeGroupChange,
    make_home,
    project_group,
)
from foundry_lite.application.services.ontology_discovery_access import (
    discovery_projects,
    group_snapshot,
    require_editor,
    require_references,
)
from foundry_lite.application.services.ontology_lookup_service import OntologyLookupService
from foundry_lite.application.services.resource_catalog_commands import execute_once
from foundry_lite.application.services.resource_catalog_payloads import require_text, stable_request_hash
from foundry_lite.application.services.resource_catalog_service import ResourceCatalogService
from foundry_lite.application.services.runtime_service import RuntimeService
from foundry_lite.application.services.workspace_identity import require_workspace_user
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, ValidationFailed

_READ = "ontology:read"
_EDIT = "ontology:validate"


class OntologyDiscoveryService(CoreService):
    required_dependencies = ("engine", "policy", "ontology_discovery_repository", "resource_catalog_repository")
    required_collaborators = ("ontology_lookup_service", "resource_catalog_service", "runtime_service")
    ontology_lookup_service: OntologyLookupService
    resource_catalog_service: ResourceCatalogService
    runtime_service: RuntimeService

    def _discovery_actor(self, ctx: RequestContext) -> None:
        require_workspace_user(ctx)
        self.policy.require(ctx, _READ)

    def _published_types(self, conn: TransactionContext, ctx: RequestContext) -> tuple[str, set[str]]:
        lookup = self.ontology_lookup_service
        active = lookup._active_ontology_version(conn, ctx)["id"]
        rows = lookup._object_types_for_version(conn, ctx, active)
        return active, {
            row["api_name"]
            for row in rows
            if row["config"].get("isSystem") is not True
            and not row["api_name"].startswith("[LOG]")
            and not row["display_name"].startswith("[LOG]")
        }

    def _personal_home(self, conn: TransactionContext, ctx: RequestContext) -> DiscoveryRow:
        row = self.ontology_discovery_repository.preferences(
            transaction=conn, tenant_id=ctx.tenant_id, actor_user_id=ctx.actor_user_id
        )
        if row is not None:
            return row
        return DiscoveryRow(
            tenant_id=ctx.tenant_id,
            actor_user_id=ctx.actor_user_id,
            version=0,
            favorite_objects=[],
            favorite_groups=[],
            recent_objects=[],
            sections=list(DEFAULT_SECTIONS),
            items_per_section=6,
            updated_at="",
        )

    def _visible_groups(
        self, conn: TransactionContext, ctx: RequestContext
    ) -> tuple[list[DiscoveryProject], list[TypeGroupRow]]:
        projects = discovery_projects(
            self.resource_catalog_repository, conn, ctx, can_edit=self.policy.decide(ctx, _EDIT).allowed
        )
        rows = self.ontology_discovery_repository.list_type_groups(
            transaction=conn, tenant_id=ctx.tenant_id, project_ids=[p["projectId"] for p in projects]
        )
        return projects, rows

    def get_discovery(self, *, ctx: RequestContext) -> DiscoveryHome:
        self._discovery_actor(ctx)
        with self.engine.begin() as conn:
            version, visible = self._published_types(conn, ctx)
            row = self._personal_home(conn, ctx)
            projects, rows = self._visible_groups(conn, ctx)
            editors = {p["projectId"] for p in projects if p["canEdit"]}
            groups = [project_group(g, visible, can_edit=g["project_id"] in editors) for g in rows]
            return make_home(version, row, visible, groups, projects)

    def _lock_discovery_command(self, conn: TransactionContext, ctx: RequestContext, key: str, target: str) -> None:
        require_text(key, "idempotency_key")
        if len(key) > 200:
            raise ValidationFailed("idempotency key is too long")
        self.ontology_discovery_repository.lock_discovery_write(
            transaction=conn, tenant_id=ctx.tenant_id, operation=key, target=target
        )

    def save_discovery(self, change: DiscoveryChange, *, ctx: RequestContext, idempotency_key: str) -> DiscoveryReceipt:
        self._discovery_actor(ctx)
        change.require_shape()
        with self.engine.begin() as conn:
            self._lock_discovery_command(conn, ctx, idempotency_key, "home/" + ctx.actor_user_id)
            self._check_personal_targets(conn, ctx, change)
            response = execute_once(
                self.resource_catalog_service,
                conn,
                ctx,
                "ontology.discover",
                idempotency_key,
                asdict(change),
                lambda transaction, actor, now: self._update_home(transaction, actor, change, now, idempotency_key),
            )
            return cast(DiscoveryReceipt, response)

    def _check_personal_targets(self, conn: TransactionContext, ctx: RequestContext, change: DiscoveryChange) -> None:
        _, visible = self._published_types(conn, ctx)
        if change.group_id is None and change.sections is None:
            require_references(change, visible, set())
            return
        _, rows = self._visible_groups(conn, ctx)
        require_references(change, visible, {g["id"] for g in rows})

    def _update_home(
        self, conn: TransactionContext, ctx: RequestContext, change: DiscoveryChange, now: str, key: str
    ) -> dict[str, object]:
        row = self._personal_home(conn, ctx)
        previous = row["version"]
        change.apply_to(row)
        row["version"] = previous + 1
        row["updated_at"] = now
        if not self.ontology_discovery_repository.put_preferences(
            transaction=conn, record=row, expected_version=previous
        ):
            raise ConflictDetected("your Discover settings changed")
        target = "home_" + stable_request_hash({"actor": ctx.actor_user_id, "tenant": ctx.tenant_id})
        return self._discovery_receipt(conn, ctx, target, change.operation, row["version"], now, key)

    def save_type_group(
        self, group_id: str | None, change: TypeGroupChange, *, ctx: RequestContext, idempotency_key: str
    ) -> DiscoveryReceipt:
        self._discovery_actor(ctx)
        self.policy.require(ctx, _EDIT)
        payload = {"id": group_id, "projectId": change.project_id, "document": asdict(change)}
        with self.engine.begin() as conn:
            self._lock_discovery_command(conn, ctx, idempotency_key, "groups/" + change.project_id)
            response = execute_once(
                self.resource_catalog_service,
                conn,
                ctx,
                "ontology.groups",
                idempotency_key,
                payload,
                lambda transaction, actor, now: self._update_group(
                    transaction, actor, group_id, change, now, idempotency_key
                ),
            )
            require_editor(self.resource_catalog_service, conn, ctx, change.project_id)
            return cast(DiscoveryReceipt, response)

    def _update_group(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        group_id: str | None,
        change: TypeGroupChange,
        now: str,
        key: str,
    ) -> dict[str, object]:
        require_editor(self.resource_catalog_service, conn, ctx, change.project_id)
        _, visible = self._published_types(conn, ctx)
        change.require_valid(visible, is_update=group_id is not None)
        repository = self.ontology_discovery_repository
        name_key = normalize("NFKC", change.display_name.strip()).casefold()
        previous = group_snapshot(repository, conn, ctx, change.project_id, group_id, name_key)
        if previous and previous["version"] != change.expected_version:
            raise ConflictDetected("the group version changed, reload its membership before editing")
        row = TypeGroupRow(
            id=previous["id"] if previous else _new_id("typegroup"),
            tenant_id=ctx.tenant_id,
            project_id=change.project_id,
            display_name=change.display_name.strip(),
            name_key=name_key,
            description=change.description.strip(),
            object_types=list(change.object_types),
            version=change.expected_version + 1,
            created_at=previous["created_at"] if previous else now,
            updated_at=now,
        )
        if not repository.put_type_group(transaction=conn, record=row, expected_version=change.expected_version):
            raise ConflictDetected("the group version changed")
        action = "group.updated" if previous else "group.created"
        return self._discovery_receipt(conn, ctx, row["id"], action, row["version"], now, key)

    def _discovery_receipt(
        self, conn: TransactionContext, ctx: RequestContext, target: str, action: str, version: int, now: str, key: str
    ) -> dict[str, object]:
        event = "ontology.discovery." + action
        is_group = action.startswith("group.")
        kind = "ontology_type_group" if is_group else "ontology_discovery"
        proof: dict[str, object] = {"id": target, "version": version, "updatedAt": now}
        self.runtime_service._audit(
            conn,
            ctx,
            event_type=event,
            resource_type=kind,
            resource_id=target,
            action=action,
            policy_decision={"permission": _EDIT if is_group else _READ},
            after_ref=proof,
            correlation_id=ctx.request_id,
        )
        reference = stable_request_hash({"id": target, "key": key, "actor": ctx.actor_user_id, "operation": action})
        recorded = self.runtime_service._outbox(
            conn,
            ctx,
            event,
            kind,
            target,
            proof,
            idempotency_key="discovery:" + reference,
            correlation_id=ctx.request_id,
        )
        if recorded is None:
            raise ConflictDetected("missing discovery receipt, retry the original request")
        return proof
