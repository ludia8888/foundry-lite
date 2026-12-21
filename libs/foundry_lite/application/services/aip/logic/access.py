"""Authorize every pinned dependency when executing a block and when reopening a run."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.aip_studio_repository import StudioSession
from foundry_lite.application.services.aip import studio_access as files
from foundry_lite.application.services.aip.logic import run_plan
from foundry_lite.application.services.aip.logic.ontology import Ontology
from foundry_lite.application.services.aip.studio_journal import Journal
from foundry_lite.application.services.aip.studio_validation import Payload, Values, json_record, number, records
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import NotFound, PermissionDenied, ValidationFailed


def require_current(row: StudioSession) -> None:
    """Private execution history is accessible for one day from the initial run."""
    if datetime.fromisoformat(row["created_at"]) + timedelta(days=1) <= datetime.now().astimezone():
        raise NotFound("Run history unavailable")


@dataclass(frozen=True)
class History:
    """Authorized run, including only the actor's private, verified journal prefix."""

    row: StudioSession
    pin: files.Binding
    events: list[Payload]
    first: Payload
    result: Payload
    can_debug: bool

    def may_request_review(self) -> bool:
        return bool(
            self.pin.release
            and self.row["status"] == "completed"
            and not self.first["isPreview"]
            and self.first["testIndex"] is None
        )


@dataclass(frozen=True)
class Guard:
    """A fresh check of the actor and file permissions for each transaction."""

    ctx: RequestContext
    journal: Journal
    ontology: Ontology

    def publication(self, conn: TransactionContext, ref: str, version: int) -> files.Binding:
        row = files.read_file(self.journal.catalog, conn, self.ctx, ref)
        pin = files.read_binding(self.journal.repository, conn, row, version)
        if not pin.release or pin.kind != "logic":
            raise ValidationFailed("Only a published Logic version can be called")
        return pin

    def check(self, conn: TransactionContext, pin: files.Binding, result: Values) -> bool:
        """Check publication dependencies even if a previous one is already private."""
        can_debug = files.source_visible(self.journal.catalog, conn, self.ctx, pin)
        for dep in records(result, "dependencies", limit=16):
            if "function" in dep:
                self.ontology.check(self.ctx, dep)
            else:
                called = self.publication(conn, str(dep["ref"]), number(dep["version"], "callee version"))
                run_plan.check_receipt(called, dep)
                if not files.source_visible(self.journal.catalog, conn, self.ctx, called):
                    can_debug = False
        return can_debug

    def read_execution(self, conn: TransactionContext, run_id: str) -> History:
        """Owner, permission scope, time, publication identity, data and function versions all matter."""
        row, pin = self.journal.read_session_binding(conn, self.ctx, run_id, is_logic=True)
        require_current(row)
        events = self.journal.playback(conn, self.ctx, row)
        first = json_record(events[0]["data"], "run")
        run_plan.check_receipt(pin, json_record(first["function"], "definition"))
        result = json_record(events[2]["data"], "result") if len(events) > 2 else {}
        can_debug = self.check(conn, pin, result)
        if first["testIndex"] is not None and not files.source_visible(self.journal.catalog, conn, self.ctx, pin):
            raise PermissionDenied("Private tests require source access")
        return History(row, pin, events, first, result, can_debug)
