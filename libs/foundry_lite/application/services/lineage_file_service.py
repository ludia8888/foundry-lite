"""Save a graph as a catalog resource while retaining the source datasets' independent policies."""

from __future__ import annotations

from dataclasses import dataclass
from uuid import uuid4

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.resource_catalog_repository import ResourceRow
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.dataset_lineage import DatasetLineageService
from foundry_lite.application.services.lineage_file_document import LineageDocument, visible_node_ids
from foundry_lite.application.services.resource_catalog_access import project_with_role
from foundry_lite.application.services.resource_catalog_payloads import (
    require_text,
    resource_payload,
    stable_request_hash,
)
from foundry_lite.application.services.resource_catalog_policy import require_project_role
from foundry_lite.application.services.resource_catalog_records import resource_record
from foundry_lite.application.services.resource_catalog_service import ResourceCatalogService
from foundry_lite.application.services.resource_catalog_tree import require_active
from foundry_lite.application.services.runtime_service import RuntimeService
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, NotFound, PermissionDenied, ValidationFailed

GRAPH_TYPE = "data_lineage"
GRAPH_FIELD = "lineageDocument"


@dataclass(frozen=True)
class GraphDestination:
    project_id: str
    display_name: str
    folder_id: str | None = None

    def fields(self) -> dict[str, object]:
        name = require_text(self.display_name, "displayName")
        if len(name) > 200 or any(ord(c) < 32 for c in self.display_name):
            raise ValidationFailed("invalid graph name")
        return {"projectId": self.project_id, "folderId": self.folder_id, "displayName": name}


class LineageFileService(CoreService):
    """Persist only validated graph state, never cached data, SQL, grant lists or run details."""

    required_dependencies = ("engine", "resource_catalog_repository")
    required_collaborators = ("dataset_lineage_service", "resource_catalog_service", "runtime_service")
    resource_catalog_service: ResourceCatalogService
    dataset_lineage_service: DatasetLineageService
    runtime_service: RuntimeService

    def create_lineage_file(
        self,
        destination: GraphDestination,
        document: LineageDocument,
        *,
        ctx: RequestContext,
        idempotency_key: str,
    ) -> dict[str, object]:
        request = {**destination.fields(), "document": document.payload()}
        return self.resource_catalog_service._mutation(
            ctx,
            "lineage.files.create",
            idempotency_key,
            request,
            lambda conn, actor, now: self._create_file(conn, actor, destination, document, now, idempotency_key),
        )

    def update_lineage_file(
        self,
        rid: str,
        document: LineageDocument,
        *,
        expected_updated_at: str,
        ctx: RequestContext,
        idempotency_key: str,
    ) -> dict[str, object]:
        request = {"rid": rid, "expectedUpdatedAt": expected_updated_at, "document": document.payload()}
        return self.resource_catalog_service._mutation(
            ctx,
            "lineage.files.update",
            idempotency_key,
            request,
            lambda conn, actor, now: self._replace_file(
                conn, actor, rid, document, expected_updated_at, now, idempotency_key
            ),
        )

    def get_lineage_file(self, rid: str, *, ctx: RequestContext) -> dict[str, object]:
        with self.engine.begin() as conn:
            row = self._graph_row(conn, ctx, rid)
            _, role = project_with_role(self.resource_catalog_service, conn, ctx, row["project_id"])
            require_project_role(role, "viewer", project_id=row["project_id"])
            require_active(row["status"])
            document = LineageDocument.parse(row["metadata"].get(GRAPH_FIELD))
        visible = self._available_nodes(ctx, document)
        hidden = len(set(document.ids) - visible)
        return {
            "resource": resource_payload(row),
            "document": document.payload(visible),
            "hiddenNodeCount": hidden,
            "canEdit": role in {"editor", "owner"} and hidden == 0,
        }

    def _available_nodes(self, ctx: RequestContext, document: LineageDocument) -> set[str]:
        graph = self.dataset_lineage_service.query_lineage_graph(
            ctx=ctx,
            branch=document.branch,
            version_id=document.version_id,
        )
        runs = self.runtime_service.query_runs(ctx=ctx, limit=100)
        return visible_node_ids(graph, runs)

    def _graph_row(self, conn: TransactionContext, ctx: RequestContext, rid: str) -> ResourceRow:
        row = self.resource_catalog_service._resource_by_rid(conn, ctx, rid)
        if row["resource_type"] != GRAPH_TYPE or row["source_surface"] != GRAPH_TYPE:
            raise NotFound("graph file not found")
        return row

    def _create_file(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        destination: GraphDestination,
        doc: LineageDocument,
        now: str,
        key: str,
    ) -> dict[str, object]:
        self.resource_catalog_service._require_project(conn, ctx, destination.project_id, "editor")
        self.resource_catalog_service._require_parent_folder(conn, ctx, destination.project_id, destination.folder_id)
        if not self._available_nodes(ctx, doc).issuperset(doc.ids):
            raise PermissionDenied("only currently visible lineage nodes can be saved")
        record = resource_record(
            ctx,
            resource_type=GRAPH_TYPE,
            source_surface=GRAPH_TYPE,
            source_ref=str(uuid4()),
            operations_path=None,
            project_id=destination.project_id,
            folder_id=destination.folder_id,
            display_name=destination.display_name.strip(),
            metadata={GRAPH_FIELD: doc.payload()},
            now=now,
        )
        row = self.resource_catalog_repository.upsert_resource(transaction=conn, record=record)
        return self._receipt(conn, ctx, row, doc, "created", now, key)

    def _replace_file(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        rid: str,
        doc: LineageDocument,
        expected: str,
        now: str,
        key: str,
    ) -> dict[str, object]:
        old = self._graph_row(conn, ctx, rid)
        self.resource_catalog_service._require_project(conn, ctx, old["project_id"], "editor")
        require_active(old["status"])
        if old["updated_at"] != expected:
            raise ConflictDetected("graph file has changed. Reload it or save as a new file")
        before = LineageDocument.parse(old["metadata"].get(GRAPH_FIELD))
        if (before.branch, before.version_id) != (doc.branch, doc.version_id):
            raise ConflictDetected("use Save As to store a different branch or pinned version")
        visible = self._available_nodes(ctx, doc)
        if not visible.issuperset(before.ids) or not visible.issuperset(doc.ids):
            raise PermissionDenied("partial graph edits require Save As")
        metadata = {**old["metadata"], GRAPH_FIELD: doc.payload()}
        row = self.resource_catalog_repository.update_resource(
            transaction=conn,
            tenant_id=ctx.tenant_id,
            resource_id=old["id"],
            values={"updated_at": now, "metadata": metadata},
        )
        if row is None:
            raise ConflictDetected("graph is no longer available")
        return self._receipt(conn, ctx, row, doc, "updated", now, key)

    def _receipt(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        row: ResourceRow,
        doc: LineageDocument,
        action: str,
        now: str,
        key: str,
    ) -> dict[str, object]:
        event = "lineage.graph." + action
        proof: dict[str, object] = {
            "projectId": row["project_id"],
            "rid": row["rid"],
            "nodeCount": len(doc.ids),
            "documentHash": stable_request_hash(doc.payload()),
            "updatedAt": now,
        }
        self.resource_catalog_service._audit(conn, ctx, event, GRAPH_TYPE, row["rid"], action, proof, now=now)
        self.resource_catalog_service._outbox(conn, ctx, event, GRAPH_TYPE, row["rid"], proof, key=key, now=now)
        return {"resource": resource_payload(row)}
