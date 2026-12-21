"""Real user-scoped Logic functions, publication boundaries, deterministic runs and model-backed reviews."""

from concurrent.futures import ThreadPoolExecutor
from threading import Event

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.adapters.fake_language_model import FakeLanguageModel
from foundry_lite.infrastructure.repositories.runtime_repository import SqlAlchemyRuntimeRepository
from sqlalchemy import select

from tests.conftest import prepare_indexed_demo
from tests.integration.studio_http import (
    DRAFT,
    FILES,
    INSTRUCTION,
    OTHER,
    PREVIEW,
    PUBLIC,
    PUBLISH,
    QUESTION,
    ROOT,
    SAVE,
    START,
    project,
    publication,
    write,
)
from tests.integration.studio_http import studio_client as studio_client

LOGIC = "/api/aip/logic"
FUNCTIONS = LOGIC + "/functions/"
RUNS = LOGIC + "/runs/"
TRY = FUNCTIONS + "orders-agent/runs"
LIVE = FUNCTIONS + "published-orders/runs"
MODEL = "default-completion"
ARGS = {"version": 1, "inputs": {"amount": 1200.0}}
MANAGER = {"X-Roles": "data_engineer,ops_manager"}
ORDER = {"version": 1, "inputs": {"order": "O-1001"}}


def program(blocks, inputs=None, tests=None):
    return {
        "modelAlias": MODEL,
        "inputs": inputs or [],
        "blocks": blocks,
        "output": blocks[-1]["name"],
        "tests": tests or [],
    }


def band(high="HIGH"):
    block = {
        "kind": "condition",
        "name": "band",
        "left": {"ref": "amount"},
        "op": "greaterOrEqual",
        "right": {"literal": 1000},
        "yes": {"value": {"literal": high}},
        "no": {"value": {"literal": "STANDARD"}},
    }
    tests = [
        {"name": INSTRUCTION, "inputs": {"amount": 1000}, "expect": {"kind": "equals", "value": "HIGH"}},
        {"name": "Lower bound", "inputs": {"amount": 999}, "expect": {"kind": "equals", "value": "HIGH"}},
    ]
    return program([block], [{"name": "amount", "type": "double"}], tests)


def llm():
    return {"kind": "llm", "name": "answer", "systemPrompt": INSTRUCTION, "prompt": QUESTION, "type": "string"}


def save(api, definition=None, rev=0, **kwargs):
    cmd = {
        "kind": "logic",
        "name": "Order priority",
        "expectedRevision": rev,
        "definition": definition or band(),
        **kwargs,
    }
    return write(api, SAVE, "save-" + str(rev), cmd)


def published(api, definition=None):
    pid, grant = project(api)
    if definition is None:
        definition = band()
        definition["tests"] = definition["tests"][:1]
        save(api, definition, projectId=pid)
        write(api, TRY, "verify", {"version": 1, "testIndex": 0})
    else:
        save(api, definition, projectId=pid)
    write(api, grant, "share", {"role": "viewer"}, method="PUT")
    release = write(api, PUBLISH, "publish", {**publication(), "projectId": pid})
    assert release["path"] == "/workspace/logic/published-orders"
    return grant


def test_draft_history_preview_and_saved_examples(api: TestClient) -> None:
    receipt = save(api)
    assert receipt["problems"] == [] and receipt["path"] == "/workspace/logic/orders-agent"
    run = write(api, TRY, "first", ARGS)
    assert run == write(api, TRY, "first", ARGS)
    assert run["status"] == "completed" and run["output"] == "HIGH"
    assert run["trace"][0]["selected"] == "then" and run["usage"]["modelCalls"] == 0
    assert run["revision"] == 3 and run["canDebug"]
    write(api, TRY, "first", {"version": 1, "inputs": {"amount": 0}}, status=409)
    for n, passed in enumerate([True, False]):
        result = write(api, TRY, f"case-{n}", {"version": 1, "testIndex": n})
        assert result["passed"] is passed and result["testIndex"] == n
    preview = write(api, TRY, "preview", {**ARGS, "preview": band("NEW")})
    assert preview["output"] == "NEW" and preview["isPreview"]
    assert api.get(DRAFT).json()["revision"] == 1
    save(api, band("NEXT"), 1)
    assert write(api, TRY, "pinned", ARGS)["output"] == "HIGH"
    assert write(api, TRY, "latest", {**ARGS, "version": 2})["output"] == "NEXT"
    assert api.get(RUNS + run["id"]).json() == run
    recent = api.get(TRY).json()
    assert recent["scope"] == "user" and recent["historyHours"] == 24
    assert len(recent["runs"]) == 6 and INSTRUCTION not in str(recent)


