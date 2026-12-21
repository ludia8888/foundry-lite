"""Edit Workshop modules without publishing a draft or replaying a change without current access."""

from __future__ import annotations

from foundry_lite.application.ports import ResourceRow, TransactionContext
from foundry_lite.application.ports.workshop_repository import WorkshopVersion
from foundry_lite.application.primitives import _now
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.resource_catalog_commands import execute_once
from foundry_lite.application.services.resource_catalog_payloads import resource_payload, stable_request_hash
from foundry_lite.application.services.resource_catalog_service import ResourceCatalogService
from foundry_lite.application.services.runtime_service import RuntimeService
from foundry_lite.application.services.workshop_access import lock_editor, may_edit, resource, update_catalog
from foundry_lite.application.services.workshop_chat import validate_layout
from foundry_lite.application.services.workshop_definitions import (
    TYPE,
    Payload,
    SaveLayout,
    SaveSettings,
    VersionTask,
    WorkshopChange,
    require_change,
    require_number,
    require_ref,
)
from foundry_lite.application.services.workshop_versions import (
    Module,
    View,
    append_version,
    empty_workspace,
    read_module,
    workspace,
)
from foundry_lite.application.services.workspace_identity import require_workspace_user
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, NotFound


class WorkshopService(CoreService):
    required_dependencies = ("engine", "workshop_repository", "aip_studio_repository")
    required_collaborators = ("resource_catalog_service", "runtime_service")
    resource_catalog_service: ResourceCatalogService
    runtime_service: RuntimeService

    def get_module(self, source_ref: str, *, view: View, ctx: RequestContext) -> Payload:
        require_workspace_user(ctx)
        require_ref(source_ref)
        view.validate()
        with self.engine.begin() as conn:
            row = resource(self.resource_catalog_service, conn, ctx, source_ref)
            if row is None:
                if view.version is not None or view.before is not None or view.use_published:
                    raise NotFound("Workshop application not found")
                return empty_workspace(source_ref)
            can_edit = may_edit(self.resource_catalog_service, conn, ctx, row)
            module = read_module(self.workshop_repository, conn, row)
            return workspace(self.workshop_repository, conn, module, can_edit, view)

    def change_version(self, change: WorkshopChange, *, idempotency_key: str, ctx: RequestContext) -> Payload:
        require_workspace_user(ctx)
        require_change(change, idempotency_key)
        self.runtime_service._require_write_traffic_open(
            ctx, operation="workshop." + change.action, resource_type=TYPE, resource_id=change.source_ref
        )
        with self.engine.begin() as conn:
            row = lock_editor(self.resource_catalog_service, conn, ctx, change, _now(), idempotency_key)
            receipt = execute_once(
                self.resource_catalog_service,
                conn,
                ctx,
                "workshop.change",
                idempotency_key,
                change.request(),
                lambda txn, actor, now: self._apply(txn, actor, row, change, now, idempotency_key),
            )
            if receipt["rid"] != row["rid"] or receipt["projectId"] != row["project_id"]:
                raise ConflictDetected("the Workshop location has changed since the request")
            return self._publication_response(conn, row, receipt)

    def _publication_response(self, conn: TransactionContext, row: ResourceRow, receipt: Payload) -> Payload:
        """Keep the catalog response intact without storing its layout in a second command log."""
        item = receipt.get("resource")
        if not isinstance(item, dict):
            return receipt
        metadata = item.get("metadata")
        number = receipt.get("publishedVersion")
        if not isinstance(metadata, dict) or type(number) is not int:
            raise ConflictDetected("invalid Workshop publication receipt")
        if "definition" in metadata:
            return receipt  # Earlier receipts already include the published snapshot.
        version = self.workshop_repository.get_version(
            transaction=conn, tenant_id=row["tenant_id"], resource_id=row["id"], version=number
        )
        if version is None:
            raise ConflictDetected("published Workshop version no longer available")
        definition = version["definition"]
        resource = {
            **item,
            "displayName": item.get("displayName", str(definition["name"]).strip()),
            "metadata": {**metadata, "definition": definition},
        }
        return {**receipt, "resource": resource}

    def _apply(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        row: ResourceRow,
        change: WorkshopChange,
        now: str,
        key: str,
    ) -> Payload:
        module = read_module(self.workshop_repository, conn, row, allow_new=True)
        state = module.state
        if change.expected_revision != state["revision"]:
            raise ConflictDetected("Workshop was edited elsewhere", details={"currentRevision": state["revision"]})
        if module.legacy:
            self.workshop_repository.insert_version(transaction=conn, record=module.legacy)
        publication = self._edit(conn, ctx, module, change, now)
        state["revision"] += 1
        require_number(state["revision"])
        state["updated_at"] = now
        if publication:
            state["published_version"] = publication["version"]
        if not self.workshop_repository.store_module(transaction=conn, previous_revision=module.previous, record=state):
            raise ConflictDetected("Workshop was edited elsewhere")
        updated = update_catalog(self.resource_catalog_service, conn, ctx, row, publication, now)
        proof = self._proof(row, module, change)
        self._record(conn, ctx, row["rid"], change.action, proof, key)
        if isinstance(change.command, SaveLayout) and change.command.should_publish:
            metadata = {name: value for name, value in updated["metadata"].items() if name != "definition"}
            item = resource_payload({**updated, "metadata": metadata})
            if not metadata.get("customName"):
                item.pop("displayName")
            return {**proof, "resource": item}
        return proof

    def _proof(self, row: ResourceRow, module: Module, change: WorkshopChange) -> Payload:
        state = module.state
        target = change.command.version if isinstance(change.command, VersionTask) else None
        return {
            "rid": row["rid"],
            "projectId": row["project_id"],
            "action": change.action,
            "revision": state["revision"],
            "headVersion": state["head_version"],
            "publishedVersion": state["published_version"],
            "targetVersion": target,
            "updatedAt": state["updated_at"],
            "autoPublish": state["auto_publish_enabled"],
            "promptDescription": state["should_prompt_description"],
        }

    def _edit(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        module: Module,
        change: WorkshopChange,
        now: str,
    ) -> WorkshopVersion | None:
        state, command = module.state, change.command
        if isinstance(command, SaveSettings):
            state["auto_publish_enabled"] = command.auto_publish_enabled
            state["should_prompt_description"] = command.should_prompt_description
            return None
        if isinstance(command, VersionTask):
            previous = module.version(self.workshop_repository, conn, command.version)
            if command.action == "publish":
                self._check_chatbots(conn, ctx, previous)
                return previous
            if command.action == "describe":
                self._describe(conn, previous, command.description.strip())
                return None
            note = f"버전 {previous['version']}에서 복원"
            version = append_version(state, ctx.actor_user_id, now, previous["definition"], note, previous)
        else:
            version = append_version(state, ctx.actor_user_id, now, command.definition, command.description, None)
        self._check_chatbots(conn, ctx, version)
        self.workshop_repository.insert_version(transaction=conn, record=version)
        state["head_version"] = version["version"]
        if state["auto_publish_enabled"] or isinstance(command, SaveLayout) and command.should_publish:
            return version
        return None

    def _describe(self, conn: TransactionContext, version: WorkshopVersion, description: str) -> None:
        if not self.workshop_repository.update_description(
            transaction=conn,
            tenant_id=version["tenant_id"],
            resource_id=version["resource_id"],
            version=version["version"],
            description=description,
        ):
            raise NotFound("Workshop version not found")

    def _record(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        rid: str,
        action: str,
        proof: Payload,
        key: str,
    ) -> None:
        event = "workshop." + action
        self.runtime_service._audit(
            conn,
            ctx,
            event_type=event,
            resource_type=TYPE,
            resource_id=rid,
            action=action,
            policy_decision={"requiredProjectRole": "editor", "projectId": proof["projectId"]},
            after_ref=proof,
            correlation_id=ctx.request_id,
        )
        reference = stable_request_hash({"rid": rid, "action": action, "key": key, "actor": ctx.actor_user_id})
        recorded = self.runtime_service._outbox(
            conn,
            ctx,
            event,
            TYPE,
            rid,
            proof,
            idempotency_key="workshop:" + reference,
            correlation_id=ctx.request_id,
        )
        if recorded is None:
            raise ConflictDetected("Workshop change receipt unavailable, retry the same request")

    def _check_chatbots(self, conn: TransactionContext, ctx: RequestContext, version: WorkshopVersion) -> None:
        validate_layout(conn, ctx, self.resource_catalog_service, self.aip_studio_repository, version["definition"])
