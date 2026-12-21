"""Commands and safe read projections for AIP Builder files and separate Manager publications."""

from __future__ import annotations

from dataclasses import dataclass

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.aip_studio_repository import (
    AipStudioRepository,
    StudioRelease,
    StudioVersion,
    StudioVersionSummary,
)
from foundry_lite.application.services.aip import studio_agent_definition as agent
from foundry_lite.application.services.aip.studio_access import Binding, Target, require_ref
from foundry_lite.application.services.aip.studio_validation import Payload, bounded, choice, number, text
from foundry_lite.application.services.resource_catalog_payloads import resource_payload
from foundry_lite.domain.errors import ValidationFailed


@dataclass(frozen=True)
class Draft:
    target: Target
    expected_revision: int
    kind: str
    definition: Payload
    description: str = ""
    note: str = ""

    def validate(self) -> None:
        require_ref(self.target.ref)
        number(self.expected_revision, "expectedRevision", 0)
        choice(self.kind, {"agent", "chatbot"}, "kind")
        text(self.target.name, "name")
        text(self.description, "description", maximum=1500, is_optional=True)
        text(self.note, "note", maximum=500, is_optional=True)
        bounded(self.definition)


@dataclass(frozen=True)
class Publication:
    target: Target
    source_ref: str
    source_revision: int
    expected_version: int
    note: str = ""

    def validate(self) -> None:
        require_ref(self.source_ref)
        require_ref(self.target.ref)
        if self.source_ref == self.target.ref:
            raise ValidationFailed("Publish to a separate file")
        text(self.target.name, "name")
        number(self.source_revision, "sourceRevision")
        number(self.expected_version, "expectedVersion", 0)
        text(self.note, "note", maximum=500, is_optional=True)


def version_summary(row: StudioVersionSummary) -> Payload:
    return {
        "revision": row["revision"],
        "name": row["name"],
        "note": row["note"],
        "author": row["author_id"],
        "createdAt": row["created_at"],
        "hash": row["content_hash"],
    }


def release_summary(row: StudioRelease) -> Payload:
    return {
        "version": row["version"],
        "sourceRevision": row["source_revision"],
        "note": row["note"],
        "author": row["author_id"],
        "createdAt": row["created_at"],
    }


def file_view(binding: Binding, *, can_review_source: bool, is_favorite: bool) -> Payload:
    snapshot = binding.snapshot
    definition = snapshot["definition"]
    return {
        "resource": resource_payload(binding.row, is_favorite=is_favorite),
        "kind": binding.kind,
        "isPublished": bool(binding.release),
        "description": snapshot["description"],
        "name": binding.row["display_name"] if binding.release else snapshot["name"],
        "sourceRef": (binding.release["source_ref"] if binding.release else binding.row["source_ref"])
        if can_review_source
        else None,
        "revision": snapshot["revision"],
        "version": binding.version,
        "definition": definition if can_review_source else agent.public_definition(definition),
        "canReviewSource": can_review_source,
        "model": snapshot["model_pin"],
    }


def read_history(
    repo: AipStudioRepository, conn: TransactionContext, binding: Binding, before: int | None
) -> list[Payload]:
    row = binding.row
    if binding.release:
        return [
            release_summary(r)
            for r in repo.list_releases(transaction=conn, tenant_id=row["tenant_id"], resource_id=row["id"])
        ]
    return [
        version_summary(v)
        for v in repo.list_versions(transaction=conn, tenant_id=row["tenant_id"], resource_id=row["id"], before=before)
    ]


def proof(snapshot: StudioVersion, binding: Binding) -> Payload:
    row = binding.row
    return {
        "ref": row["source_ref"],
        "rid": row["rid"],
        "projectId": row["project_id"],
        "revision": snapshot["revision"],
        "version": binding.version,
        "hash": snapshot["content_hash"],
        "path": row["operations_path"],
    }
