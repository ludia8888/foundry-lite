"""Authorize saved object views and lists against the current user and the current project on every access."""

from __future__ import annotations

from typing import cast

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.exploration_repository import (
    ExplorationDocument,
    ExplorationRow,
    ExplorationVersion,
)
from foundry_lite.application.primitives import _new_id
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.exploration_access import (
    exploration_access,
    library,
    new_resource,
    touch,
    visible_files,
)
from foundry_lite.application.services.exploration_documents import (
    EXPLORATION_TYPE,
    AccessibleExploration,
    ExplorationChange,
    ExplorationInput,
    ExplorationList,
    ExplorationReceipt,
    ExplorationTarget,
    OpenExploration,
    history_entry,
)
from foundry_lite.application.services.exploration_members import ExplorationMembers, require_size
from foundry_lite.application.services.object_store.set_protocols import SetOntologyLookup
from foundry_lite.application.services.resource_catalog_commands import MutationWriter, execute_once
from foundry_lite.application.services.resource_catalog_payloads import require_text, stable_request_hash
from foundry_lite.application.services.resource_catalog_service import ResourceCatalogService
from foundry_lite.application.services.runtime_service import RuntimeService
from foundry_lite.application.services.workspace_identity import require_workspace_user
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, NotFound, ValidationFailed

_READ = "object:read"
_WRITE = "object:set:manage"


