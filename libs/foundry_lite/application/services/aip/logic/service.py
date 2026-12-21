"""User-scoped Logic functions backed by the versioned Studio catalog and encrypted execution journal."""

from __future__ import annotations

from dataclasses import asdict

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.services.aip import studio_access as files
from foundry_lite.application.services.aip.logic import commands, queries
from foundry_lite.application.services.aip.logic.access import Guard
from foundry_lite.application.services.aip.logic.collaborators import Collaborators, ExecutionServices
from foundry_lite.application.services.aip.logic.completion import Completion
from foundry_lite.application.services.aip.logic.ontology import Ontology
from foundry_lite.application.services.aip.studio_events import pending_writes
from foundry_lite.application.services.aip.studio_validation import Payload, text
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.resource_catalog_commands import execute_once
from foundry_lite.application.services.workspace_identity import require_workspace_user
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, PermissionDenied


class LogicExecutionService(Collaborators, CoreService):
    """Commit an idempotent reservation before invoking any model and verify all evidence on completion."""

    required_dependencies = ("engine", "ai_run_repository")
    required_collaborators = (
        "studio_session_service",
        "resource_catalog_service",
        "runtime_service",
        "model_gateway_service",
        "agent_runtime_service",
        "tool_broker_service",
        "function_execution_service",
        "action_validation_service",
        "action_proposal_service",
    )

    def _logic_guard(self, ctx: RequestContext) -> Guard:
        ontology = Ontology(self.function_execution_service, self.action_validation_service)
        return Guard(ctx, self.studio_session_service.journal(), ontology)

    def get_run(self, ctx: RequestContext, run_id: str) -> Payload:
        """Return input, output and authorized debugger details for one execution."""
        require_workspace_user(ctx)
        text(run_id, "run ID")
        with self.engine.begin() as conn:
            return queries.view(self._logic_guard(ctx).read_execution(conn, run_id))

    def list_runs(self, ctx: RequestContext, ref: str) -> Payload:
        """Show only the current user's still-readable executions."""
        require_workspace_user(ctx)
        with self.engine.begin() as conn:
            return queries.recent(self._logic_guard(ctx), conn, ref)

    def get_unpassed_tests(self, conn: TransactionContext, ctx: RequestContext, pin: files.Binding) -> list[int]:
        """Check the latest still-authorized attempt of each saved test at publication time."""
        require_workspace_user(ctx)
        return queries.unpassed(self._logic_guard(ctx), conn, pin)

    def change_run(self, ctx: RequestContext, cmd: commands.Command, *, idempotency_key: str) -> Payload:
        """Execute a saved revision, make a private preview, stop or submit a proposal."""
        require_workspace_user(ctx)
        cmd.validate()
        resource_id = cmd.run_id if isinstance(cmd, commands.Operation) else cmd.ref
        self.runtime_service._require_write_traffic_open(
            ctx, operation="aip.logic.run", resource_type="aip_logic", resource_id=resource_id
        )
        try:
            run_id = self._reserve(ctx, cmd, idempotency_key)
            return self.get_run(ctx, run_id)
        except PermissionDenied:
            with self.engine.begin() as conn:
                self.runtime_service._audit(
                    conn,
                    ctx,
                    event_type="aip.logic.denied",
                    resource_type="aip_logic",
                    resource_id=resource_id,
                    action="aip.logic.run",
                    decision="deny",
                    correlation_id=ctx.request_id,
                )
            raise

    def _reserve(self, ctx: RequestContext, cmd: commands.Command, key: str) -> str:
        catalog = self.resource_catalog_service
        models = () if isinstance(cmd, commands.Operation) else self.model_gateway_service.list_models(ctx)
        guard = self._logic_guard(ctx)
        with pending_writes(guard.journal.store) as writes, self.engine.begin() as conn:
            intent = commands.Intent(cmd, writes, models, guard)
            files.lock_request(catalog, conn, ctx, key)
            receipt = execute_once(
                catalog,
                conn,
                ctx,
                "aip.logic",
                key,
                asdict(cmd),
                lambda tx, actor, now: self._apply(tx, actor, intent, now),
            )
            run_id = str(receipt["sessionId"])
            row, pin = guard.journal.read_session_binding(conn, ctx, run_id, is_logic=True)
            if row["resource_ref"] != receipt["ref"] or pin.project_id != receipt["projectId"]:
                raise ConflictDetected("The Logic file moved")
        if intent.pending:
            execution = ExecutionServices(
                self.studio_session_service, self.agent_runtime_service, self.tool_broker_service
            )
            Completion(self.engine, execution, self.ai_run_repository).perform(intent, intent.pending)
        return run_id

    def _apply(self, conn: TransactionContext, ctx: RequestContext, intent: commands.Intent, now: str) -> Payload:
        cmd = intent.command
        if not isinstance(cmd, commands.Operation):
            row, created = intent.create(conn, cmd, now)
            self.studio_session_service.record_step(conn, ctx, row, created, intent.writes)
            step = intent.started()
        else:
            row, step = intent.control(conn, cmd, self.action_proposal_service)
        self.studio_session_service.record_step(conn, ctx, row, step, intent.writes)
        resource = files.read_file(self.resource_catalog_service, conn, ctx, row["resource_ref"])
        return {
            "sessionId": row["id"],
            "ref": row["resource_ref"],
            "projectId": resource["project_id"],
            "revision": row["revision"],
        }
