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
from foundry_lite.application.ports.resource_catalog_repository import ResourceRow
from foundry_lite.application.services.aip import studio_agent_definition as agent
from foundry_lite.application.services.aip import studio_builtin as builtin
from foundry_lite.application.services.aip.logic import compiler as logic
from foundry_lite.application.services.aip.model_catalog import ModelChoice
from foundry_lite.application.services.aip.studio_access import Binding, Target, require_ref
from foundry_lite.application.services.aip.studio_validation import Payload, bounded, choice, number, text
from foundry_lite.application.services.resource_catalog_payloads import resource_payload, stable_request_hash
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ValidationFailed


@dataclass(frozen=True)
class Draft:
    """Proposed immutable document revision, conditional on the editor's last observed version."""

    target: Target
    expected_revision: int
    kind: str
    definition: Payload
    description: str = ""
    note: str = ""

    def validate(self) -> None:
        require_ref(self.target.ref)
        number(self.expected_revision, "expectedRevision", 0)
        choice(self.kind, {"agent", "chatbot", "logic"}, "kind")
        text(self.target.name, "name")
        text(self.description, "description", maximum=1500, is_optional=True)
        text(self.note, "note", maximum=500, is_optional=True)
        bounded(self.definition)

    def problems(self, model: ModelChoice) -> list[str]:
        """Keep incomplete definitions editable while reporting errors that block publication."""
        checker = logic if self.kind == "logic" else agent
        return checker.check_definition(self.definition, model, is_publishing=False)


@dataclass(frozen=True)
class AssistExposure:
    """Version-checked discovery control for one published chatbot, independent of draft editing."""

    ref: str
    expected_version: int
    expected_revision: int
    is_enabled: bool

    def validate(self) -> None:
        require_ref(self.ref)
        number(self.expected_version, "expectedVersion")
        number(self.expected_revision, "expectedRevision", 0)
        if type(self.is_enabled) is not bool:
            raise ValidationFailed("Expected isEnabled")


@dataclass(frozen=True)
class Publication:
    """Named release of a single checked source revision into a separate Compass file."""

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

    def check_release(self, binding: Binding, selected: ModelChoice) -> None:
        """Repeat validation on the frozen definition at the release boundary."""
        checker = logic if binding.kind == "logic" else agent
        checker.check_definition(binding.snapshot["definition"], selected, is_publishing=True)


def command_id(rid: str, key: str) -> str:
    """Scope the delivery key to this file without emitting the client's request key."""
    return "studio:" + stable_request_hash({"rid": rid, "key": key})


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
    """Expose author settings only to callers with source access."""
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
        "definition": definition if can_review_source else _interface(binding.kind, definition),
        "canReviewSource": can_review_source,
        "model": snapshot["model_pin"],
    }


def built_in_view(ctx: RequestContext, ref: str, models: tuple[ModelChoice, ...], version: int | None) -> Payload:
    """Project public mode descriptions without creating a Compass resource on a read."""
    if version not in (None, 1):
        raise ValidationFailed("Unknown workspace mode version")
    binding = builtin.describe(ctx, ref, models)
    return {**file_view(binding, can_review_source=False, is_favorite=False), "history": [], "publications": []}


def read_history(
    repo: AipStudioRepository, conn: TransactionContext, binding: Binding, before: int | None
) -> list[Payload]:
    """Return draft metadata or publication metadata without copying earlier instructions."""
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


def snapshot_record(
    ctx: RequestContext, cmd: Draft, row: ResourceRow, model: ModelChoice, revision: int, now: str
) -> StudioVersion:
    """Pin model identity and content at save time for reproducible previews."""
    payload = {
        "name": cmd.target.name,
        "description": cmd.description,
        "definition": cmd.definition,
        "model": model.pin(),
    }
    return StudioVersion(
        tenant_id=ctx.tenant_id,
        resource_id=row["id"],
        revision=revision,
        kind=cmd.kind,
        name=cmd.target.name,
        description=cmd.description,
        author_id=ctx.actor_user_id,
        created_at=now,
        note=cmd.note,
        definition=cmd.definition,
        model_pin=dict(model.pin()),
        content_hash=stable_request_hash(payload),
    )


def release_record(
    ctx: RequestContext, cmd: Publication, row: ResourceRow, source: ResourceRow, version: int, now: str
) -> StudioRelease:
    """Retain the source revision even if the author subsequently saves a new draft."""
    return StudioRelease(
        tenant_id=ctx.tenant_id,
        resource_id=row["id"],
        version=version,
        source_resource_id=source["id"],
        source_ref=cmd.source_ref,
        source_revision=cmd.source_revision,
        author_id=ctx.actor_user_id,
        created_at=now,
        note=cmd.note,
    )


def _interface(kind: str, definition: Payload) -> Payload:
    if kind == "logic":
        return logic.public_definition(definition)
    return agent.public_definition(definition)
