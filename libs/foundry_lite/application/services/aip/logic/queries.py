"""Public results, private debugger data and current-user execution metrics."""

from __future__ import annotations

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.services.aip import studio_access as files
from foundry_lite.application.services.aip.logic.access import Guard, History
from foundry_lite.application.services.aip.studio_events import scope_hash, summary
from foundry_lite.application.services.aip.studio_validation import Payload, json_record, number, records
from foundry_lite.domain.errors import ConflictDetected, NotFound, PermissionDenied, ValidationFailed


def header(history: History) -> Payload:
    """The caller can see their own inputs and result, independently of permission to debug."""
    first = history.first
    result = history.result
    return {
        **summary(history.row),
        "canDebug": history.can_debug,
        "isPreview": first["isPreview"],
        "attemptId": first.get("attemptId"),
        "testIndex": first["testIndex"],
        "passed": result.get("passed"),
        "elapsedMs": result.get("elapsedMs"),
        "blockCount": result.get("blockCount") if history.can_debug else None,
        "usage": history.events[2]["summary"] if len(history.events) > 2 else {},
    }


def _stage(history: History) -> list[Payload]:
    submitted = {
        json_record(event["data"], "review")["target"]: event["data"]
        for event in history.events
        if event["type"] == "reviewRequested"
    }
    return [
        {
            **item,
            "canRequestReview": history.may_request_review() and bool(item.get("sourceRun")) and index not in submitted,
            "review": submitted.get(index),
        }
        for index, item in enumerate(records(history.result, "edits", limit=20))
    ]


def view(history: History) -> Payload:
    """Keep template text, hidden intermediate values and nested function details private."""
    result = history.result
    response: Payload = {
        **header(history),
        "inputs": history.first.get("inputs", {}),
        "output": result.get("output"),
        "proposals": _stage(history),
        "reason": result.get("reason") if history.can_debug or "reason" not in result else "execution_failed",
    }
    if history.can_debug:
        seen = {s["contextId"]: s for event in (history.first, result) for s in records(event, "sources", limit=32)}
        response.update(
            trace=result.get("trace", []),
            truncated=result.get("truncated", False),
            modelTraces=result.get("modelTraces", []),
            model=history.first["model"],
            sources=list(seen.values()),
            dependencies=result.get("dependencies", []),
            preview=history.first.get("preview"),
        )
    return response


def recent(guard: Guard, conn: TransactionContext, ref: str) -> Payload:
    """Skip entries that have expired, changed scope, lost a dependency or become stale."""
    ctx = guard.ctx
    journal = guard.journal
    resource = files.read_file(journal.catalog, conn, ctx, ref)
    if resource["metadata"].get("studioKind") != "logic":
        raise ValidationFailed("Choose a Logic function")
    rows = journal.repository.list_sessions(
        transaction=conn, tenant_id=ctx.tenant_id, actor_user_id=ctx.actor_user_id, resource_id=resource["id"]
    )
    results = []
    for row in rows:
        if row["origin"] != "logic" or row["access_hash"] != scope_hash(ctx):
            continue
        try:
            results.append(header(guard.read_execution(conn, row["id"])))
        except (ConflictDetected, NotFound, PermissionDenied, ValidationFailed):
            continue
    return {"runs": results, "scope": "user", "historyHours": 24}


def _eligible(guard: Guard, conn: TransactionContext, run_id: str) -> History | None:
    try:
        return guard.read_execution(conn, run_id)
    except (ConflictDetected, NotFound, PermissionDenied, ValidationFailed):
        return None


def _saved_test(case: object, entry: History) -> bool:
    return isinstance(case, int) and not entry.first["isPreview"]


def _success(entry: History) -> bool:
    return entry.row["status"] == "completed" and entry.result.get("passed") is True


def unpassed(guard: Guard, conn: TransactionContext, pin: files.Binding) -> list[int]:
    """Do not reuse stale successes, preview inputs, another user's history or an earlier revision."""
    tests = records(pin.snapshot["definition"], "tests", limit=30)
    if not tests:
        return []
    ctx = guard.ctx
    rows = guard.journal.repository.list_sessions(
        transaction=conn, tenant_id=ctx.tenant_id, actor_user_id=ctx.actor_user_id, resource_id=pin.row["id"]
    )
    latest: dict[int, bool] = {}
    for row in sorted(rows, key=lambda r: r["created_at"], reverse=True):
        if row["origin"] != "logic" or row["source_revision"] != pin.snapshot["revision"]:
            continue
        entry = _eligible(guard, conn, row["id"])
        if entry is None:
            continue
        case = entry.first["testIndex"]
        if _saved_test(case, entry):
            latest.setdefault(number(case, "test", 0, 29), _success(entry))
        if len(latest) == len(tests):
            break
    return [index for index in range(len(tests)) if not latest.get(index)]