class ExplorationService(CoreService):
    required_dependencies = (
        "engine",
        "policy",
        "resource_catalog_repository",
        "exploration_repository",
        "object_read_repository",
    )
    required_collaborators = ("resource_catalog_service", "runtime_service", "ontology_service")
    ontology_service: SetOntologyLookup
    runtime_service: RuntimeService
    resource_catalog_service: ResourceCatalogService

    def _require_reader(self, ctx: RequestContext) -> None:
        require_workspace_user(ctx)
        self.policy.require(ctx, _READ)

    def _require_editor(self, ctx: RequestContext) -> None:
        self._require_reader(ctx)
        self.runtime_service._require_or_audit(ctx, _WRITE, EXPLORATION_TYPE, "save")

    def list_explorations(self, *, ctx: RequestContext) -> ExplorationList:
        self._require_reader(ctx)
        can_write = self.policy.decide(ctx, _WRITE).allowed
        with self.engine.begin() as conn:
            entries, editors = visible_files(self.resource_catalog_repository, conn, ctx)
            rows = self.exploration_repository.list_explorations(
                transaction=conn,
                tenant_id=ctx.tenant_id,
                actor_user_id=ctx.actor_user_id,
                resource_rids=list(entries),
                limit=201,
            )
            favorites = self._favorites(conn, ctx)
        return library(rows, entries, editors, can_write, ctx.actor_user_id, favorites)

    def _favorites(self, conn: TransactionContext, ctx: RequestContext) -> set[str]:
        return self.exploration_repository.favorite_ids(
            transaction=conn, tenant_id=ctx.tenant_id, actor_user_id=ctx.actor_user_id
        )

    def _members(self, conn: TransactionContext, ctx: RequestContext) -> ExplorationMembers:
        return ExplorationMembers.for_actor(self.ontology_service, self.policy, self.object_read_repository, conn, ctx)

    def get_exploration(
        self, exploration_id: str, *, ctx: RequestContext, version: int | None = None, before: int | None = None
    ) -> OpenExploration:
        self._require_reader(ctx)
        with self.engine.begin() as conn:
            item = self._accessible(conn, ctx, exploration_id)
            head = item.row["head"]
            selected = head if version is None else version
            if selected > head:
                raise NotFound("exploration version not found")
            document = self._version(conn, ctx, exploration_id, selected)["document"]
            history = self.exploration_repository.list_revisions(
                transaction=conn,
                tenant_id=ctx.tenant_id,
                exploration_id=exploration_id,
                before=min(before, head + 1) if before is not None else head + 1,
                limit=51,
            )
            visible = self._members(conn, ctx).for_reader(item.row["object_type"], document)
            return OpenExploration(
                exploration=item.summary(ctx.actor_user_id, self._favorites(conn, ctx)),
                version=selected,
                document=visible,
                history=[history_entry(item) for item in history[:50]],
                hasMoreHistory=len(history) > 50,
            )

    def _row(self, conn: TransactionContext, ctx: RequestContext, exploration_id: str) -> ExplorationRow:
        row = self.exploration_repository.exploration_by_id(
            transaction=conn, tenant_id=ctx.tenant_id, exploration_id=exploration_id
        )
        if row is None or (row["resource_rid"] is None and row["owner_user_id"] != ctx.actor_user_id):
            raise NotFound("exploration not found")
        return row

    def _accessible(
        self, conn: TransactionContext, ctx: RequestContext, exploration_id: str, *, is_write: bool = False
    ) -> AccessibleExploration:
        row = self._row(conn, ctx, exploration_id)
        editable = self.policy.decide(ctx, _WRITE).allowed
        return exploration_access(self.resource_catalog_service, conn, ctx, row, can_write=editable, is_write=is_write)

    def _version(
        self, conn: TransactionContext, ctx: RequestContext, exploration_id: str, version: int
    ) -> ExplorationVersion:
        row = self.exploration_repository.exploration_version(
            transaction=conn, tenant_id=ctx.tenant_id, exploration_id=exploration_id, version=version
        )
        if row is None:
            raise NotFound("exploration version not found")
        return row

    def create_exploration(
        self, target: ExplorationTarget, document: ExplorationInput, *, ctx: RequestContext, idempotency_key: str
    ) -> ExplorationReceipt:
        self._require_editor(ctx)
        request = {**target.request(), "document": document.request()}
        return self._write(
            ctx,
            "create",
            idempotency_key,
            None,
            request,
            lambda conn, actor, now: self._create(conn, actor, target, document, now, idempotency_key),
        )

    def save_exploration(
        self, change: ExplorationChange, *, ctx: RequestContext, idempotency_key: str
    ) -> ExplorationReceipt:
        self._require_editor(ctx)
        return self._write(
            ctx,
            "save",
            idempotency_key,
            change.exploration_id,
            change.request(),
            lambda conn, actor, now: self._save(conn, actor, change, now, idempotency_key),
        )

    def favorite(
        self, exploration_id: str, is_active: bool, *, ctx: RequestContext, idempotency_key: str
    ) -> ExplorationReceipt:
        self._require_reader(ctx)
        return self._write(
            ctx,
            "favorite",
            idempotency_key,
            exploration_id,
            {"explorationId": exploration_id, "active": is_active},
            lambda conn, actor, now: self._favorite(conn, actor, exploration_id, is_active, now, idempotency_key),
        )

    def _favorite(
        self, conn: TransactionContext, ctx: RequestContext, exploration_id: str, is_active: bool, now: str, key: str
    ) -> dict[str, object]:
        file = self._accessible(conn, ctx, exploration_id)
        self.exploration_repository.set_favorite(
            transaction=conn,
            tenant_id=ctx.tenant_id,
            actor_user_id=ctx.actor_user_id,
            exploration_id=exploration_id,
            is_active=is_active,
            now=now,
        )
        action = "favorited" if is_active else "unfavorited"
        return self._receipt(conn, ctx, action, exploration_id, file.row["head"], now, key)

    def _write(
        self,
        ctx: RequestContext,
        action: str,
        key: str,
        exploration_id: str | None,
        request: dict[str, object],
        writer: MutationWriter,
    ) -> ExplorationReceipt:
        require_text(key, "idempotency_key")
        if len(key) > 200 or "\x00" in key:
            raise ValidationFailed("invalid idempotency key")
        require_size(request)
        self.runtime_service._require_write_traffic_open(
            ctx,
            operation="object.explorations." + action,
            resource_type=EXPLORATION_TYPE,
            resource_id=exploration_id or "new",
        )
        with self.engine.begin() as conn:
            self.exploration_repository.lock_write(
                transaction=conn,
                tenant_id=ctx.tenant_id,
                key=key,
                exploration_id=exploration_id,
            )
            if exploration_id:
                request["rid"] = self._row(conn, ctx, exploration_id)["resource_rid"]
            response = execute_once(
                self.resource_catalog_service, conn, ctx, "object.explorations." + action, key, request, writer
            )
            # The receipt carries identifiers only. Even exact replay needs current access.
            self._accessible(conn, ctx, str(response["explorationId"]), is_write=action != "favorite")
            return cast(ExplorationReceipt, response)

    def _create(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        target: ExplorationTarget,
        source: ExplorationInput,
        now: str,
        key: str,
    ) -> dict[str, object]:
        document = self._members(conn, ctx).build(target.kind, target.object_type, source)
        exploration_id = _new_id("explore")
        rid = new_resource(self.resource_catalog_service, conn, ctx, target, exploration_id, now)
        self.exploration_repository.insert_exploration(
            transaction=conn,
            record=ExplorationRow(
                id=exploration_id,
                tenant_id=ctx.tenant_id,
                owner_user_id=ctx.actor_user_id,
                display_name=target.name.strip(),
                resource_rid=rid,
                kind=target.kind,
                object_type=target.object_type,
                head=1,
                created_at=now,
                updated_at=now,
            ),
        )
        self._append(conn, ctx, exploration_id, 1, document, now, None)
        return self._receipt(conn, ctx, "created", exploration_id, 1, now, key)

    def _append(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        exploration_id: str,
        version: int,
        document: ExplorationDocument,
        now: str,
        restored_from: int | None,
    ) -> None:
        require_size(document)
        self.exploration_repository.insert_version(
            transaction=conn,
            record=ExplorationVersion(
                tenant_id=ctx.tenant_id,
                exploration_id=exploration_id,
                version=version,
                author_user_id=ctx.actor_user_id,
                document=document,
                restored_from=restored_from,
                created_at=now,
            ),
        )

    def _save(
        self, conn: TransactionContext, ctx: RequestContext, change: ExplorationChange, now: str, key: str
    ) -> dict[str, object]:
        item = self._accessible(conn, ctx, change.exploration_id, is_write=True)
        if item.row["head"] != change.expected_version:
            raise ConflictDetected("exploration version changed")
        members = self._members(conn, ctx)
        if change.restore is not None:
            if not 0 < change.restore < item.row["head"]:
                raise ValidationFailed("select an earlier exploration version")
            document = self._version(conn, ctx, change.exploration_id, change.restore)["document"]
            # Validate the layout for this editor but preserve the original membership of a fixed list.
            members.for_reader(item.row["object_type"], document)
        elif change.document is not None:
            document = members.build(item.row["kind"], item.row["object_type"], change.document)
            if item.row["kind"] == "list":
                current = self._version(conn, ctx, change.exploration_id, change.expected_version)
                document = members.update_visible(item.row["object_type"], current["document"], document)
        else:
            raise ValidationFailed("a version requires a document")
        updated = self.exploration_repository.advance_exploration(
            transaction=conn,
            tenant_id=ctx.tenant_id,
            exploration_id=change.exploration_id,
            expected_version=change.expected_version,
            now=now,
        )
        if not updated:
            raise ConflictDetected("exploration version changed")
        self._append(conn, ctx, change.exploration_id, change.expected_version + 1, document, now, change.restore)
        if item.resource:
            touch(self.resource_catalog_service, conn, ctx, item.resource, now)
        action = "restored" if change.restore else "saved"
        return self._receipt(conn, ctx, action, change.exploration_id, change.expected_version + 1, now, key)

    def _audit_change(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        exploration_id: str,
        action: str,
        proof: dict[str, object],
    ) -> None:
        self.runtime_service._audit(
            conn,
            ctx,
            event_type="object.exploration." + action,
            resource_type=EXPLORATION_TYPE,
            resource_id=exploration_id,
            action=action,
            policy_decision={"permission": _READ if action in {"favorited", "unfavorited"} else _WRITE},
            after_ref=proof,
            correlation_id=ctx.request_id,
        )

    def _receipt(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        action: str,
        exploration_id: str,
        version: int,
        now: str,
        key: str,
    ) -> dict[str, object]:
        event = "object.exploration." + action
        proof: dict[str, object] = {
            "explorationId": exploration_id,
            "version": version,
            "updatedAt": now,
        }
        self._audit_change(conn, ctx, exploration_id, action, proof)
        reference = stable_request_hash({"id": exploration_id, "action": action, "key": key})
        recorded = self.runtime_service._outbox(
            conn,
            ctx,
            event,
            EXPLORATION_TYPE,
            exploration_id,
            proof,
            idempotency_key="exploration:" + reference,
            correlation_id=ctx.request_id,
        )
        if recorded is None:
            raise ConflictDetected("exploration receipt is not available, retry the same request")
        return proof
