"""Session history, append-only event transitions and safe evidence projections."""

from __future__ import annotations

from dataclasses import dataclass

from foundry_lite.application.ports import AiRunRepository, TransactionContext
from foundry_lite.application.ports.ai_run_repository import AiRunLedgerSnapshot
from foundry_lite.application.ports.aip_studio_repository import AipStudioRepository, StudioEvent, StudioSession
from foundry_lite.application.ports.prompt_artifact_store import PromptArtifactStore
from foundry_lite.application.services.aip import studio_access as access
from foundry_lite.application.services.aip import studio_builtin as builtin
from foundry_lite.application.services.aip import thread_history
from foundry_lite.application.services.aip.model_catalog import ModelChoice
from foundry_lite.application.services.aip.studio_context import ContextReader
from foundry_lite.application.services.aip.studio_events import (
    MAX_EVENTS,
    EncryptedWrites,
    StartSession,
    event_view,
    scope_hash,
    summary,
    unseal,
)
from foundry_lite.application.services.aip.studio_validation import Payload, json_record, number, records
from foundry_lite.application.services.resource_catalog_service import ResourceCatalogService
from foundry_lite.application.services.workshop_chat import Launch, WorkshopChatAccess, widget_history_entry
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, NotFound, PermissionDenied, ValidationFailed


@dataclass(frozen=True)
class Journal:
    """Project authorized session state from immutable encrypted events."""

    repository: AipStudioRepository
    catalog: ResourceCatalogService
    store: PromptArtifactStore
    reader: ContextReader
    workshop: WorkshopChatAccess

    def resource(self, conn: TransactionContext, ctx: RequestContext, ref: str) -> access.ResourceRow:
        if ref.startswith("_"):
            return builtin.resource(ctx, ref)
        return access.read_file(self.catalog, conn, ctx, ref)

    def open_binding(
        self, conn: TransactionContext, ctx: RequestContext, cmd: StartSession, models: tuple[ModelChoice, ...]
    ) -> access.Binding:
        """Resolve approved built-ins separately from the user-managed file namespace."""
        if cmd.ref.startswith("_"):
            return builtin.start(self.repository, conn, ctx, cmd, models)
        return access.read_binding(self.repository, conn, self.resource(conn, ctx, cmd.ref), cmd.version)

    def read_session_binding(
        self, conn: TransactionContext, ctx: RequestContext, session_id: str, *, is_logic: bool = False
    ) -> tuple[StudioSession, access.Binding]:
        """Reject an inaccessible owner, changed permission scope or mismatched file pin."""
        row = self.repository.get_session(
            transaction=conn, tenant_id=ctx.tenant_id, actor_user_id=ctx.actor_user_id, session_id=session_id
        )
        if row is None or not _available(row, is_logic=is_logic):
            raise NotFound("Session not found")
        if row["access_hash"] != scope_hash(ctx):
            raise PermissionDenied("Access changed. Start a new session.")
        resource = self.resource(conn, ctx, row["resource_ref"])
        if resource["source_surface"] == "builtin":
            pin = builtin.restore(self.repository, conn, ctx, row)
        else:
            pin = access.read_binding(self.repository, conn, resource, row["release_version"] or row["source_revision"])
        if (
            resource["id"] != row["resource_id"]
            or pin.snapshot["resource_id"] != row["source_resource_id"]
            or pin.snapshot["revision"] != row["source_revision"]
            or pin.version != row["release_version"]
        ):
            raise ConflictDetected("Session file changed")
        access.require_channel(pin, row["origin"])
        thread_history.require_current(self, conn, ctx, row, pin)
        return row, pin

    def playback(
        self, conn: TransactionContext, ctx: RequestContext, row: StudioSession, through: int | None = None
    ) -> list[Payload]:
        """Verify the requested history prefix and recheck each distinct source before returning it."""
        sequence = row["revision"] if through is None else number(through, "through", 1, row["revision"])
        events = self.repository.list_events(
            transaction=conn, tenant_id=ctx.tenant_id, session_id=row["id"], through=sequence
        )
        if len(events) != sequence or not events or events[0]["event_type"] != "sessionCreated":
            raise ConflictDetected("Incomplete session history")
        seen: set[str] = set()
        history = []
        for event in events:
            data = unseal(self.store, ctx, event)
            fresh = []
            for source in records(data, "sources", limit=32):
                key = str(source["contextId"])
                if key not in seen:
                    seen.add(key)
                    fresh.append(source)
            self.reader.verify_session_sources(ctx, {"sources": fresh})
            history.append(event_view(event, data))
        return history

    def workshop_history(
        self, conn: TransactionContext, ctx: RequestContext, rows: list[StudioSession], workshop: Payload
    ) -> list[Payload]:
        """Only replay authorized headers for this actor and saved instance of the widget."""
        launch = Launch.read(workshop)
        result: list[Payload] = []
        current = scope_hash(ctx)
        for item in rows:
            if item["origin"] != "workshop" or item["access_hash"] != current:
                continue
            try:
                row, pin = self.read_session_binding(conn, ctx, item["id"])
                first = json_record(self.playback(conn, ctx, row, through=1)[0]["data"], "session header")
                if Launch.read(first.get("workshop")) == launch:
                    result.append({**summary(row), "appState": widget_history_entry(first, pin)})
            except (ConflictDetected, NotFound, PermissionDenied, ValidationFailed):
                continue
        return result

    def record_event(
        self, conn: TransactionContext, row: StudioSession, step: Step, writes: EncryptedWrites, now: str
    ) -> StudioEvent:
        """Conditionally advance the revision and insert its encrypted event atomically."""
        previous = row["revision"]
        if previous >= MAX_EVENTS and step.status != "deleted":
            raise ValidationFailed("Start a new session to continue")
        row["revision"] = previous + 1
        row["status"] = step.status
        row["updated_at"] = now
        row["active_run_id"] = step.run_id if step.status == "running" else None
        if not self.repository.save_session(transaction=conn, record=row, previous_revision=previous or None):
            raise ConflictDetected("Session was updated by another request")
        event = StudioEvent(
            tenant_id=row["tenant_id"],
            session_id=row["id"],
            sequence=row["revision"],
            event_type=step.name,
            run_id=step.run_id,
            created_at=now,
            summary={"status": step.status, **step.usage},
            artifact=writes.seal(row, step.data),
        )
        self.repository.insert_event(transaction=conn, record=event)
        return event


