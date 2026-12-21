"""Complete a private execution outside the reservation transaction."""

from __future__ import annotations

from dataclasses import dataclass

from foundry_lite.application.ports import AiRunRepository, TransactionContext, TransactionManager
from foundry_lite.application.services.aip import studio_access as files
from foundry_lite.application.services.aip.logic import commands
from foundry_lite.application.services.aip.logic.access import Guard
from foundry_lite.application.services.aip.logic.collaborators import ExecutionServices
from foundry_lite.application.services.aip.logic.invocation import Calls
from foundry_lite.application.services.aip.logic.model_block import Runtime
from foundry_lite.application.services.aip.studio_events import EncryptedWrites, pending_writes
from foundry_lite.application.services.aip.studio_journal import Step
from foundry_lite.application.services.aip.studio_validation import Payload
from foundry_lite.domain.errors import ConflictDetected, FoundryLiteError, NotFound, PermissionDenied, ValidationFailed


@dataclass(frozen=True)
class Completion:
    """The same actor, owner and journal guard are used at reservation and completion."""

    engine: TransactionManager
    services: ExecutionServices
    ai_run_repository: AiRunRepository

    def perform(self, intent: commands.Intent, run: commands.Pending) -> None:
        model = Runtime(
            intent.guard.journal.reader, self.services.tool_broker_service, self.services.agent_runtime_service
        )
        calls = Calls(intent.guard, self.engine, model, intent.models, run.session, run.ticket)
        try:
            result: Payload = calls.evaluate(run.plan)
        except FoundryLiteError as exc:
            result = {"reason": exc.code}
        except Exception:
            self._finish(intent.guard, run, {"reason": "execution_failed"})
            raise
        self._finish(intent.guard, run, result)

    def _finish(self, guard: Guard, run: commands.Pending, result: Payload) -> None:
        """Commit only the still-active ticket. A concurrent cancellation takes precedence."""
        ctx = guard.ctx
        with pending_writes(guard.journal.store) as writes, self.engine.begin() as conn:
            files.lock_request(guard.journal.catalog, conn, ctx, run.session)
            try:
                history = guard.read_execution(conn, run.session)
                row = history.row
                if row["status"] == "cancelled":
                    return
                guard.check(conn, history.pin, result)
                guard.journal.reader.verify_session_sources(ctx, result)
            except (PermissionDenied, NotFound, ConflictDetected, ValidationFailed):
                self._discard(conn, guard, run, writes)
                return
            if row["active_run_id"] != run.ticket or row["status"] != "running":
                raise ConflictDetected("Execution no longer accepts a result")
            step = commands.outcome(guard, conn, self.ai_run_repository, run, result)
            self.services.studio_session_service.record_step(conn, ctx, row, step, writes)

    def _discard(self, conn: TransactionContext, guard: Guard, run: commands.Pending, writes: EncryptedWrites) -> None:
        """End a revoked execution without retaining any output from it."""
        ctx = guard.ctx
        row = guard.journal.repository.get_session(
            transaction=conn, tenant_id=ctx.tenant_id, actor_user_id=ctx.actor_user_id, session_id=run.session
        )
        if row and row["status"] == "running" and row["active_run_id"] == run.ticket:
            step = Step("sessionCancelled", "cancelled", run.ticket, {}, {})
            self.services.studio_session_service.record_step(conn, ctx, row, step, writes)
