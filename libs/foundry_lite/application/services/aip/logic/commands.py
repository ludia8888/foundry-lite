"""Reserve one immutable run, finalize it or submit a returned proposal for human review."""

from __future__ import annotations

from dataclasses import dataclass
from uuid import uuid4

from foundry_lite.application.ports import AiRunRepository, TransactionContext
from foundry_lite.application.ports.aip_studio_repository import StudioSession
from foundry_lite.application.services.aip.action_proposal import ActionProposalService
from foundry_lite.application.services.aip.logic import run_plan
from foundry_lite.application.services.aip.logic.access import Guard, History
from foundry_lite.application.services.aip.model_catalog import ModelChoice
from foundry_lite.application.services.aip.studio_events import EncryptedWrites, StartSession, session_row
from foundry_lite.application.services.aip.studio_journal import Step, run_trace
from foundry_lite.application.services.aip.studio_review import proposal_request
from foundry_lite.application.services.aip.studio_validation import (
    Payload,
    bounded,
    choice,
    json_record,
    number,
    records,
    text,
)
from foundry_lite.domain.errors import ConflictDetected, PermissionDenied, ValidationFailed


@dataclass(frozen=True)
class Operation:
    """A control on one observed revision. No caller-supplied target IDs or proposal parameters."""

    run_id: str
    expected_revision: int
    operation: str
    target: int | None = None

    def validate(self) -> None:
        text(self.run_id, "execution ID")
        number(self.expected_revision, "revision")
        choice(self.operation, {"cancel", "review"}, "operation")
        if self.operation == "review":
            number(self.target, "proposal index", 0, 19)
        elif self.target is not None:
            raise ValidationFailed("Cancel does not take a proposal index")


type Command = run_plan.Execute | Operation


@dataclass(frozen=True)
class Pending:
    """Only returned in memory to the winner of an idempotent reservation."""

    session: str
    ticket: str
    plan: run_plan.Prepared


@dataclass
class Intent:
    """A single transaction's non-serializable resources."""

    command: Command
    writes: EncryptedWrites
    models: tuple[ModelChoice, ...]
    guard: Guard
    pending: Pending | None = None

    def create(self, conn: TransactionContext, cmd: run_plan.Execute, now: str) -> tuple[StudioSession, Step]:
        ctx = self.guard.ctx
        prepared = run_plan.prepare(self.guard.journal, conn, ctx, cmd, self.models)
        start = StartSession(cmd.ref, cmd.version, {}, "logic")
        row = session_row(ctx, prepared.selected.pin, start, now)
        run = "logic-" + uuid4().hex
        self.pending = Pending(row["id"], run, prepared)
        return row, Step("sessionCreated", "open", None, prepared.first, {})

    def started(self) -> Step:
        """The original journal admits only an open session before moving to running."""
        if not self.pending:
            raise ConflictDetected("Run was not reserved")
        return Step("logicStarted", "running", self.pending.ticket, {}, {})

    def control(
        self, conn: TransactionContext, cmd: Operation, proposals: ActionProposalService
    ) -> tuple[StudioSession, Step]:
        history = self.guard.read_execution(conn, cmd.run_id)
        row = history.row
        if cmd.expected_revision != row["revision"]:
            raise ConflictDetected("Refresh the run before continuing", details={"currentRevision": row["revision"]})
        if cmd.operation == "cancel":
            if row["status"] != "running":
                raise ConflictDetected("Run is no longer active")
            return row, Step("sessionCancelled", "cancelled", row["active_run_id"], {}, {})
        index = number(cmd.target, "proposal", 0, 19)
        return row, self._request(conn, history, index, proposals)

    def _request(self, conn: TransactionContext, history: History, target: int, service: ActionProposalService) -> Step:
        if not history.may_request_review():
            raise PermissionDenied("Review requires a successful published execution")
        plan = _proposal(history, target)
        self.guard.ontology.validate(self.guard.ctx, plan)
        event = {**history.events[2], "runId": plan["sourceRun"]}
        request = proposal_request(event, plan, history.first)
        result = service.propose(self.guard.ctx, request, review_transaction=conn)
        receipt: Payload = {
            "reviewId": result.review_id,
            "proposalId": result.proposal_id,
            "target": target,
            "actionType": request.action_type,
            "status": "pending_review",
            "applied": False,
        }
        return Step("reviewRequested", "completed", request.originating_ai_run_id, receipt, {})


def _proposal(history: History, index: int) -> Payload:
    for event in history.events:
        if event["type"] == "reviewRequested" and json_record(event["data"], "review").get("target") == index:
            raise ConflictDetected("This proposal has already been submitted")
    edits = records(history.result, "edits", limit=20)
    if index >= len(edits):
        raise ValidationFailed("Select a returned edit")
    plan = edits[index]
    if plan["applied"] is not False or not plan.get("sourceRun"):
        raise PermissionDenied("Only a model-backed proposal can enter review")
    return plan


def outcome(guard: Guard, conn: TransactionContext, repo: AiRunRepository, run: Pending, result: Payload) -> Step:
    """Attach redacted operational telemetry from the authenticated ledger, never internal reasoning."""
    models = result.get("modelRuns")
    traces: list[Payload] = (
        [{"runId": mid, **run_trace(repo, conn, guard.ctx, run.session, str(mid))} for mid in models]
        if isinstance(models, list)
        else []
    )
    usage = _usage(traces)
    data = {**result, "modelTraces": traces}
    try:
        bounded(data, 256000)
    except ValidationFailed:
        data = {**result, "truncated": True}
    if "reason" in data:
        return Step("runFailed", "failed", run.ticket, data, usage)
    return Step("logicReturned", "completed", run.ticket, data, usage)


def _usage(traces: list[Payload]) -> Payload:
    calls = [call for entry in traces for call in records(entry, "models")]
    usage: Payload = {
        "modelCalls": len(calls),
        "inputTokens": sum(int(str(c["inputTokens"] or 0)) for c in calls),
        "outputTokens": sum(int(str(c["outputTokens"] or 0)) for c in calls),
    }
    return usage
