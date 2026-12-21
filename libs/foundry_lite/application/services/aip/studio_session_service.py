"""Owner-private, replay-safe AIP conversations. The language model runs outside write transactions."""

from __future__ import annotations

from dataclasses import asdict, dataclass

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.aip_studio_repository import StudioSession
from foundry_lite.application.ports.prompt_artifact_store import PromptArtifactStore
from foundry_lite.application.primitives import _now
from foundry_lite.application.services.aip import studio_access as access
from foundry_lite.application.services.aip.action_proposal import ActionProposalService
from foundry_lite.application.services.aip.agent_runtime import AgentRuntimeService
from foundry_lite.application.services.aip.agent_runtime_ledger import new_ai_run_id
from foundry_lite.application.services.aip.model_catalog import ModelChoice, select_model
from foundry_lite.application.services.aip.model_gateway import ModelGatewayService
from foundry_lite.application.services.aip.retrieval_orchestrator import RetrievalContentSearch
from foundry_lite.application.services.aip.studio_agent_definition import check_definition
from foundry_lite.application.services.aip.studio_context import ContextReader
from foundry_lite.application.services.aip.studio_events import (
    MAX_EVENTS,
    EncryptedWrites,
    SessionCommand,
    StartSession,
    pending_writes,
    scope_hash,
    session_row,
    summary,
)
from foundry_lite.application.services.aip.studio_journal import Journal, Step, run_trace, session_view
from foundry_lite.application.services.aip.studio_review import request_review
from foundry_lite.application.services.aip.studio_run import (
    Outcome,
    PendingTurn,
    previous_messages,
    prompt_message,
    run_turn,
)
from foundry_lite.application.services.aip.studio_tools import StudioBroker
from foundry_lite.application.services.aip.studio_validation import Payload, json_record
from foundry_lite.application.services.aip.tool_broker import ToolBrokerService
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.object_store.links import ObjectLinksService
from foundry_lite.application.services.object_store.query import ObjectQueryService
from foundry_lite.application.services.resource_catalog_commands import execute_once
from foundry_lite.application.services.resource_catalog_service import ResourceCatalogService
from foundry_lite.application.services.runtime_service import RuntimeService
from foundry_lite.application.services.workspace_identity import require_workspace_user
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, FoundryLiteError, PermissionDenied, ValidationFailed


@dataclass
class _Intent:
    command: StartSession | SessionCommand
    writes: EncryptedWrites
    models: tuple[ModelChoice, ...]
    pending: PendingTurn | None = None


