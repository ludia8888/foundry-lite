"""Ontology function execution use-case service (Functions on Objects).

Executes one registered function from the ACTIVE ontology version: role check
from the persisted ``permissions.allowedRoles`` (admin implicit; missing
declaration fails closed to admin-only), OSDK ``osdk:function:<api>:execute``
scope, declared-input validation, then the persisted Logic DAG runs through
the existing builder runtime (visual-builder validation, AI-run ledger
seeding, ToolBroker-mediated reads, write intent blocked). Functions are
READ/compute-only, so no idempotency key is required.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping
from typing import TypedDict

from foundry_lite.application.ports import FunctionTypeRow, OntologyJsonObject
from foundry_lite.application.ports.tool_executor import ReadTool
from foundry_lite.application.primitives import _new_id
from foundry_lite.application.services.action_helpers import SupportsAudit
from foundry_lite.application.services.action_protocols import ActionOsdkScopeBoundary
from foundry_lite.application.services.aip.builder_runtime import (
    BuilderRuntimeRequest,
    BuilderRuntimeResult,
    BuilderRuntimeService,
)
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.ontology_function_validation import (
    function_allowed_roles,
    function_draft_request,
    function_tool_ids,
    validate_function_inputs,
)
from foundry_lite.application.services.ontology_lookup_service import OntologyLookupService
from foundry_lite.application.services.osdk_service_principal_authorization import (
    ServicePrincipalAccessSessionBoundary,
    require_service_principal_scope,
    service_principal_reader_context,
)
from foundry_lite.application.services.python_function_runtime import PythonFunctionRuntimeService
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import PermissionDenied, ValidationFailed
from foundry_lite.domain.ontology.function_types import CODE_FUNCTION_RUNTIMES
from foundry_lite.domain.ontology.function_versions import is_range, satisfies


class FunctionExecutionResult(TypedDict):
    """Public result returned after executing one ontology function."""

    functionApiName: str
    logicRunId: str
    aiRunId: str | None
    status: str
    output: OntologyJsonObject
    resultHash: str
    runtimeEvidence: Mapping[str, object] | None


class FunctionExecutionService(CoreService):
    """Execute registered ontology functions through the bounded Logic runtime."""

    required_dependencies = ("engine",)
    required_collaborators = (
        "builder_runtime_service",
        "ontology_lookup_service",
        "osdk_access_session_service",
        "osdk_application_service",
        "python_function_runtime_service",
        "runtime_service",
    )
    builder_runtime_service: BuilderRuntimeService
    ontology_lookup_service: OntologyLookupService
    osdk_access_session_service: ServicePrincipalAccessSessionBoundary
    python_function_runtime_service: PythonFunctionRuntimeService
    osdk_application_service: ActionOsdkScopeBoundary
    runtime_service: SupportsAudit

    def execute_function(
        self,
        function_api_name: str,
        *,
        inputs: Mapping[str, object],
        ctx: RequestContext | None = None,
    ) -> FunctionExecutionResult:
        ctx = ctx or RequestContext()
        with self.engine.begin() as conn:
            row = self.ontology_lookup_service._active_function_type(conn, ctx, function_api_name)
        return self._execute_row(ctx, row, inputs)

    def describe_function(self, function_api_name: str, *, ctx: RequestContext | None = None) -> FunctionTypeRow:
        ctx = ctx or RequestContext()
        with self.engine.begin() as conn:
            row = self.ontology_lookup_service._active_function_type(conn, ctx, function_api_name)
        self._require_function_roles(ctx, row)
        self.osdk_application_service.require_resource_scope(
            ctx,
            resource_type="function",
            resource_api_name=row["api_name"],
            operation="execute",
        )
        return row

    def get_function_pin(self, function_api_name: str, *, ctx: RequestContext) -> tuple[str, str]:
        """A passive read of a dependency cannot write an execution or a denial event."""
        with self.engine.begin() as conn:
            row = self.ontology_lookup_service._active_function_type(conn, ctx, function_api_name)
        if not _allowed_roles(row).intersection(ctx.roles):
            raise PermissionDenied("Function not available")
        self.osdk_application_service.require_resource_scope(
            ctx, resource_type="function", resource_api_name=row["api_name"], operation="execute"
        )
        return row["ontology_version_id"], str(row["definition"].get("version") or "v1")

    def describe_external_mcp_function(self, function_api_name: str, *, ctx: RequestContext) -> FunctionTypeRow:
        """Describe one exact app-granted Function without granting a human operator role."""

        self._require_external_mcp_scope(ctx, function_api_name)
        with self.engine.begin() as conn:
            return self.ontology_lookup_service._active_function_type(conn, ctx, function_api_name)

    def execute_external_mcp_function(
        self,
        function_api_name: str,
        *,
        inputs: Mapping[str, object],
        ctx: RequestContext,
    ) -> FunctionExecutionResult:
        """Execute a compute-only Function through the narrow machine boundary."""

        self._require_external_mcp_scope(ctx, function_api_name)
        with self.engine.begin() as conn:
            row = self.ontology_lookup_service._active_function_type(conn, ctx, function_api_name)
        return self._run_row(service_principal_reader_context(ctx), row, inputs)

    def execute_pinned_function(
        self,
        function_api_name: str,
        *,
        function_version: str,
        ontology_version_id: str,
        inputs: Mapping[str, object],
        ctx: RequestContext,
        execution_id: str | None = None,
        read_tool: ReadTool | None = None,
    ) -> FunctionExecutionResult:
        """Execute the function an Action run depends on, pinned exactly or by range.

        `function_version` is a requirement, not always a literal. An exact version is what a
        caller pins when it cannot tolerate any change; a caret or tilde range is what lets a
        patched function be published underneath a running Action without redeploying it, which
        is the whole point of range dependencies. Either way the definition is read from the
        Action's own ontology version, so the code cannot change out from under a run in flight.
        """
        with self.engine.begin() as conn:
            row = self.ontology_lookup_service._function_type_for_version(
                conn, ctx, ontology_version_id, function_api_name
            )
        actual_version = str(row["definition"].get("version") or "v1")
        if not satisfies(actual_version, function_version):
            raise ValidationFailed(
                "deployed function version does not satisfy the dependency",
                details={
                    "requirement": function_version,
                    "actualVersion": actual_version,
                    "isRange": is_range(function_version),
                },
            )
        return self._execute_row(ctx, row, inputs, execution_id=execution_id, read_tool=read_tool)

    def _execute_row(
        self,
        ctx: RequestContext,
        row: FunctionTypeRow,
        inputs: Mapping[str, object],
        execution_id: str | None = None,
        read_tool: ReadTool | None = None,
    ) -> FunctionExecutionResult:
        self._require_function_roles(ctx, row)
        self.osdk_application_service.require_resource_scope(
            ctx,
            resource_type="function",
            resource_api_name=row["api_name"],
            operation="execute",
        )
        return self._run_row(ctx, row, inputs, execution_id, read_tool)

    def _run_row(
        self,
        ctx: RequestContext,
        row: FunctionTypeRow,
        inputs: Mapping[str, object],
        execution_id: str | None = None,
        read_tool: ReadTool | None = None,
    ) -> FunctionExecutionResult:
        validate_function_inputs(row["definition"], inputs)
        if row["definition"].get("runtime") in CODE_FUNCTION_RUNTIMES:
            return self._execute_code(ctx, row, inputs, execution_id)
        request = _builder_request(ctx, row, inputs, logic_run_id=execution_id, read_tool=read_tool)
        return _execution_result(row, request, self.builder_runtime_service.run(ctx, request))

    def _require_external_mcp_scope(self, ctx: RequestContext, function_api_name: str) -> None:
        require_service_principal_scope(
            ctx,
            self.osdk_access_session_service,
            self.osdk_application_service,
            resource_type="function",
            resource_api_name=function_api_name,
            operation="execute",
        )

    def _execute_code(
        self,
        ctx: RequestContext,
        row: FunctionTypeRow,
        inputs: Mapping[str, object],
        execution_id: str | None,
    ) -> FunctionExecutionResult:
        """A code function runs in the sandbox, not the Logic DAG, so it seeds no AI run.

        The Logic DAG path exists to mediate model-driven tool calls through the broker and
        records an AI run for that reason. Python source calls nothing: its reads were resolved
        before the sandbox started, so there is no tool traffic to attribute and ``aiRunId`` is
        absent rather than fabricated.
        """
        run_id = execution_id or _new_id("fnrun")
        execution = self.python_function_runtime_service.run(ctx, definition=row["definition"], inputs=inputs)
        output = execution.output
        return {
            "functionApiName": row["api_name"],
            "logicRunId": run_id,
            "aiRunId": None,
            "status": "SUCCEEDED",
            "output": {"value": output},
            "resultHash": _result_hash(row, run_id, output),
            "runtimeEvidence": (dict(execution.runtime_evidence) if execution.runtime_evidence is not None else None),
        }

    def _require_function_roles(self, ctx: RequestContext, row: FunctionTypeRow) -> None:
        """Enforce persisted allowedRoles; admin implicit, missing roles admin-only."""
        allowed = _allowed_roles(row)
        if any(role in allowed for role in ctx.roles):
            return
        with self.engine.begin() as conn:
            self.runtime_service._audit(
                conn,
                ctx,
                event_type="permission.denied",
                resource_type="function_type",
                resource_id=row["api_name"],
                action="execute",
                decision="deny",
                after_ref={"allowedRoles": sorted(allowed)},
            )
        raise PermissionDenied(
            "permission denied for function execution",
            details={"functionType": row["api_name"], "allowedRoles": sorted(allowed)},
        )


def _allowed_roles(row: FunctionTypeRow) -> set[str]:
    declared = function_allowed_roles(row["definition"])
    return {"admin"} if declared is None else set(declared) | {"admin"}


def _builder_request(
    ctx: RequestContext,
    row: FunctionTypeRow,
    inputs: Mapping[str, object],
    logic_run_id: str | None = None,
    read_tool: ReadTool | None = None,
) -> BuilderRuntimeRequest:
    definition = row["definition"]
    return BuilderRuntimeRequest(
        logic_run_id=logic_run_id or _new_id("fnrun"),
        draft=function_draft_request(ctx, definition),
        read_tool=read_tool,
        input_json=dict(inputs),
        user_message=f"Execute ontology function {row['api_name']}",
        agent_allowed_tools=function_tool_ids(definition),
    )


def _execution_result(
    row: FunctionTypeRow,
    request: BuilderRuntimeRequest,
    result: BuilderRuntimeResult,
) -> FunctionExecutionResult:
    if result.logic_result is None:
        raise ValidationFailed(
            "function execution failed",
            details={
                "functionType": row["api_name"],
                "runStatus": result.run_status,
                "error": dict(result.error) if result.error is not None else {},
                "issues": [issue.to_payload() for issue in result.validation.blocking_issues],
            },
        )
    return {
        "functionApiName": row["api_name"],
        "logicRunId": request.logic_run_id,
        "aiRunId": result.ai_run_id,
        "status": result.logic_result.status,
        "output": dict(result.logic_result.output_json),
        "resultHash": result.logic_result.result_hash,
        "runtimeEvidence": None,
    }


def _result_hash(row: FunctionTypeRow, run_id: str, output: object) -> str:
    """Same shape as the Logic DAG's hash: identity of the code, the run, and what it produced."""
    payload = json.dumps(
        {
            "functionApiName": row["api_name"],
            "functionVersion": row["definition"].get("version"),
            "logicRunId": run_id,
            "output": output,
        },
        sort_keys=True,
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()
