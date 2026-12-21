"""Save, review and publish AIP files without changing the version of an existing session."""

from __future__ import annotations

from dataclasses import asdict

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.services.aip import studio_access as access
from foundry_lite.application.services.aip import thread_documents
from foundry_lite.application.services.aip.model_catalog import ModelChoice, select_model
from foundry_lite.application.services.aip.studio_collaborators import StudioCollaborators
from foundry_lite.application.services.aip.studio_documents import (
    AssistExposure,
    Draft,
    Publication,
    built_in_view,
    command_id,
    file_view,
    proof,
    read_history,
    release_record,
    snapshot_record,
)
from foundry_lite.application.services.aip.studio_monitoring import monitoring
from foundry_lite.application.services.aip.studio_validation import Payload, number, text
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.resource_catalog_commands import execute_once
from foundry_lite.application.services.workspace_identity import require_workspace_user
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, ValidationFailed


class StudioService(StudioCollaborators, CoreService):
    """Versioned authoring under Compass permissions, optimistic revisions and command receipts."""

    required_dependencies = ("engine", "aip_studio_repository", "policy")
    required_collaborators = (
        "runtime_service",
        "resource_catalog_service",
        "model_gateway_service",
        "logic_execution_service",
    )

    def list_documents(self, ctx: RequestContext) -> Payload:
        """Resolve the caller's accessible drafts and publications on demand."""
        require_workspace_user(ctx)
        with self.engine.begin() as conn:
            items = access.visible_files(self.resource_catalog_service, conn, ctx)
            drafts = [r for r in items if r["resourceType"] == access.DRAFT]
            if drafts:
                creators = self.aip_studio_repository.draft_creators(
                    transaction=conn, tenant_id=ctx.tenant_id, resource_ids=[str(r["id"]) for r in drafts]
                )
                for draft in drafts:
                    info = draft["metadata"]
                    if isinstance(info, dict):
                        info["creator"] = creators.get(str(draft["id"]))
            return {"items": items}

    def get_monitoring(self, ctx: RequestContext, ref: str, days: int) -> Payload:
        require_workspace_user(ctx)
        with self.engine.begin() as conn:
            row = access.read_file(self.resource_catalog_service, conn, ctx, ref, require_editor=True)
            if row["metadata"].get("studioKind") == "logic":
                raise ValidationFailed("Use private execution history for Logic metrics")
            return monitoring(self.aip_studio_repository, conn, ctx.tenant_id, row["id"], days)

    def get_document(
        self, ctx: RequestContext, ref: str, *, version: int | None = None, before: int | None = None
    ) -> Payload:
        """Read one file, its authorized definition and navigable version history."""
        require_workspace_user(ctx)
        if ref.startswith("_"):
            return built_in_view(ctx, ref, self.model_gateway_service.list_models(ctx), version)
        catalog = self.resource_catalog_service
        repo = self.aip_studio_repository
        with self.engine.begin() as conn:
            row = access.read_file(catalog, conn, ctx, ref)
            pinned = access.read_binding(repo, conn, row, version)
            visible = access.source_visible(catalog, conn, ctx, pinned)
            favorites = catalog.resource_catalog_repository.favorite_resource_ids(
                transaction=conn, tenant_id=ctx.tenant_id, actor_user_id=ctx.actor_user_id
            )
            return {
                **file_view(pinned, can_review_source=visible, is_favorite=row["id"] in favorites),
                "history": read_history(repo, conn, pinned, before),
                "publications": self._publications(conn, ctx, pinned),
            }

    def _publications(self, conn: TransactionContext, ctx: RequestContext, pinned: access.Binding) -> list[Payload]:
        """Return only visible releases descended from the current draft."""
        if pinned.release:
            return []
        ids = set(
            self.aip_studio_repository.publication_ids(
                transaction=conn, tenant_id=ctx.tenant_id, source_resource_id=pinned.row["id"]
            )
        )
        if not ids:
            return []
        return [entry for entry in access.visible_files(self.resource_catalog_service, conn, ctx) if entry["id"] in ids]

    def change_document(self, ctx: RequestContext, command: Draft | Publication, *, idempotency_key: str) -> Payload:
        """Check write availability, replay protection and location permission within one command."""
        require_workspace_user(ctx)
        command.validate()
        action = "publish" if isinstance(command, Publication) else "save"
        self.runtime_service._require_write_traffic_open(
            ctx, operation="aip.studio." + action, resource_type=access.SURFACE, resource_id=command.target.ref
        )
        choices = self.model_gateway_service.list_models(ctx)
        catalog = self.resource_catalog_service
        with self.engine.begin() as conn:
            access.lock_request(catalog, conn, ctx, idempotency_key)
            result = execute_once(
                catalog,
                conn,
                ctx,
                "aip.studio.change",
                idempotency_key,
                {"operation": action, "change": asdict(command)},
                lambda tx, actor, now: self._apply(tx, actor, command, choices, idempotency_key, now),
            )
            current = access.read_file(catalog, conn, ctx, command.target.ref, require_editor=True)
            if result["projectId"] != current["project_id"] or result["rid"] != current["rid"]:
                raise ConflictDetected("AIP file location changed")
            if isinstance(command, Publication):
                access.read_file(catalog, conn, ctx, command.source_ref, require_editor=True)
            return result

    def _apply(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        cmd: Draft | Publication,
        choices: tuple[ModelChoice, ...],
        key: str,
        now: str,
    ) -> Payload:
        if isinstance(cmd, Draft):
            model = select_model(choices, text(cmd.definition.get("modelAlias"), "modelAlias"))
            problems = cmd.problems(model)
            thread_documents.require_documents(self.aip_studio_repository, conn, ctx, self.policy, cmd.definition)
            binding = self._save(conn, ctx, cmd, model, now)
        else:
            problems = []
            binding = self._publish(conn, ctx, cmd, choices, now)
        event = "aip.studio.published" if binding.release else "aip.studio.saved"
        result = proof(binding.snapshot, binding)
        self._audit_change(conn, ctx, event, result, key)
        return {**result, "problems": problems}

    def _save(
        self, conn: TransactionContext, ctx: RequestContext, cmd: Draft, model: ModelChoice, now: str
    ) -> access.Binding:
        catalog = self.resource_catalog_service
        existing = access.write_location(catalog, conn, ctx, cmd.target, now)
        self._check_revision(conn, existing, cmd)
        revision = number(cmd.expected_revision + 1, "revision")
        row = access.save_resource(
            catalog,
            conn,
            ctx,
            cmd.target,
            existing,
            {"studioKind": cmd.kind, "draftRevision": revision},
            now,
            is_release=False,
        )
        snapshot = snapshot_record(ctx, cmd, row, model, revision, now)
        self.aip_studio_repository.insert_version(transaction=conn, record=snapshot)
        return access.Binding(row, snapshot, None)

    def _check_revision(self, conn: TransactionContext, existing: access.ResourceRow | None, cmd: Draft) -> None:
        """Reject concurrent editor changes before inserting the next immutable snapshot."""
        revision = 0
        if existing:
            if existing["resource_type"] != access.DRAFT or existing["metadata"].get("studioKind") != cmd.kind:
                raise ConflictDetected("Expected a draft of the same type")
            revision = access.read_binding(self.aip_studio_repository, conn, existing).snapshot["revision"]
        if revision != cmd.expected_revision:
            raise ConflictDetected("This draft was edited elsewhere", details={"currentRevision": revision})

    def _publish(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        cmd: Publication,
        choices: tuple[ModelChoice, ...],
        now: str,
    ) -> access.Binding:
        """Verify the current source and model pins before linking a new release."""
        catalog = self.resource_catalog_service
        source = access.read_file(catalog, conn, ctx, cmd.source_ref, require_editor=True)
        if source["resource_type"] != access.DRAFT:
            raise ValidationFailed("Select an editable source")
        existing = access.write_location(catalog, conn, ctx, cmd.target, now, source=source)
        draft = access.read_binding(self.aip_studio_repository, conn, source)
        if draft.snapshot["revision"] != cmd.source_revision:
            raise ConflictDetected("Review the latest draft before publishing")
        version = self._next_release(conn, cmd, existing, source)
        self._verify_release(conn, ctx, cmd, choices, draft)
        row = access.save_resource(
            catalog,
            conn,
            ctx,
            cmd.target,
            existing,
            {"studioKind": draft.kind, "publishedVersion": version},
            now,
            is_release=True,
        )
        item = release_record(ctx, cmd, row, source, version, now)
        self.aip_studio_repository.insert_release(transaction=conn, record=item)
        return access.Binding(row, draft.snapshot, item)

    def _verify_release(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        cmd: Publication,
        choices: tuple[ModelChoice, ...],
        draft: access.Binding,
    ) -> None:
        """Require the same model, all current test results and fresh source permissions."""
        pin = draft.snapshot["model_pin"]
        selected = select_model(choices, str(pin["alias"]), expected=pin)
        cmd.check_release(draft, selected)
        if draft.kind == "logic" and (pending := self.logic_execution_service.get_unpassed_tests(conn, ctx, draft)):
            raise ConflictDetected(
                "Pass every saved test for this revision before publishing", details={"tests": pending}
            )
        thread_documents.require_documents(
            self.aip_studio_repository, conn, ctx, self.policy, draft.snapshot["definition"]
        )

    def _next_release(
        self,
        conn: TransactionContext,
        cmd: Publication,
        existing: access.ResourceRow | None,
        source: access.ResourceRow,
    ) -> int:
        """Prevent overwriting a destination owned by a different source file."""
        last = 0
        if existing:
            binding = access.read_binding(self.aip_studio_repository, conn, existing)
            if not binding.release or binding.release["source_resource_id"] != source["id"]:
                raise ConflictDetected("This published file has a different source")
            last = binding.release["version"]
        if last != cmd.expected_version:
            raise ConflictDetected("Published version changed", details={"currentVersion": last})
        return number(last + 1, "version")

    def set_assist(self, ctx: RequestContext, cmd: AssistExposure, *, idempotency_key: str) -> Payload:
        """Change discoverability without republishing or granting access to any file."""
        require_workspace_user(ctx)
        cmd.validate()
        self.runtime_service._require_write_traffic_open(
            ctx, operation="aip.studio.assist", resource_type=access.SURFACE, resource_id=cmd.ref
        )
        catalog = self.resource_catalog_service
        with self.engine.begin() as conn:
            access.lock_request(catalog, conn, ctx, idempotency_key)
            result = execute_once(
                catalog,
                conn,
                ctx,
                "aip.studio.change",
                idempotency_key,
                {"operation": "assist", "change": asdict(cmd)},
                lambda tx, actor, now: self._set_exposure(tx, actor, cmd, idempotency_key, now),
            )
            current = access.read_file(catalog, conn, ctx, cmd.ref, require_editor=True)
            if result["projectId"] != current["project_id"] or result["rid"] != current["rid"]:
                raise ConflictDetected("AIP file location changed")
            return result

    def _set_exposure(
        self, conn: TransactionContext, ctx: RequestContext, cmd: AssistExposure, key: str, now: str
    ) -> Payload:
        """Serialize the exposure switch with simultaneous publish and permission changes."""
        catalog = self.resource_catalog_service
        resource = access.read_file(catalog, conn, ctx, cmd.ref, require_editor=True)
        target = access.Target(cmd.ref, resource["display_name"], resource["project_id"], resource["folder_id"])
        locked = access.write_location(catalog, conn, ctx, target, now)
        if locked != resource or not locked:
            raise ConflictDetected("Refresh the published chatbot")
        pin = access.read_binding(self.aip_studio_repository, conn, locked)
        if pin.kind != "chatbot" or not pin.release:
            raise ValidationFailed("Only published chatbots can be enabled for AIP Assist")
        revision = locked["metadata"].get("assistRevision", 0)
        if revision != cmd.expected_revision or pin.version != cmd.expected_version:
            raise ConflictDetected("Assist settings or published version changed. Refresh and try again.")
        metadata = {
            "assistRevision": number(cmd.expected_revision + 1, "assistRevision"),
            "assistEnabled": cmd.is_enabled,
        }
        access.save_resource(catalog, conn, ctx, target, locked, metadata, now, is_release=True)
        result = {"rid": locked["rid"], "projectId": locked["project_id"], "version": pin.version, **metadata}
        self._audit_change(conn, ctx, "aip.studio.assist.updated", result, key)
        return result

    def _audit_change(
        self, conn: TransactionContext, ctx: RequestContext, event: str, result: Payload, key: str
    ) -> None:
        """Record metadata and a delivery receipt in the file transaction."""
        rid = str(result["rid"])
        self.runtime_service._audit(
            conn,
            ctx,
            event_type=event,
            resource_type=access.SURFACE,
            resource_id=rid,
            action=event,
            policy_decision={"requiredProjectRole": "editor"},
            after_ref=result,
            correlation_id=ctx.request_id,
        )
        record = self.runtime_service._outbox(
            conn,
            ctx,
            event,
            access.SURFACE,
            rid,
            result,
            idempotency_key=command_id(rid, key),
            correlation_id=ctx.request_id,
        )
        if record is None:
            raise ConflictDetected("The file change could not be recorded")
