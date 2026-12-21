"""Owner-only access to thread summaries and retention settings."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.aip_studio_repository import AipStudioRepository, StudioSession
from foundry_lite.application.ports.prompt_artifact_store import PromptArtifactStore
from foundry_lite.application.services.aip.studio_access import Binding
from foundry_lite.application.services.aip.studio_context import ContextReader
from foundry_lite.application.services.aip.studio_events import scope_hash, summary, unseal
from foundry_lite.application.services.aip.studio_validation import Payload, json_record
from foundry_lite.application.services.aip.thread_settings import require_active, retention
from foundry_lite.application.services.workshop_chat import WorkshopChatAccess
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, NotFound, PermissionDenied, ValidationFailed


class HistoryReader(Protocol):
    @property
    def repository(self) -> AipStudioRepository: ...
    @property
    def store(self) -> PromptArtifactStore: ...
    @property
    def reader(self) -> ContextReader: ...
    @property
    def workshop(self) -> WorkshopChatAccess: ...
    def read_session_binding(
        self, conn: TransactionContext, ctx: RequestContext, session_id: str
    ) -> tuple[StudioSession, Binding]: ...


def require_current(
    journal: HistoryReader, conn: TransactionContext, ctx: RequestContext, row: StudioSession, pin: Binding
) -> None:
    """Recheck expiry and any document binding even for historical, retry and completion requests."""
    if row["origin"] not in {"threads", "preview", "workshop"} and not pin.snapshot["definition"].get("pdfContext"):
        return
    events = journal.repository.list_events(transaction=conn, tenant_id=ctx.tenant_id, session_id=row["id"], through=1)
    if len(events) != 1 or events[0]["event_type"] != "sessionCreated":
        raise ConflictDetected("Session header unavailable")
    first = unseal(journal.store, ctx, events[0])
    if row["origin"] == "threads":
        require_active(row["updated_at"], json_record(first.get("thread"), "thread"))
    if row["origin"] == "workshop":
        journal.workshop.recheck(conn, ctx, first, pin)
    journal.reader.pdfs.authorize(conn, ctx, first)


def _title(
    reader: HistoryReader, conn: TransactionContext, ctx: RequestContext, row: StudioSession, pin: Binding
) -> Payload:
    """Decrypt only the first question available to the live actor. Do not cache its text as telemetry."""
    pair = reader.repository.list_events(transaction=conn, tenant_id=ctx.tenant_id, session_id=row["id"], through=2)
    first = unseal(reader.store, ctx, pair[0])
    settings = json_record(first.get("thread"), "thread")
    title = ""
    if (
        len(pair) > 1
        and pair[1]["event_type"] == "userMessage"
        and not pin.snapshot["definition"].get("initialMessage")
    ):
        title = str(unseal(reader.store, ctx, pair[1])["message"])
    return {
        **summary(row),
        "title": " ".join(title.split())[:110] or pin.row["display_name"],
        "name": pin.row["display_name"],
        "model": pin.snapshot["model_pin"],
        "retention": retention(settings),
    }


def index(journal: HistoryReader, conn: TransactionContext, ctx: RequestContext) -> Payload:
    """Omit inaccessible files, expired sessions and withdrawn documents."""
    items = []
    for item in journal.repository.list_threads(
        transaction=conn, tenant_id=ctx.tenant_id, actor_user_id=ctx.actor_user_id
    ):
        if item["access_hash"] != scope_hash(ctx):
            continue
        try:
            row, pin = journal.read_session_binding(conn, ctx, item["id"])
            items.append({**_title(journal, conn, ctx, row, pin), "messageCount": item["message_count"]})
        except (PermissionDenied, NotFound, ConflictDetected, ValidationFailed):
            continue
    return {"threads": items}


@dataclass(frozen=True)
class DeleteThread:
    """Delete one observed revision. The encrypted audit trail is retained."""

    session_id: str
    revision: int

    def read(self, journal: HistoryReader, conn: TransactionContext, ctx: RequestContext) -> StudioSession:
        row, _ = journal.read_session_binding(conn, ctx, self.session_id)
        if row["origin"] != "threads":
            raise NotFound("Thread not found")
        if self.revision != row["revision"] or row["status"] == "running":
            raise ConflictDetected("Refresh the conversation and stop pending messages before deleting")
        return row
