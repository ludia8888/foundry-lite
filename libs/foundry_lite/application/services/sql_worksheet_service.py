"""Authorize saved SQL against the current user and the current project on every access."""

from __future__ import annotations

from typing import cast

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.resource_catalog_repository import ResourceRow
from foundry_lite.application.ports.sql_worksheet_repository import (
    WorksheetDocument,
    WorksheetDraftRow,
    WorksheetRow,
    WorksheetVersionRow,
)
from foundry_lite.application.primitives import _new_id
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.resource_browser import visible_projects
from foundry_lite.application.services.resource_catalog_access import project_with_role
from foundry_lite.application.services.resource_catalog_commands import MutationWriter, execute_once
from foundry_lite.application.services.resource_catalog_payloads import require_text, stable_request_hash
from foundry_lite.application.services.resource_catalog_policy import can_read, require_project_role
from foundry_lite.application.services.resource_catalog_records import resource_record
from foundry_lite.application.services.resource_catalog_service import ResourceCatalogService
from foundry_lite.application.services.resource_catalog_tree import require_active
from foundry_lite.application.services.runtime_service import RuntimeService
from foundry_lite.application.services.sql_worksheet_documents import (
    WORKSHEET_TYPE,
    AccessibleSheet,
    OpenWorksheet,
    WorksheetChange,
    WorksheetList,
    WorksheetReceipt,
    WorksheetTarget,
    history_entry,
    personal_draft,
    validate_document,
)
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, NotFound, PermissionDenied, ValidationFailed

_READ = "sql:worksheet:read"
_WRITE = "sql:worksheet:write"


