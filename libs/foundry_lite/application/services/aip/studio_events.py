"""Immutable private session events. Persist encrypted content separately from receipts and telemetry."""

from __future__ import annotations

import hashlib
import json
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import asdict, dataclass, field
from uuid import uuid4

from foundry_lite.application.ports.aip_studio_repository import StudioEvent
from foundry_lite.application.ports.aip_studio_repository import StudioSession as StudioSession
from foundry_lite.application.ports.prompt_artifact_store import (
    PromptArtifactDelete,
    PromptArtifactRead,
    PromptArtifactStoreError,
    PromptArtifactWrite,
)
from foundry_lite.application.ports.prompt_artifact_store import (
    PromptArtifactStore as PromptArtifactStore,
)
from foundry_lite.application.services.aip.studio_access import Binding
from foundry_lite.application.services.aip.studio_validation import (
    Payload,
    Values,
    bounded,
    choice,
    json_record,
    number,
    text,
)
from foundry_lite.application.services.aip.thread_settings import validate_options
from foundry_lite.application.services.resource_catalog_payloads import stable_request_hash
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, ExternalSystemError, PermissionDenied, ValidationFailed

MAX_EVENTS = 128


@dataclass(frozen=True)
class StartSession:
    """Start a private conversation against a specific draft or release."""

    ref: str
    version: int
    inputs: Payload
    origin: str
    is_initial_deferred: bool = False
    preview_definition: Payload | None = None
    screen_id: str = ""
    model_alias: str = ""
    thread: Payload | None = None
    workshop: Payload | None = None
    selections: Payload | None = None

    def validate(self) -> None:
        number(self.version, "version")
        bounded(self.inputs, 32768)
        if (self.screen_id or self.model_alias) and not self.ref.startswith("_"):
            raise PermissionDenied("Only built-in modes accept application or model choices")
        text(self.screen_id, "screenId", maximum=60, is_optional=True)
        text(self.model_alias, "modelAlias", maximum=200, is_optional=True)
        if self.preview_definition is not None:
            if self.origin != "preview":
                raise PermissionDenied("You cannot override published settings")
            bounded(self.preview_definition)
        choice(self.origin, {"preview", "manager", "workshop", "assist", "evals", "threads"}, "origin")
        bounded(self.thread, 54000)
        validate_options(self.origin, self.ref, self.thread)
        bounded(self.selections, 32768)
        bounded(self.workshop, 4096)
        if (self.origin == "workshop") != (self.workshop is not None):
            raise PermissionDenied("Workshop conversations require the saved app version and widget")


@dataclass(frozen=True)
class SessionCommand:
    """Append a message, control event, evaluation or review request to one known revision."""

    session_id: str
    expected_revision: int
    operation: str
    message: str = ""
    target: int | None = None
    rating: str = ""

    def validate(self) -> None:
        number(self.expected_revision, "expectedRevision")
        text(self.session_id, "sessionId")
        choice(self.operation, {"initial", "message", "retry", "cancel", "feedback", "review"}, "operation")
        text(self.message, "message", maximum=8000, is_optional=self.operation != "message")
        if self.operation in {"initial", "retry", "cancel", "review"} and self.message:
            raise ValidationFailed("Unexpected message")
        if self.operation == "feedback":
            number(self.target, "target")
            choice(self.rating, {"positive", "negative", "clear"}, "rating")
        elif self.operation == "review" and not self.rating:
            number(self.target, "target")
        elif self.target is not None or self.rating:
            raise ValidationFailed("Only feedback accepts a target and rating")


def scope_hash(ctx: RequestContext) -> str:
    """Bind playback to the principal, roles and attributes present when the session began."""
    return stable_request_hash(
        {
            "user": ctx.actor_user_id,
            "tenant": ctx.tenant_id,
            "roles": sorted(set(ctx.roles)),
            "attributes": dict(ctx.user_attributes),
        }
    )