class StudioSessionService(CoreService):
    required_dependencies = (
        "engine",
        "aip_studio_repository",
        "ai_run_repository",
        "prompt_artifact_store",
        "policy",
        "citation_source_verifier",
    )
    required_collaborators = (
        "resource_catalog_service",
        "runtime_service",
        "model_gateway_service",
        "object_query_service",
        "object_links_service",
        "content_retrieval_service",
        "tool_broker_service",
        "agent_runtime_service",
        "action_proposal_service",
    )
    resource_catalog_service: ResourceCatalogService
    runtime_service: RuntimeService
    model_gateway_service: ModelGatewayService
    object_query_service: ObjectQueryService
    object_links_service: ObjectLinksService
    content_retrieval_service: RetrievalContentSearch
    tool_broker_service: ToolBrokerService
    action_proposal_service: ActionProposalService
    agent_runtime_service: AgentRuntimeService
    prompt_artifact_store: PromptArtifactStore

    def _journal(self) -> Journal:
        reader = ContextReader(
            self.object_query_service,
            self.object_links_service,
            self.policy,
            self.content_retrieval_service,
            self.citation_source_verifier,
        )
        return Journal(self.aip_studio_repository, self.resource_catalog_service, self.prompt_artifact_store, reader)

    def list_sessions(self, ctx: RequestContext, ref: str) -> Payload:
        require_workspace_user(ctx)
        with self.engine.begin() as conn:
            resource = access.read_file(self.resource_catalog_service, conn, ctx, ref)
            rows = self.aip_studio_repository.list_sessions(
                transaction=conn, tenant_id=ctx.tenant_id, actor_user_id=ctx.actor_user_id, resource_id=resource["id"]
            )
            current = scope_hash(ctx)
            return {"sessions": [summary(row) for row in rows if row["access_hash"] == current]}

    def get_session(self, ctx: RequestContext, session_id: str, *, through: int | None = None) -> Payload:
        require_workspace_user(ctx)
        journal = self._journal()
        with self.engine.begin() as conn:
            row, binding = journal.read_session_binding(conn, ctx, session_id)
            history = journal.playback(conn, ctx, row, through)
            return session_view(row, history, binding)

    def change_session(
        self, ctx: RequestContext, cmd: StartSession | SessionCommand, *, idempotency_key: str
    ) -> Payload:
        require_workspace_user(ctx)
        cmd.validate()
        identifier = cmd.ref if isinstance(cmd, StartSession) else cmd.session_id
        self.runtime_service._require_write_traffic_open(
            ctx, operation="aip.session.change", resource_type="aip_session", resource_id=identifier
        )
        try:
            receipt, turn = self._reserve(ctx, cmd, idempotency_key)
            if turn:
                self._perform(ctx, turn)
            return self.get_session(ctx, str(receipt["sessionId"]))
        except PermissionDenied:
            with self.engine.begin() as conn:
                self.runtime_service._audit(
                    conn,
                    ctx,
                    event_type="aip.session.denied",
                    resource_type="aip_session",
                    resource_id=identifier,
                    action="aip.session.change",
                    decision="deny",
                    correlation_id=ctx.request_id,
                )
            raise

    def _reserve(
        self, ctx: RequestContext, cmd: StartSession | SessionCommand, key: str
    ) -> tuple[Payload, PendingTurn | None]:
        catalog = self.resource_catalog_service
        models = self.model_gateway_service.list_models(ctx)
        with pending_writes(self.prompt_artifact_store) as writes, self.engine.begin() as conn:
            intent = _Intent(cmd, writes, models)
            access.lock_request(catalog, conn, ctx, key)
            receipt = execute_once(
                catalog,
                conn,
                ctx,
                "aip.session",
                key,
                asdict(cmd),
                lambda tx, actor, now: self._apply(tx, actor, intent, now),
            )
            row, binding = self._journal().read_session_binding(conn, ctx, str(receipt["sessionId"]))
            if row["resource_ref"] != receipt["ref"] or binding.row["project_id"] != receipt["projectId"]:
                raise ConflictDetected("The session resource moved")
        return receipt, intent.pending

    def _apply(self, conn: TransactionContext, ctx: RequestContext, intent: _Intent, now: str) -> Payload:
        journal = self._journal()
        cmd = intent.command
        if isinstance(cmd, StartSession):
            row, pin = self._create(conn, ctx, intent, cmd, now)
        else:
            row, pin = journal.read_session_binding(conn, ctx, cmd.session_id)
            if cmd.expected_revision != row["revision"]:
                raise ConflictDetected(
                    "Refresh the session before sending", details={"currentRevision": row["revision"]}
                )
            history = journal.playback(conn, ctx, row)
            if cmd.operation == "review":
                step = request_review(self.action_proposal_service, conn, ctx, row, pin, history, cmd.target)
                self._append(conn, ctx, row, step, intent.writes)
            elif cmd.operation in {"feedback", "cancel"}:
                step = _control_step(cmd, row, history)
                self._append(conn, ctx, row, step, intent.writes)
            else:
                message = _new_message(cmd, row, history, pin)
                self._begin_turn(conn, ctx, intent, row, pin, history, message)
        return {
            "sessionId": row["id"],
            "ref": row["resource_ref"],
            "projectId": pin.row["project_id"],
            "revision": row["revision"],
        }

    def _create(
        self, conn: TransactionContext, ctx: RequestContext, intent: _Intent, cmd: StartSession, now: str
    ) -> tuple[StudioSession, access.Binding]:
        resource = access.read_file(self.resource_catalog_service, conn, ctx, cmd.ref)
        pin = access.read_binding(self.aip_studio_repository, conn, resource, cmd.version)
        if pin.kind not in {"agent", "chatbot"}:
            raise ValidationFailed("Choose a conversational agent")
        config = pin.snapshot["definition"]
        check_definition(config, _model(intent, pin), is_publishing=True)
        row = session_row(ctx, pin, cmd, now)
        context = self._journal().reader.build(ctx, config, cmd.inputs)
        state = context.payload()
        self._append(conn, ctx, row, Step("sessionCreated", "open", None, state, {}), intent.writes)
        initial = str(config.get("initialMessage", "")).strip()
        if initial and not cmd.is_initial_deferred:
            self._begin_turn(
                conn, ctx, intent, row, pin, [{"type": "sessionCreated", "data": state}], prompt_message(initial, state)
            )
        return row, pin

    def _begin_turn(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        intent: _Intent,
        row: StudioSession,
        pin: access.Binding,
        history: list[Payload],
        message: str,
    ) -> None:
        if row["revision"] > MAX_EVENTS - 2:
            raise ValidationFailed("Start a new session to continue")
        run = new_ai_run_id()
        state = json_record(history[0]["data"], "initial state")
        intent.pending = PendingTurn(
            row["id"], run, pin, _model(intent, pin), state, message, previous_messages(history)
        )
        self._append(conn, ctx, row, Step("userMessage", "running", run, {"message": message}, {}), intent.writes)

    def _perform(self, ctx: RequestContext, turn: PendingTurn) -> None:
        reader = self._journal().reader
        broker = StudioBroker(self.tool_broker_service, reader, turn.binding.snapshot["definition"])
        try:
            outcome = run_turn(ctx, turn, reader, broker, self.agent_runtime_service)
        except FoundryLiteError as exc:
            outcome = Outcome.failure(exc.code)
        except Exception:
            self._finish(ctx, turn, Outcome.failure("execution_failed"))
            raise
        self._finish(ctx, turn, outcome)

    def _finish(self, ctx: RequestContext, turn: PendingTurn, result: Outcome) -> None:
        with pending_writes(self.prompt_artifact_store) as writes, self.engine.begin() as conn:
            access.lock_request(self.resource_catalog_service, conn, ctx, turn.run_id)
            row, _ = self._journal().read_session_binding(conn, ctx, turn.session_id)
            if row["status"] == "cancelled":
                return
            if row["active_run_id"] != turn.run_id or row["status"] != "running":
                raise ConflictDetected("Session is no longer waiting for this answer")
            trace = run_trace(self.ai_run_repository, conn, ctx, row["id"], turn.run_id)
            step = Step(result.event_type, result.status, turn.run_id, {**result.data, "trace": trace}, result.usage)
            self._append(conn, ctx, row, step, writes)

    def _append(
        self, conn: TransactionContext, ctx: RequestContext, row: StudioSession, step: Step, writes: EncryptedWrites
    ) -> None:
        event = self._journal().record_event(conn, row, step, writes, _now())
        payload = {
            "ref": row["resource_ref"],
            "sessionId": row["id"],
            "sequence": event["sequence"],
            "status": row["status"],
            "runId": event["run_id"],
            "origin": row["origin"],
        }
        kind = "aip.session." + step.name
        self.runtime_service._audit(
            conn,
            ctx,
            event_type=kind,
            resource_type="aip_session",
            resource_id=row["id"],
            action=kind,
            after_ref=payload,
            correlation_id=ctx.request_id,
        )
        delivery = self.runtime_service._outbox(
            conn,
            ctx,
            kind,
            "aip_session",
            row["id"],
            payload,
            idempotency_key=f"session:{row['id']}:{row['revision']}",
            correlation_id=ctx.request_id,
        )
        if delivery is None:
            raise ConflictDetected("Session event could not be recorded")