class SqlWorksheetService(CoreService):
    required_dependencies = ("engine", "policy", "resource_catalog_repository", "sql_worksheet_repository")
    required_collaborators = ("resource_catalog_service", "runtime_service")
    runtime_service: RuntimeService
    resource_catalog_service: ResourceCatalogService

    def _actor(self, ctx: RequestContext, *, is_write: bool = False) -> None:
        if ctx.application_id is not None or not ctx.actor_user_id.strip():
            raise PermissionDenied("a SQL worksheet requires a user")
        self.policy.require(ctx, _READ)
        if is_write:
            self.policy.require(ctx, _WRITE)

    def list_worksheets(self, *, ctx: RequestContext) -> WorksheetList:
        self._actor(ctx)
        can_write = self.policy.decide(ctx, _WRITE).allowed
        with self.engine.begin() as conn:
            projects = visible_projects(self.resource_catalog_repository, conn, ctx)
            rights = {p["id"]: role for p, role in projects if p["status"] == "active" and can_read(role)}
            resources = self.resource_catalog_repository.list_resources(
                transaction=conn,
                tenant_id=ctx.tenant_id,
                project_ids=list(rights),
                folder_id=None,
                include_trashed=False,
            )
            entries = {item["rid"]: item for item in resources if _is_worksheet(item)}
            rows = self.sql_worksheet_repository.list_worksheets(
                transaction=conn,
                tenant_id=ctx.tenant_id,
                actor_user_id=ctx.actor_user_id,
                resource_rids=list(entries),
                limit=201,
            )
        editors = {pid for pid, role in rights.items() if role in {"owner", "editor"}}
        return _library(rows, entries, editors, can_write)

    def get_worksheet(
        self, worksheet_id: str, *, ctx: RequestContext, version: int | None = None, before: int | None = None
    ) -> OpenWorksheet:
        self._actor(ctx)
        with self.engine.begin() as conn:
            sheet = self._accessible(conn, ctx, worksheet_id)
            head = sheet.row["head"]
            selected = head if version is None else version
            if selected > head:
                raise NotFound("worksheet version not found")
            document = self._version(conn, ctx, worksheet_id, selected)["document"]
            history = self.sql_worksheet_repository.list_revisions(
                transaction=conn,
                tenant_id=ctx.tenant_id,
                worksheet_id=worksheet_id,
                before=min(before, head + 1) if before is not None else head + 1,
                limit=51,
            )
            pending = self._pending(conn, ctx, worksheet_id) if sheet.editable and version is None else None
            return OpenWorksheet(
                worksheet=sheet.summary(),
                version=selected,
                document=document,
                draft=personal_draft(pending),
                history=[history_entry(item) for item in history[:50]],
                hasMoreHistory=len(history) > 50,
            )

    def _row(self, conn: TransactionContext, ctx: RequestContext, worksheet_id: str) -> WorksheetRow:
        row = self.sql_worksheet_repository.worksheet_by_id(
            transaction=conn, tenant_id=ctx.tenant_id, worksheet_id=worksheet_id
        )
        if row is None or (row["resource_rid"] is None and row["owner_user_id"] != ctx.actor_user_id):
            raise NotFound("worksheet not found")
        return row

    def _accessible(
        self, conn: TransactionContext, ctx: RequestContext, worksheet_id: str, *, is_write: bool = False
    ) -> AccessibleSheet:
        row = self._row(conn, ctx, worksheet_id)
        editable = self.policy.decide(ctx, _WRITE).allowed
        rid = row["resource_rid"]
        if rid is None:
            return AccessibleSheet(row, None, editable)
        catalog = self.resource_catalog_service
        resource = catalog._resource_by_rid(conn, ctx, rid)
        if not _is_worksheet(resource) or resource["source_ref"] != worksheet_id:
            raise NotFound("worksheet not found")
        project, role = project_with_role(catalog, conn, ctx, resource["project_id"])
        require_project_role(role, "editor" if is_write else "viewer", project_id=resource["project_id"])
        require_active(project["status"])
        require_active(resource["status"])
        return AccessibleSheet(row, resource, editable and role in {"owner", "editor"})

    def _pending(self, conn: TransactionContext, ctx: RequestContext, worksheet_id: str) -> WorksheetDraftRow | None:
        return self.sql_worksheet_repository.user_draft(
            transaction=conn, tenant_id=ctx.tenant_id, worksheet_id=worksheet_id, actor_user_id=ctx.actor_user_id
        )

    def _version(
        self, conn: TransactionContext, ctx: RequestContext, worksheet_id: str, version: int
    ) -> WorksheetVersionRow:
        row = self.sql_worksheet_repository.worksheet_version(
            transaction=conn, tenant_id=ctx.tenant_id, worksheet_id=worksheet_id, version=version
        )
        if row is None:
            raise NotFound("worksheet version not found")
        return row

    def create_worksheet(
        self, target: WorksheetTarget, document: WorksheetDocument, *, ctx: RequestContext, idempotency_key: str
    ) -> WorksheetReceipt:
        self._actor(ctx, is_write=True)
        validate_document(document, is_draft=False)
        request = {**target.request(), "document": document}
        return self._write(
            ctx,
            "create",
            idempotency_key,
            None,
            request,
            lambda conn, actor, now: self._create(conn, actor, target, document, now, idempotency_key),
        )

    def save_worksheet(self, change: WorksheetChange, *, ctx: RequestContext, idempotency_key: str) -> WorksheetReceipt:
        self._actor(ctx, is_write=True)
        return self._write(
            ctx,
            "save",
            idempotency_key,
            change.worksheet_id,
            change.request(is_draft=False),
            lambda conn, actor, now: self._save(conn, actor, change, now, idempotency_key),
        )

    def update_worksheet_draft(
        self, change: WorksheetChange, *, ctx: RequestContext, idempotency_key: str
    ) -> WorksheetReceipt:
        self._actor(ctx, is_write=True)
        return self._write(
            ctx,
            "draft",
            idempotency_key,
            change.worksheet_id,
            change.request(is_draft=True),
            lambda conn, actor, now: self._draft(conn, actor, change, now, idempotency_key),
        )

    def _write(
        self,
        ctx: RequestContext,
        action: str,
        key: str,
        worksheet_id: str | None,
        request: dict[str, object],
        writer: MutationWriter,
    ) -> WorksheetReceipt:
        require_text(key, "idempotency_key")
        if len(key) > 200:
            raise ValidationFailed("idempotency key is too long")
        with self.engine.begin() as conn:
            self.sql_worksheet_repository.lock_write(
                transaction=conn, tenant_id=ctx.tenant_id, key=key, worksheet_id=worksheet_id
            )
            if worksheet_id:
                request["rid"] = self._row(conn, ctx, worksheet_id)["resource_rid"]
            response = execute_once(
                self.resource_catalog_service, conn, ctx, "sql.worksheets." + action, key, request, writer
            )
            # The receipt carries identifiers only. Even exact replay needs fresh edit rights.
            self._accessible(conn, ctx, str(response["worksheetId"]), is_write=True)
            return cast(WorksheetReceipt, response)

    def _new_resource(
        self, conn: TransactionContext, ctx: RequestContext, target: WorksheetTarget, worksheet_id: str, now: str
    ) -> str | None:
        if target.project_id is None:
            return None
        catalog = self.resource_catalog_service
        project = catalog._require_project(conn, ctx, target.project_id, "editor")
        require_active(project["status"])
        catalog._require_parent_folder(conn, ctx, target.project_id, target.folder_id)
        record = resource_record(
            ctx,
            resource_type=WORKSHEET_TYPE,
            source_surface=WORKSHEET_TYPE,
            source_ref=worksheet_id,
            operations_path=None,
            project_id=target.project_id,
            folder_id=target.folder_id,
            display_name=target.name.strip(),
            metadata={},
            now=now,
        )
        item = self.resource_catalog_repository.upsert_resource(transaction=conn, record=record)
        return item["rid"]

    def _create(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        target: WorksheetTarget,
        document: WorksheetDocument,
        now: str,
        key: str,
    ) -> dict[str, object]:
        worksheet_id = _new_id("ws")
        rid = self._new_resource(conn, ctx, target, worksheet_id, now)
        self.sql_worksheet_repository.insert_worksheet(
            transaction=conn,
            record=WorksheetRow(
                id=worksheet_id,
                tenant_id=ctx.tenant_id,
                owner_user_id=ctx.actor_user_id,
                display_name=target.name.strip(),
                resource_rid=rid,
                head=1,
                created_at=now,
                updated_at=now,
            ),
        )
        self._append(conn, ctx, worksheet_id, 1, document, now, None)
        return self._receipt(conn, ctx, "created", worksheet_id, 1, None, now, key)

    def _append(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        worksheet_id: str,
        version: int,
        document: WorksheetDocument,
        now: str,
        restored_from: int | None,
    ) -> None:
        self.sql_worksheet_repository.insert_version(
            transaction=conn,
            record=WorksheetVersionRow(
                tenant_id=ctx.tenant_id,
                worksheet_id=worksheet_id,
                version=version,
                author_user_id=ctx.actor_user_id,
                document=document,
                restored_from=restored_from,
                created_at=now,
            ),
        )

    def _save(
        self, conn: TransactionContext, ctx: RequestContext, change: WorksheetChange, now: str, key: str
    ) -> dict[str, object]:
        sheet = self._accessible(conn, ctx, change.worksheet_id, is_write=True)
        pending = self._pending(conn, ctx, change.worksheet_id)
        change.require_current(sheet.row, pending, is_discard=False)
        document = change.document
        if change.restore is not None:
            if not 0 < change.restore < sheet.row["head"]:
                raise ValidationFailed("select an earlier worksheet version")
            document = self._version(conn, ctx, change.worksheet_id, change.restore)["document"]
        if document is None:
            raise ValidationFailed("a version requires a document")
        updated = self.sql_worksheet_repository.advance_worksheet(
            transaction=conn,
            tenant_id=ctx.tenant_id,
            worksheet_id=change.worksheet_id,
            expected_version=change.expected_version,
            now=now,
        )
        if not updated:
            raise ConflictDetected("worksheet version changed")
        self._append(conn, ctx, change.worksheet_id, change.expected_version + 1, document, now, change.restore)
        if pending:
            self._discard(conn, ctx, pending)
        if sheet.resource:
            self._touch(conn, ctx, sheet.resource, now)
        action = "restored" if change.restore else "saved"
        return self._receipt(conn, ctx, action, change.worksheet_id, change.expected_version + 1, None, now, key)

    def _touch(self, conn: TransactionContext, ctx: RequestContext, item: ResourceRow, now: str) -> None:
        updated = self.resource_catalog_repository.update_resource(
            transaction=conn, tenant_id=ctx.tenant_id, resource_id=item["id"], values={"updated_at": now}
        )
        if updated is None:
            raise ConflictDetected("the worksheet file changed")

    def _draft(
        self, conn: TransactionContext, ctx: RequestContext, change: WorksheetChange, now: str, key: str
    ) -> dict[str, object]:
        worksheet_id = change.worksheet_id
        sheet = self._accessible(conn, ctx, worksheet_id, is_write=True)
        pending = self._pending(conn, ctx, worksheet_id)
        change.require_current(sheet.row, pending, is_discard=change.document is None)
        if change.document is None:
            if pending is None:
                raise ConflictDetected("no personal draft to discard")
            self._discard(conn, ctx, pending)
            return self._receipt(conn, ctx, "draft.discarded", worksheet_id, sheet.row["head"], None, now, key)
        revision = _new_id("draft")
        row = WorksheetDraftRow(
            tenant_id=ctx.tenant_id,
            worksheet_id=worksheet_id,
            actor_user_id=ctx.actor_user_id,
            base_version=sheet.row["head"],
            revision=revision,
            document=change.document,
            updated_at=now,
        )
        if not self.sql_worksheet_repository.put_draft(
            transaction=conn, record=row, expected_revision=change.expected_draft
        ):
            raise ConflictDetected("the personal draft changed")
        return self._receipt(conn, ctx, "draft.saved", worksheet_id, sheet.row["head"], revision, now, key)

    def _discard(self, conn: TransactionContext, ctx: RequestContext, draft: WorksheetDraftRow) -> None:
        deleted = self.sql_worksheet_repository.remove_draft(
            transaction=conn,
            tenant_id=ctx.tenant_id,
            worksheet_id=draft["worksheet_id"],
            actor_user_id=ctx.actor_user_id,
            expected_revision=draft["revision"],
        )
        if not deleted:
            raise ConflictDetected("the personal draft changed")

    def _audit_change(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        worksheet_id: str,
        action: str,
        proof: dict[str, object],
    ) -> None:
        self.runtime_service._audit(
            conn,
            ctx,
            event_type="sql.worksheet." + action,
            resource_type=WORKSHEET_TYPE,
            resource_id=worksheet_id,
            action=action,
            policy_decision={"permission": _WRITE},
            after_ref=proof,
            correlation_id=ctx.request_id,
        )

    def _receipt(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        action: str,
        worksheet_id: str,
        version: int,
        draft_revision: str | None,
        now: str,
        key: str,
    ) -> dict[str, object]:
        event = "sql.worksheet." + action
        proof: dict[str, object] = {
            "worksheetId": worksheet_id,
            "version": version,
            "draftRevision": draft_revision,
            "updatedAt": now,
        }
        self._audit_change(conn, ctx, worksheet_id, action, proof)
        reference = stable_request_hash({"id": worksheet_id, "action": action, "key": key})
        recorded = self.runtime_service._outbox(
            conn,
            ctx,
            event,
            WORKSHEET_TYPE,
            worksheet_id,
            proof,
            idempotency_key="worksheet:" + reference,
            correlation_id=ctx.request_id,
        )
        if recorded is None:
            raise ConflictDetected("worksheet receipt is not available, retry the same request")
        return proof


def _library(
    rows: list[WorksheetRow], entries: dict[str, ResourceRow], editors: set[str], can_write: bool
) -> WorksheetList:
    items = []
    for row in rows[:200]:
        resource = entries.get(row["resource_rid"] or "")
        if row["resource_rid"] and (resource is None or resource["source_ref"] != row["id"]):
            continue
        editable = resource is None or resource["project_id"] in editors
        items.append(AccessibleSheet(row, resource, can_write and editable).summary())
    return WorksheetList(items=items, hasMore=len(rows) > 200, canCreate=can_write)


def _is_worksheet(item: ResourceRow) -> bool:
    return item["resource_type"] == WORKSHEET_TYPE and item["source_surface"] == WORKSHEET_TYPE