def session_row(ctx: RequestContext, binding: Binding, start: StartSession, now: str) -> StudioSession:
    """Enforce the draft boundary before allocating a private conversation ID."""
    if (start.origin == "logic") != (binding.kind == "logic"):
        raise PermissionDenied("Use the dedicated Logic runner")
    if start.origin != "logic" and (start.origin == "preview") != (binding.release is None):
        raise PermissionDenied("Use Preview for drafts and published versions for application sessions")
    return StudioSession(
        tenant_id=ctx.tenant_id,
        id="studio-" + uuid4().hex,
        actor_user_id=ctx.actor_user_id,
        resource_id=binding.row["id"],
        resource_ref=start.ref,
        source_resource_id=binding.snapshot["resource_id"],
        source_revision=binding.snapshot["revision"],
        release_version=binding.version,
        origin=start.origin,
        status="open",
        revision=0,
        active_run_id=None,
        access_hash=scope_hash(ctx),
        created_at=now,
        updated_at=now,
    )


def summary(row: StudioSession) -> Payload:
    """Return only session metadata for navigation and history lists."""
    return {
        "id": row["id"],
        "ref": row["resource_ref"],
        "origin": row["origin"],
        "status": row["status"],
        "revision": row["revision"],
        "sourceRevision": row["source_revision"],
        "version": row["release_version"],
        "creator": row["actor_user_id"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
        "activeRunId": row["active_run_id"],
    }


@dataclass
class EncryptedWrites:
    """Track newly encrypted artifacts until the surrounding database transaction commits."""

    store: PromptArtifactStore
    pending: list[PromptArtifactDelete] = field(default_factory=list)

    def seal(self, row: StudioSession, payload: Values) -> Payload:
        """Bind each payload to its tenant, owner, session and sequence within the ciphertext."""
        bounded(payload, 256000)
        raw = json.dumps(
            {
                "sessionId": row["id"],
                "sequence": row["revision"],
                "owner": row["actor_user_id"],
                "tenant": row["tenant_id"],
                "payload": payload,
            },
            sort_keys=True,
            ensure_ascii=False,
        )
        try:
            blob = self.store.write_prompt_artifact(
                PromptArtifactWrite(row["tenant_id"], row["id"], "event-" + uuid4().hex, raw)
            )
        except PromptArtifactStoreError as exc:
            raise ExternalSystemError("Encrypted session storage is unavailable") from exc
        self.pending.append(PromptArtifactDelete(row["tenant_id"], blob.artifact_ref))
        return {**asdict(blob), "content_hash": "sha256:" + hashlib.sha256(raw.encode()).hexdigest()}


@contextmanager
def pending_writes(store: PromptArtifactStore) -> Iterator[EncryptedWrites]:
    """Remove uncommitted artifacts on rollback without masking the original failure."""
    writes = EncryptedWrites(store)
    try:
        yield writes
    except BaseException as exc:
        for item in writes.pending:
            try:
                store.delete_prompt_artifact(item)
            except Exception as cleanup:
                exc.add_note(f"Uncommitted session cleanup failed ({type(cleanup).__name__})")
        raise


def unseal(store: PromptArtifactStore, ctx: RequestContext, event: StudioEvent) -> Payload:
    """Verify storage integrity and the event's owner and sequence before disclosing any text."""
    blob = event["artifact"]
    try:
        raw = store.read_prompt_artifact(
            PromptArtifactRead(
                ctx.tenant_id,
                str(blob["artifact_ref"]),
                str(blob["encryption_key_ref"]),
                str(blob["artifact_hash"]),
                str(blob["content_hash"]),
            )
        )
        obj = json_record(json.loads(raw), "session")
    except (PromptArtifactStoreError, KeyError, ValueError) as exc:
        raise ConflictDetected("The session payload cannot be verified") from exc
    if (
        obj.get("sessionId") != event["session_id"]
        or obj.get("sequence") != event["sequence"]
        or obj.get("owner") != ctx.actor_user_id
        or obj.get("tenant") != ctx.tenant_id
    ):
        raise PermissionDenied("The session payload does not match its owner")
    return json_record(obj.get("payload"), "session payload")


def event_view(event: StudioEvent, data: Payload) -> Payload:
    return {
        "sequence": event["sequence"],
        "type": event["event_type"],
        "runId": event["run_id"],
        "createdAt": event["created_at"],
        "summary": event["summary"],
        "data": {key: value for key, value in data.items() if key != "workshopIdentity"},
    }
