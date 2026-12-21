"""Owner-private, replay-safe AIP conversations. The language model runs outside write transactions."""

from __future__ import annotations

from dataclasses import asdict

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.primitives import _now
from foundry_lite.application.services.aip import studio_access as access
from foundry_lite.application.services.aip import studio_plan as plan
from foundry_lite.application.services.aip import studio_preview as preview
from foundry_lite.application.services.aip import thread_documents, thread_history
from foundry_lite.application.services.aip.studio_context import ContextReader
from foundry_lite.application.services.aip.studio_events import (
    EncryptedWrites,
    PromptArtifactStore,
    SessionCommand,
    StartSession,
    StudioSession,
    pending_writes,
    scope_hash,
    summary,
)
from foundry_lite.application.services.aip.studio_journal import Journal, Step, run_trace, session_view
from foundry_lite.application.services.aip.studio_review import request_review
from foundry_lite.application.services.aip.studio_run import (
    Outcome,
    PendingTurn,
    run_turn,
)
from foundry_lite.application.services.aip.studio_session_support import SessionCollaborators, WorkshopChatAccess
from foundry_lite.application.services.aip.studio_validation import Payload
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.resource_catalog_commands import execute_once
from foundry_lite.application.services.workspace_identity import require_workspace_user
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, FoundryLiteError, NotFound, PermissionDenied