@dataclass(frozen=True)
class Step:
    """A pending journal transition with separately specified public usage and private contents."""

    name: str
    status: str
    run_id: str | None
    data: Payload
    usage: Payload


def session_view(row: StudioSession, history: list[Payload], binding: access.Binding) -> Payload:
    """Reconstruct the status and active run at the selected point in time."""
    info = summary(row)
    latest = history[-1]
    if len(history) < row["revision"]:
        status = json_record(latest["summary"], "event summary")["status"]
        info.update(
            status=status,
            revision=len(history),
            updatedAt=latest["createdAt"],
            activeRunId=latest["runId"] if status == "running" else None,
        )
    return {
        "session": info,
        "name": binding.row["display_name"],
        "model": binding.snapshot["model_pin"],
        "kind": binding.kind,
        "events": history,
        "isHistorical": len(history) < row["revision"],
    }


def run_trace(
    repo: AiRunRepository, conn: TransactionContext, ctx: RequestContext, session_id: str, run_id: str
) -> Payload:
    """Read telemetry only from the named session and the authenticated actor's ledger."""
    ledger = repo.ledger_for_run(transaction=conn, tenant_id=ctx.tenant_id, ai_run_id=run_id)
    if not ledger:
        return {}
    run = ledger["run"]
    if run["session_id"] != session_id or run["actor_user_id"] != ctx.actor_user_id:
        raise PermissionDenied("Run does not belong to this session")
    return _trace_summary(ledger)


def _trace_summary(ledger: AiRunLedgerSnapshot) -> Payload:
    """Expose timing and counts without raw model requests or hidden deliberations."""
    run = ledger["run"]
    return {
        "traceId": run["trace_id"],
        "requestId": run["request_id"],
        "status": run["status"],
        "startedAt": run["started_at"],
        "completedAt": run["completed_at"],
        "modelRevision": run["resolved_model_revision"],
        "contextHash": run["context_manifest_hash"],
        "events": [
            {"type": e["event_type"], "at": e["created_at"], "sequence": e["sequence"]} for e in ledger["events"]
        ],
        "models": [
            {
                "attempt": m["attempt"],
                "provider": m["provider"],
                "status": m["status"],
                "latencyMs": m["latency_ms"],
                "inputTokens": m["input_tokens"],
                "outputTokens": m["output_tokens"],
            }
            for m in ledger["modelCalls"]
        ],
        "tools": [
            {
                "name": t["tool_id"],
                "status": t["status"],
                "authorization": t["authorization_decision"],
                "startedAt": t["started_at"],
                "completedAt": t["completed_at"],
            }
            for t in ledger["toolCalls"]
        ],
    }


def _available(row: StudioSession, *, is_logic: bool) -> bool:
    """Keep Logic executions out of chat history, commands and exports."""
    return row["status"] != "deleted" and (row["origin"] == "logic") == is_logic
