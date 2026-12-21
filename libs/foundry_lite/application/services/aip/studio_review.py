"""A person can submit an exact, grounded agent proposal for independent review."""

from __future__ import annotations

from datetime import datetime, timedelta

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.aip_studio_repository import StudioSession
from foundry_lite.application.services.aip.action_proposal import ActionProposalService
from foundry_lite.application.services.aip.action_proposal_contracts import ActionProposalRequest
from foundry_lite.application.services.aip.studio_access import Binding
from foundry_lite.application.services.aip.studio_agent_definition import tools
from foundry_lite.application.services.aip.studio_journal import Step
from foundry_lite.application.services.aip.studio_validation import Payload, Values, json_record, number, records, text
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, PermissionDenied, ValidationFailed


def request_review(
    service: ActionProposalService,
    conn: TransactionContext,
    ctx: RequestContext,
    row: StudioSession,
    pin: Binding,
    history: list[Payload],
    target: int | None,
) -> Step:
    """Submit a proposal from a published answer without applying an object edit."""
    if not pin.release or row["origin"] not in {"manager", "assist", "workshop"}:
        raise PermissionDenied("Only published application sessions can request review")
    if row["status"] not in {"open", "completed"}:
        raise ConflictDetected("Wait for an answer before submitting a proposal")
    event = _candidate(history, number(target, "target"))
    data = json_record(event["data"], "response")
    tool = json_record(data.get("tool"), "action tool")
    plan = json_record(json_record(tool.get("result"), "tool result").get("plan"), "proposed action")
    if tool.get("kind") != "action" or plan.get("applied") is not False or not _configured(pin, tool, plan):
        raise PermissionDenied("Only a configured proposal can be reviewed")
    request = proposal_request(event, plan, json_record(history[0]["data"], "initial state"))
    result = service.propose(ctx, request, review_transaction=conn)
    receipt: Payload = {
        "reviewId": result.review_id,
        "proposalId": result.proposal_id,
        "target": target,
        "actionType": request.action_type,
        "status": "pending_review",
        "applied": False,
    }
    return Step("reviewRequested", row["status"], request.originating_ai_run_id, receipt, {})


def _candidate(history: list[Payload], target: int) -> Payload:
    if any(
        e["type"] == "reviewRequested" and json_record(e["data"], "review").get("target") == target for e in history
    ):
        raise ConflictDetected("This suggestion has already been submitted")
    if target > len(history) or history[target - 1]["type"] != "assistantMessage":
        raise ValidationFailed("Choose an answer with a proposed action")
    return history[target - 1]


def _configured(pin: Binding, tool: Values, plan: Values) -> bool:
    """Require that the selected plan corresponds to a tool on this pinned agent."""
    return any(
        item["kind"] == "action"
        and item["name"] == tool["name"]
        and item["objectType"] == plan["objectType"]
        and item["actionType"] == plan["actionType"]
        for item in tools(pin.snapshot["definition"])
    )


def proposal_request(event: Values, plan: Values, state: Values) -> ActionProposalRequest:
    action = text(plan["actionType"], "action type")
    kind = text(plan["objectType"], "object type")
    rid = text(plan["objectId"], "object ID", maximum=256)
    evidence = tuple(
        str(item["contextId"]) for item in records(state, "sources") if item.get("ref") == f"object://{kind}/{rid}"
    )
    if not evidence:
        raise ValidationFailed("Start a session with the target object as a pre-computed variable")
    expires = datetime.fromisoformat(str(event["createdAt"])) + timedelta(days=1)
    if expires <= datetime.now().astimezone():
        raise ConflictDetected("This proposal expired. Ask for a new suggestion.")
    return ActionProposalRequest(
        originating_ai_run_id=text(event["runId"], "run"),
        action_type=action,
        target_object_type=kind,
        target_object_id=rid,
        expected_object_version=number(plan["expectedObjectVersion"], "object version"),
        parameters=json_record(plan["parameters"], "parameters"),
        evidence_context_ids=evidence,
        agent_allowed_actions=(action,),
        policy_version="policy-v1",
        expires_at=expires.isoformat(),
        claim_text=f"Review suggested {action} on {kind} {rid}",
    )