def test_no_cross_channel_or_user_and_live_permissions_on_replay(api: TestClient) -> None:
    grant = published(api)
    assert api.get(DRAFT, headers=OTHER).status_code == 403
    view = api.get(PUBLIC, headers=OTHER).json()
    assert view["kind"] == "logic" and not view["canReviewSource"]
    assert INSTRUCTION not in str(view) and "blocks" not in view["definition"]
    write(api, LIVE, "viewer-test", {"version": 1, "testIndex": 0}, headers=OTHER, status=403)
    write(api, LIVE, "viewer-override", {**ARGS, "preview": band()}, headers=OTHER, status=403)
    result = write(api, LIVE, "viewer", ARGS, headers=OTHER)
    assert result["output"] == "HIGH" and not result["canDebug"]
    assert "trace" not in result and "sources" not in result
    url = RUNS + result["id"]
    assert api.get(url).status_code == 404
    assert api.get(url, headers={**OTHER, "X-Tenant-ID": "another"}).status_code == 404
    assert api.get(url, headers={**OTHER, "X-Roles": "viewer,finance"}).status_code == 403
    assert api.get(LIVE).json()["runs"] == []
    assert api.get(PUBLIC + "/sessions", headers=OTHER).json() == {"sessions": []}
    assert api.get(ROOT + "/sessions/" + result["id"], headers=OTHER).status_code == 404
    write(api, START, "as-agent", PREVIEW, status=403)
    write(api, grant, "restrict", {"role": "discoverer"}, method="PUT")
    assert api.get(url, headers=OTHER).status_code == 403
    write(api, LIVE, "viewer", ARGS, headers=OTHER, status=403)


def test_disallow_untyped_payloads_and_no_overrides_on_publications(api: TestClient) -> None:
    save(api, {"modelAlias": MODEL, "inputs": [], "blocks": [], "output": ""})
    write(api, PUBLISH, "broken", publication(), status=400)
    write(api, TRY, "incomplete", ARGS, status=400)
    save(api, band(), 1)
    for index, bad in enumerate([{"amount": True}, {"amount": "12"}, {"amount": 2, "unknown": 1}, {}]):
        write(api, TRY, "bad-" + str(index), {"version": 2, "inputs": bad}, status=400)
    write(api, TRY, "trust", {**ARGS, "version": 2, "canDebug": True}, status=422)
    write(api, TRY, "mixed", {**ARGS, "version": 2, "testIndex": 0}, status=400)
    write(api, TRY, "wrong-index", {"version": 2, "testIndex": 2}, status=400)
    write(
        api, TRY, "no-model", {**ARGS, "version": 2, "preview": {**band(), "modelAlias": "not-available"}}, status=400
    )
    assert api.get(TRY).json()["runs"] == []


def test_model_execution_replay_sensitive_storage_and_atomic_journal(
    api: TestClient, foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch
) -> None:
    save(api, program([llm()]))
    cmd = {"version": 1}
    with monkeypatch.context() as patch:
        patch.setattr(SqlAlchemyRuntimeRepository, "insert_outbox_event", lambda *a, **kw: False)
        write(api, TRY, "execute", cmd, status=409)
    assert api.get(TRY).json()["runs"] == []
    run = write(api, TRY, "execute", cmd)
    assert run["status"] == "completed" and run["output"]
    assert run["trace"][0]["systemPrompt"] == INSTRUCTION
    assert run["modelTraces"][0]["models"][0]["inputTokens"] > 0
    assert run["trace"][0]["arguments"] == [QUESTION] and run["usage"]["modelCalls"] == 1
    assert run == write(api, TRY, "execute", cmd)
    with foundry.engine.begin() as conn:
        for table in (db.audit_events, db.outbox_events):
            rows = conn.execute(select(table).where(table.c.event_type.like("aip.session.%"))).mappings().all()
            assert sorted(r["event_type"] for r in rows) == [
                "aip.session.logicReturned",
                "aip.session.logicStarted",
                "aip.session.sessionCreated",
            ]
            assert QUESTION not in str(rows) and INSTRUCTION not in str(rows)
        for table in (db.resource_idempotency_records, db.aip_studio_events, db.aip_studio_sessions):
            records = conn.execute(select(table)).mappings().all()
            assert QUESTION not in str(records) and INSTRUCTION not in str(records)