class StudioSessionService(SessionCollaborators, CoreService):
    """Run owner-private sessions with a durable reservation before each model call."""

    prompt_artifact_store: PromptArtifactStore
    required_dependencies = (
        "engine",
        "aip_studio_repository",
        "ai_run_repository",
        "prompt_artifact_store",
        "policy",
        "citation_source_verifier",
        "embedding_model_adapter",
        "workshop_repository",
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

    def journal(self) -> Journal:
        """Bind journal projections to the installation's real authority and private artifact store."""
        reader = ContextReader(
            self.object_query_service,
            self.object_links_service,
            self.policy,
            self.content_retrieval_service,
            self.citation_source_verifier,
            thread_documents.ThreadDocuments(
                self.engine, self.aip_studio_repository, self.policy, self.embedding_model_adapter
            ),
        )
        workshop = WorkshopChatAccess(self.resource_catalog_service, self.workshop_repository)
        return Journal(
            self.aip_studio_repository, self.resource_catalog_service, self.prompt_artifact_store, reader, workshop
        )

    def list_sessions(self, ctx: RequestContext, ref: str, *, workshop: Payload | None = None) -> Payload:
        """Return the current user's sessions whose authorization scope still matches."""
        require_workspace_user(ctx)
        with self.engine.begin() as conn:
            resource = self.journal().resource(conn, ctx, ref)
            rows = self.aip_studio_repository.list_sessions(
                transaction=conn, tenant_id=ctx.tenant_id, actor_user_id=ctx.actor_user_id, resource_id=resource["id"]
            )
            if workshop is not None:
                return {"sessions": self.journal().workshop_history(conn, ctx, rows, workshop)}
            current = scope_hash(ctx)
            return {
                "sessions": [
                    summary(row)
                    for row in rows
                    if row["origin"] not in {"threads", "workshop", "logic"}
                    and row["access_hash"] == current
                    and access.channel_available(resource, row["origin"])
                ]
            }

    def get_session(self, ctx: RequestContext, session_id: str, *, through: int | None = None) -> Payload:
        """Authorize the file and replay the selected history prefix with live evidence checks."""
        require_workspace_user(ctx)
        journal = self.journal()
        with self.engine.begin() as conn:
            row, binding = journal.read_session_binding(conn, ctx, session_id)
            history = journal.playback(conn, ctx, row, through)
            return session_view(row, history, preview.restore_preview(binding, history, is_client_view=True))

    def change_session(
        self, ctx: RequestContext, cmd: StartSession | SessionCommand, *, idempotency_key: str
    ) -> Payload:
        """Start or extend a session, running the model only for the winning reservation."""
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
        """Commit the command receipt and pending turn before yielding control to inference."""
        catalog = self.resource_catalog_service
        models = self.model_gateway_service.list_models(ctx)
        with pending_writes(self.prompt_artifact_store) as writes, self.engine.begin() as conn:
            intent = plan.Intent(cmd, writes, models)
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
            row, binding = self.journal().read_session_binding(conn, ctx, str(receipt["sessionId"]))
            if row["resource_ref"] != receipt["ref"] or binding.project_id != receipt["projectId"]:
                raise ConflictDetected("The session resource moved")
        return receipt, intent.pending

    def _apply(self, conn: TransactionContext, ctx: RequestContext, intent: plan.Intent, now: str) -> Payload:
        journal = self.journal()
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
                self.record_step(conn, ctx, row, step, intent.writes)
            elif cmd.operation in {"feedback", "cancel"}:
                step = plan.control_step(cmd, row, history)
                self.record_step(conn, ctx, row, step, intent.writes)
            else:
                pin = preview.restore_preview(pin, history)
                message = plan.new_message(cmd, row, history, pin)
                self._begin_turn(conn, ctx, intent, row, pin, history, message)
        return {
            "sessionId": row["id"],
            "ref": row["resource_ref"],
            "projectId": pin.project_id,
            "revision": row["revision"],
        }

    def _create(
        self, conn: TransactionContext, ctx: RequestContext, intent: plan.Intent, cmd: StartSession, now: str
    ) -> tuple[StudioSession, access.Binding]:
        """Read the selected revision and persist the initial authorized context."""
        journal = self.journal()
        pin = journal.open_binding(conn, ctx, cmd, intent.models)
        access.require_channel(pin, cmd.origin, is_starting=True)
        if cmd.workshop is not None:
            identity = journal.workshop.authorize(conn, ctx, cmd.workshop, pin, is_starting=True)
        row, state, initial, pin = plan.start(ctx, journal.reader, intent, pin, cmd, now)
        if cmd.workshop is not None:
            state.update(workshop=cmd.workshop, workshopIdentity=identity)
        self.record_step(conn, ctx, row, Step("sessionCreated", "open", None, state, {}), intent.writes)
        if initial:
            self._begin_turn(conn, ctx, intent, row, pin, [{"type": "sessionCreated", "data": state}], initial)
        return row, pin

    def _begin_turn(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        intent: plan.Intent,
        row: StudioSession,
        pin: access.Binding,
        history: list[Payload],
        message: str,
    ) -> None:
        """Allocate a run and mark the conversation busy within the command transaction."""
        intent.pending = plan.reserve_turn(row, intent, pin, history, message)
        run = intent.pending.run_id
        self.record_step(conn, ctx, row, Step("userMessage", "running", run, {"message": message}, {}), intent.writes)

    def _perform(self, ctx: RequestContext, turn: PendingTurn) -> None:
        """Keep potentially slow model calls outside database transactions."""
        reader = self.journal().reader
        try:
            outcome = run_turn(ctx, turn, reader, self.tool_broker_service, self.agent_runtime_service)
        except FoundryLiteError as exc:
            outcome = Outcome.failure(exc.code)
        except Exception:
            self._finish(ctx, turn, Outcome.failure("execution_failed"))
            raise
        self._finish(ctx, turn, outcome)

    def _finish(self, ctx: RequestContext, turn: PendingTurn, result: Outcome) -> None:
        """Discard a cancelled result and accept only the currently reserved run."""
        with pending_writes(self.prompt_artifact_store) as writes, self.engine.begin() as conn:
            access.lock_request(self.resource_catalog_service, conn, ctx, turn.run_id)
            try:
                row, _ = self.journal().read_session_binding(conn, ctx, turn.session_id)
            except (PermissionDenied, NotFound, ConflictDetected):
                self._drop_revoked(conn, ctx, turn, writes)
                return
            if row["status"] == "cancelled":
                return
            if row["active_run_id"] != turn.run_id or row["status"] != "running":
                raise ConflictDetected("Session is no longer waiting for this answer")
            trace = run_trace(self.ai_run_repository, conn, ctx, row["id"], turn.run_id)
            step = Step(result.event_type, result.status, turn.run_id, {**result.data, "trace": trace}, result.usage)
            self.record_step(conn, ctx, row, step, writes)

    def _drop_revoked(
        self, conn: TransactionContext, ctx: RequestContext, turn: PendingTurn, writes: EncryptedWrites
    ) -> None:
        """Close only the actor's reserved run after revocation, without storing its response or reopening the file."""
        row = self.aip_studio_repository.get_session(
            transaction=conn, tenant_id=ctx.tenant_id, actor_user_id=ctx.actor_user_id, session_id=turn.session_id
        )
        if row and row["status"] == "running" and row["active_run_id"] == turn.run_id:
            self.record_step(conn, ctx, row, Step("sessionCancelled", "cancelled", turn.run_id, {}, {}), writes)

    def record_step(
        self, conn: TransactionContext, ctx: RequestContext, row: StudioSession, step: Step, writes: EncryptedWrites
    ) -> None:
        """Commit the event, audit metadata and outbox delivery reference together."""
        event = self.journal().record_event(conn, row, step, writes, _now())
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

    def list_threads(self, ctx: RequestContext) -> Payload:
        """List the current user's active and accessible document or published chatbot conversations."""
        require_workspace_user(ctx)
        with self.engine.begin() as conn:
            return thread_history.index(self.journal(), conn, ctx)

    def list_thread_documents(self, ctx: RequestContext) -> Payload:
        """Offer committed native PDFs and eligible media sets within the caller's clearance."""
        require_workspace_user(ctx)
        return self.journal().reader.pdfs.catalog(ctx)

    def delete_thread(self, ctx: RequestContext, session_id: str, revision: int, *, idempotency_key: str) -> Payload:
        """Close one private conversation to playback and further messages. Keep append-only evidence."""
        require_workspace_user(ctx)
        self.runtime_service._require_write_traffic_open(
            ctx, operation="aip.threads.delete", resource_type="aip_session", resource_id=session_id
        )
        command = thread_history.DeleteThread(session_id, revision)
        with pending_writes(self.prompt_artifact_store) as writes, self.engine.begin() as conn:
            access.lock_request(self.resource_catalog_service, conn, ctx, idempotency_key)

            def remove(tx: TransactionContext, actor: RequestContext, now: str) -> Payload:
                row = command.read(self.journal(), tx, actor)
                self.record_step(tx, actor, row, Step("threadDeleted", "deleted", None, {}, {}), writes)
                return {"id": row["id"], "isDeleted": True, "deletedAt": now}

            return execute_once(
                self.resource_catalog_service,
                conn,
                ctx,
                "aip.threads.delete",
                idempotency_key,
                {**asdict(command), "scope": scope_hash(ctx)},
                remove,
            )
