"""Project file references and direct dataset bookmarks with independent authorization."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.dataset_repository import DatasetRepository
from foundry_lite.application.services.resource_catalog_mutations import ResourceCatalogMutationHost, _record
from foundry_lite.application.services.resource_catalog_payloads import (
    require_text,
    resource_payload,
    stable_request_hash,
)
from foundry_lite.application.services.resource_catalog_records import resource_record
from foundry_lite.application.services.resource_catalog_tree import require_active
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, NotFound, PermissionDenied, ValidationFailed
from foundry_lite.security.policy import PolicyService

type ReferenceKind = Literal["dataset", "file"]
REFERENCE_SURFACE = "project_reference"
REFERENCE_TYPES = {"dataset": "dataset_link", "file": "file_reference"}


@dataclass(frozen=True)
class ProjectReference:
    project_id: str
    kind: ReferenceKind
    target: str
    display_name: str
    folder_id: str | None = None

    def request(self) -> dict[str, object]:
        if self.kind not in REFERENCE_TYPES:
            raise ValidationFailed("choose a dataset or file")
        name = require_text(self.display_name, "displayName")
        target = require_text(self.target, "target")
        if len(name) > 200 or len(target) > 512 or any(ord(c) < 32 for c in self.display_name + self.target):
            raise ValidationFailed("invalid project reference")
        selector = "rid" if self.kind == "file" else "datasetId"
        return {"projectId": self.project_id, "folderId": self.folder_id, "displayName": name, selector: target}


@dataclass(frozen=True)
class ReferenceResolver:
    catalog: ResourceCatalogMutationHost
    datasets: DatasetRepository
    policy: PolicyService

    def resolve_project_reference(self, conn: TransactionContext, actor: RequestContext, rid: str) -> dict[str, str]:
        row = self.catalog._resource_by_rid(conn, actor, rid)
        self.catalog._require_project(conn, actor, row["project_id"], "viewer")
        require_active(row["status"])
        target = row["metadata"].get("referenceTarget")
        if row["source_surface"] != REFERENCE_SURFACE or not isinstance(target, str):
            raise NotFound("not a project reference")
        if row["resource_type"] == "dataset_link":
            return self.dataset(conn, actor, target)
        if row["resource_type"] == "file_reference":
            return self.file(conn, actor, target)
        raise NotFound("reference type is unavailable")

    def dataset(self, conn: TransactionContext, actor: RequestContext, target: str) -> dict[str, str]:
        self.policy.require(actor, "dataset:read")
        row = self.datasets.dataset_by_id(transaction=conn, tenant_id=actor.tenant_id, dataset_id=target)
        if not row or row["status"] != "active":
            raise NotFound("dataset is unavailable")
        self.policy.require_dataset_classification(actor, row["classification"])
        return {"kind": "dataset", "datasetRef": row["namespace"] + "." + row["name"], "datasetId": row["id"]}

    def file(self, conn: TransactionContext, actor: RequestContext, target: str) -> dict[str, str]:
        row = self.catalog._resource_by_rid(conn, actor, target)
        try:
            self.catalog._require_project(conn, actor, row["project_id"], "viewer")
        except PermissionDenied as exc:
            raise PermissionDenied("source file access is required") from exc
        require_active(row["status"])
        if row["source_surface"] == REFERENCE_SURFACE:
            raise ValidationFailed("select the original file instead of a reference")
        return {"kind": "file", "rid": row["rid"], "projectId": row["project_id"]}

    def validate(self, conn: TransactionContext, actor: RequestContext, ref: ProjectReference) -> str:
        self.catalog._require_project(conn, actor, ref.project_id, "editor")
        self.catalog._require_parent_folder(conn, actor, ref.project_id, ref.folder_id)
        if ref.kind == "file":
            source = self.file(conn, actor, ref.target)
            if source["projectId"] == ref.project_id:
                raise ValidationFailed("the file is already in this project")
        else:
            self.dataset(conn, actor, ref.target)
        key = stable_request_hash({"project": ref.project_id, "kind": ref.kind, "target": ref.target})
        existing = self.catalog.resource_catalog_repository.resource_by_source(
            transaction=conn,
            tenant_id=actor.tenant_id,
            source_surface=REFERENCE_SURFACE,
            source_ref=key,
        )
        if existing:
            raise ConflictDetected(
                "reference already exists", details={"status": existing["status"], "rid": existing["rid"]}
            )
        return key


def create_reference_mutation(
    resolver: ReferenceResolver,
    conn: TransactionContext,
    ctx: RequestContext,
    ref: ProjectReference,
    key: str,
    now: str,
) -> dict[str, object]:
    digest = resolver.validate(conn, ctx, ref)
    record = resource_record(
        ctx,
        resource_type=REFERENCE_TYPES[ref.kind],
        source_surface=REFERENCE_SURFACE,
        source_ref=digest,
        display_name=ref.display_name.strip(),
        project_id=ref.project_id,
        folder_id=ref.folder_id,
        operations_path=None,
        metadata={"referenceTarget": ref.target},
        now=now,
    )
    row = resolver.catalog.resource_catalog_repository.upsert_resource(transaction=conn, record=record)
    payload: dict[str, object] = {"resource": resource_payload(row)}
    _record(resolver.catalog, conn, ctx, "project.reference.added", "resource", row["rid"], "add", payload, key, now)
    return payload