def test_cancel_during_inference_wins_over_late_output_and_retries(
    api: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    started, finish = Event(), Event()
    count = []

    def pause(self, request):
        count.append(1)
        started.set()
        assert finish.wait(30)
        return "Discarded answer"

    monkeypatch.setattr(FakeLanguageModel, "_echo", pause)
    save(api, program([llm(), {**llm(), "name": "forbidden"}]))
    command = {"version": 1, "attemptId": "cancel-test"}
    with ThreadPoolExecutor(max_workers=1) as pool:
        active = pool.submit(write, api, TRY, "start", command)
        try:
            assert started.wait(15)
            replay = write(api, TRY, "start", command)
            assert api.get(TRY).json()["runs"][0]["attemptId"] == command["attemptId"]
            assert replay["status"] == "running" and replay["revision"] == 2
            path = RUNS + replay["id"] + "/operations"
            write(api, path, "old", {"operation": "cancel", "expectedRevision": 1}, status=409)
            cmd = {"operation": "cancel", "expectedRevision": 2}
            cancelled = write(api, path, "stop", cmd)
            assert cancelled == write(api, path, "stop", cmd)
            assert cancelled["status"] == "cancelled"
        finally:
            finish.set()
        assert active.result(timeout=15) == cancelled
    assert count == [1] and "Discarded answer" not in str(cancelled) and not cancelled["output"]


def test_in_flight_revocation_discards_result(api: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    started, finish = Event(), Event()

    def pause(self, request):
        started.set()
        assert finish.wait(20)
        return "Must be discarded"

    monkeypatch.setattr(FakeLanguageModel, "_echo", pause)
    url = published(api, program([llm()]))
    with ThreadPoolExecutor(max_workers=1) as pool:
        pending = pool.submit(write, api, LIVE, "start", {"version": 1}, headers=OTHER, status=403)
        try:
            assert started.wait(15)
            row = api.get(LIVE, headers=OTHER).json()["runs"][0]
            write(api, url, "restrict", {"role": "discoverer"}, method="PUT")
        finally:
            finish.set()
        assert pending.result(timeout=15)["detail"]
    write(api, url, "again", {"role": "viewer"}, method="PUT")
    run = api.get(RUNS + row["id"], headers=OTHER).json()
    assert run["status"] == "cancelled" and not run["output"]


def order_inputs(prop="status"):
    return [{"name": "order", "type": "object", "objectType": "Order", "properties": [prop]}]


def test_property_projection_version_and_role_change(api: TestClient, foundry: FoundryLite) -> None:
    ctx = prepare_indexed_demo(foundry)
    status = {"name": "state", "kind": "property", "source": "order", "property": "status", "type": "string"}
    save(api, program([status], order_inputs()))
    write(
        api, TRY, "smuggle", {"version": 1, "inputs": {"order": {"objectId": "O-1001", "status": "FORGED"}}}, status=400
    )
    result = write(api, TRY, "inspect", ORDER)
    original = foundry.objects.get("Order", "O-1001", ctx=ctx)
    assert result["output"] == original["properties"]["status"]
    assert result["sources"][0]["object"]["properties"] == {"status": result["output"]}
    save(api, program([{**status, "property": "margin", "type": "double"}], order_inputs("margin")), 1)
    write(api, TRY, "restricted", {**ORDER, "version": 2}, headers={"X-Roles": "data_engineer,finance"}, status=403)
    foundry.actions.apply(
        "ApproveOrder",
        object_type="Order",
        object_id="O-1001",
        ctx=ctx,
        expected_object_version=original["objectVersion"],
        params={"reason": "Reviewed"},
        idempotency_key="change",
    )
    assert api.get(RUNS + result["id"]).status_code == 409
    assert api.get(TRY).json()["runs"] == []
    write(api, TRY, "inspect", ORDER, status=409)


def test_apply_action_proposal_only_after_published_model_result(
    api: TestClient, foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch
) -> None:
    ctx = prepare_indexed_demo(foundry)
    before = foundry.objects.get("Order", "O-1001", ctx=ctx)
    monkeypatch.setattr(FakeLanguageModel, "_echo", lambda self, request: "Checked this order")
    propose = {
        "kind": "action",
        "name": "proposal",
        "actionType": "ApproveOrder",
        "target": "order",
        "parameters": {"reason": {"ref": "answer"}},
    }
    published(api, program([llm(), propose], order_inputs()))
    cmd = {"expectedRevision": 3, "operation": "review", "target": 0}
    preview = write(api, TRY, "trial", ORDER, headers=MANAGER)
    assert preview["status"] == "completed" and not preview["proposals"][0]["canRequestReview"]
    write(api, RUNS + preview["id"] + "/operations", "reject", cmd, headers=MANAGER, status=403)
    run = write(api, LIVE, "acting", ORDER, headers=MANAGER)
    assert run["proposals"][0]["canRequestReview"] and not run["output"][0]["applied"]
    path = RUNS + run["id"] + "/operations"
    write(api, path, "injected", {**cmd, "actionType": "Other"}, headers=MANAGER, status=422)
    receipt = write(api, path, "review", cmd, headers=MANAGER)
    assert write(api, path, "review", cmd, headers=MANAGER) == receipt
    data = receipt["proposals"][0]
    assert not data["canRequestReview"] and not data["review"]["applied"]
    assert data["review"]["reviewId"] and data["review"]["status"] == "pending_review"
    write(api, path, "again", {**cmd, "expectedRevision": 4}, headers=MANAGER, status=409)
    with foundry.engine.begin() as conn:
        assert list(conn.execute(select(db.insight_reviews.c.id)).scalars()) == [data["review"]["reviewId"]]
    assert before == foundry.objects.get("Order", "O-1001", ctx=ctx)


def test_pinned_logic_versions_nested_traces_and_read_checks(api: TestClient) -> None:
    pid, grant = project(api)
    save(api, {**band(), "tests": []})
    write(api, PUBLISH, "publish", {**publication(), "projectId": pid})
    write(api, grant, "share", {"role": "viewer"}, method="PUT")
    call = {
        "name": "child",
        "kind": "logic",
        "ref": "published-orders",
        "version": 1,
        "arguments": {"amount": {"literal": 1050}},
        "type": "string",
    }
    row = {"kind": "logic", "expectedRevision": 0, "name": "Parent", "projectId": pid, "definition": program([call])}
    write(api, FILES + "/parent/versions", "parent", row)
    write(api, FILES + "/invoke/publish", "entry", {**publication(), "sourceRef": "parent", "projectId": pid})
    endpoint = FUNCTIONS + "invoke/runs"
    run = write(api, endpoint, "parent-execution", {"version": 1})
    assert run["output"] == "HIGH" and run["trace"][1]["path"] == "child.band"
    assert run["dependencies"][0]["version"] == 1
    save(api, {**band("NEW"), "tests": []}, 1)
    write(api, PUBLISH, "v2", {**publication(2, 1), "projectId": pid})
    assert write(api, endpoint, "repeat", {"version": 1})["output"] == "HIGH"
    write(api, grant, "editor", {"role": "editor"}, method="PUT")
    private = write(api, endpoint, "nested", {"version": 1}, headers=OTHER)
    assert "trace" not in private and not private["canDebug"] and private["output"] == "HIGH"
    write(api, "/api/resources/" + api.get(PUBLIC).json()["resource"]["rid"] + "/trash", "trash")
    assert api.get(RUNS + run["id"]).status_code == 409
    assert api.get(endpoint).json()["runs"] == []


def test_publish_requires_saved_case_results_on_same_version(api: TestClient) -> None:
    save(api)
    assert write(api, PUBLISH, "blocked", publication(), status=409)["detail"]["details"]["tests"] == [0, 1]
    assert write(api, TRY, "pass", {"version": 1, "testIndex": 0})["passed"]
    assert not write(api, TRY, "fail", {"version": 1, "testIndex": 1})["passed"]
    fixed = band()
    fixed["tests"][1]["expect"]["value"] = "STANDARD"
    assert write(api, TRY, "preview", {"version": 1, "testIndex": 1, "preview": fixed})["passed"]
    assert write(api, PUBLISH, "blocked", publication(), status=409)["detail"]["details"]["tests"] == [1]
    save(api, fixed, 1)
    assert write(api, PUBLISH, "again", publication(2), status=409)["detail"]["details"]["tests"] == [0, 1]
    for index in (0, 1):
        assert write(api, TRY, "case-" + str(index), {"version": 2, "testIndex": index})["passed"]
    assert write(api, PUBLISH, "again", publication(2))["version"] == 1


def test_ontology_function_reads_real_projection_with_role_and_version_receipts(
    api: TestClient, foundry: FoundryLite
) -> None:
    ctx = prepare_indexed_demo(foundry)
    original = foundry.objects.get("Order", "O-1001", ctx=ctx)
    block = {
        "kind": "function",
        "name": "risk",
        "function": "orderRiskSummary",
        "version": "v1",
        "type": "string",
        "arguments": {"objectId": {"ref": "orderId"}},
        "resultKey": "status",
    }
    save(api, program([block], [{"name": "orderId", "type": "string"}]))
    cmd = {"version": 1, "inputs": {"orderId": "O-1001"}}
    denied = write(api, TRY, "denied", cmd)
    assert denied["status"] == "failed" and not denied["sources"]
    row = write(api, TRY, "read", cmd, headers=MANAGER)
    assert row["status"] == "completed", row
    assert row["output"] == original["properties"]["status"] == "PENDING"
    dep = row["dependencies"][0]
    assert dep["function"] == "orderRiskSummary" and dep["version"] == "v1"
    assert row["trace"][0]["function"]["ontologyVersion"] == dep["ontologyVersion"]
    assert len(row["sources"]) == 1 and "margin" not in str(row["sources"])
    assert write(api, TRY, "read", cmd, headers=MANAGER) == row
    assert api.get(RUNS + row["id"]).status_code in (403, 404)
    bad = write(api, TRY, "different", {"version": 1, "inputs": {"orderId": "O-1002"}}, headers=MANAGER)
    assert bad["status"] == "failed" and not bad["output"]
    wrong = {
        "version": 1,
        "preview": program([{**block, "version": "v9", "arguments": {"objectId": {"literal": "O-1001"}}}]),
    }
    stale = write(api, TRY, "wrong-version", wrong, headers=MANAGER)
    assert stale["status"] == "failed" and not stale["output"]

    foundry.actions.apply(
        "ApproveOrder",
        object_type="Order",
        object_id="O-1001",
        ctx=ctx,
        expected_object_version=original["objectVersion"],
        params={"reason": "Reviewed"},
        idempotency_key="update",
    )
    assert api.get(RUNS + row["id"], headers=MANAGER).status_code == 409
    assert row["id"] not in str(api.get(TRY, headers=MANAGER).json())
    write(api, TRY, "read", cmd, headers=MANAGER, status=409)


def test_expired_history_cannot_be_replayed_or_count_toward_publication(api: TestClient, foundry: FoundryLite) -> None:
    tests = band()
    tests["tests"] = tests["tests"][:1]
    save(api, tests)
    cmd = {"version": 1, "testIndex": 0}
    row = write(api, TRY, "saved", cmd)
    assert row["passed"]
    sessions = db.aip_studio_sessions
    with foundry.engine.begin() as conn:
        conn.execute(sessions.update().where(sessions.c.id == row["id"]).values(created_at="2010-01-01T00:00:00+00:00"))
    assert api.get(RUNS + row["id"]).status_code == 404
    assert api.get(TRY).json()["runs"] == []
    write(api, TRY, "saved", cmd, status=404)
    write(api, PUBLISH, "no-expired", publication(), status=409)


def test_plain_logic_action_without_model_evidence_never_enters_ai_review(
    api: TestClient, foundry: FoundryLite
) -> None:
    ctx = prepare_indexed_demo(foundry)
    step = {
        "kind": "action",
        "name": "draft",
        "actionType": "ApproveOrder",
        "target": "order",
        "parameters": {"reason": {"literal": "manual"}},
    }
    published(api, program([step], order_inputs()))
    row = write(api, LIVE, "manual", ORDER, headers=MANAGER)
    assert row["status"] == "completed"
    assert not row["proposals"][0]["canRequestReview"]
    cmd = {"operation": "review", "expectedRevision": row["revision"], "target": 0}
    write(api, RUNS + row["id"] + "/operations", "manual-review", cmd, headers=MANAGER, status=403)
    assert foundry.objects.get("Order", "O-1001", ctx=ctx)["properties"]["status"] == "PENDING"