def _model(intent: _Intent, pin: access.Binding) -> ModelChoice:
    model = pin.snapshot["model_pin"]
    return select_model(intent.models, str(model["alias"]), expected=model)


def _control_step(cmd: SessionCommand, row: StudioSession, history: list[Payload]) -> Step:
    if cmd.operation == "cancel":
        if row["status"] in {"completed", "cancelled"}:
            raise ConflictDetected("Session is already closed")
        return Step("sessionCancelled", "cancelled", row["active_run_id"], {}, {})
    if row["status"] in {"running", "cancelled"}:
        raise ConflictDetected("Cannot leave feedback now")
    if not any(e["sequence"] == cmd.target and e["type"] == "assistantMessage" for e in history):
        raise ValidationFailed("Select an assistant response")
    return Step(
        "feedback", row["status"], None, {"target": cmd.target, "rating": cmd.rating, "message": cmd.message}, {}
    )


def _new_message(cmd: SessionCommand, row: StudioSession, history: list[Payload], pin: access.Binding) -> str:
    if row["status"] not in {"open", "failed"}:
        raise ConflictDetected("The session is closed or already processing a message")
    initial = str(pin.snapshot["definition"].get("initialMessage", "")).strip()
    if cmd.operation == "initial":
        if not initial or row["revision"] != 1:
            raise ConflictDetected("Initial message is not available")
        return prompt_message(initial, json_record(history[0]["data"], "state"))
    if initial and row["revision"] == 1:
        raise ConflictDetected("Run the configured initial message first")
    if cmd.operation == "message":
        return cmd.message
    if row["status"] != "failed":
        raise ConflictDetected("Only failed turns may be retried")
    prior = next(event for event in reversed(history) if event["type"] == "userMessage")
    return str(json_record(prior["data"], "message")["message"])
