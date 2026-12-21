"""Authenticated Logic invocations, execution history and review commands."""

from fastapi import APIRouter, Header, Request
from foundry_lite.application.services.aip.logic.commands import Operation
from foundry_lite.application.services.aip.logic.run_plan import Execute
from foundry_lite.domain.errors import FoundryLiteError

from foundry_lite_api import runtime
from foundry_lite_api.errors import _handle_error
from foundry_lite_api.request_context import _ctx
from foundry_lite_api.schema_types import JsonObject
from foundry_lite_api.schemas_aip_logic import ExecuteLogic, LogicOperation, LogicRunIndex, LogicRunView

router = APIRouter()


@router.get("/api/aip/logic/functions/{ref}/runs", response_model=LogicRunIndex)
def list_logic_runs(request: Request, ref: str) -> JsonObject:
    try:
        return runtime.foundry.logic_functions.list_runs(_ctx(request), ref)
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/aip/logic/functions/{ref}/runs", response_model=LogicRunView, response_model_exclude_unset=True)
def execute_logic_function(
    request: Request,
    ref: str,
    payload: ExecuteLogic,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=160),
) -> JsonObject:
    try:
        cmd = Execute(ref, payload.version, payload.inputs, payload.preview, payload.test_index, payload.attempt_id)
        return runtime.foundry.logic_functions.change_run(_ctx(request), cmd, idempotency_key=idempotency_key)
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/aip/logic/runs/{run_id}", response_model=LogicRunView, response_model_exclude_unset=True)
def get_logic_run(request: Request, run_id: str) -> JsonObject:
    try:
        return runtime.foundry.logic_functions.get_run(_ctx(request), run_id)
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/aip/logic/runs/{run_id}/operations", response_model=LogicRunView, response_model_exclude_unset=True)
def change_logic_run(
    request: Request,
    run_id: str,
    payload: LogicOperation,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=160),
) -> JsonObject:
    try:
        cmd = Operation(run_id, payload.expected_revision, payload.operation, payload.target)
        return runtime.foundry.logic_functions.change_run(_ctx(request), cmd, idempotency_key=idempotency_key)
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc
