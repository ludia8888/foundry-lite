"""Run real authoring, publication and owner-private sessions through authenticated HTTP."""

import json
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path
from threading import Event
from typing import Any

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.application.ports.language_model import ModelRequest, ModelResponse, ModelToolCall
from foundry_lite.application.services.aip.model_gateway import ModelGatewayService
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import PermissionDenied
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.adapters.fake_language_model import FakeLanguageModel
from foundry_lite.infrastructure.repositories.runtime_repository import SqlAlchemyRuntimeRepository
from foundry_lite_api import runtime
from foundry_lite_api.main import app
from sqlalchemy import select

from tests.conftest import prepare_indexed_demo

ROOT = "/api/aip/studio"
FILES = ROOT + "/files"
DRAFT = FILES + "/orders-agent"
SAVE = DRAFT + "/versions"
PUBLIC = FILES + "/published-orders"
PUBLISH = PUBLIC + "/publish"
AUTHOR = {"X-Tenant-ID": "tenant-demo", "X-User-ID": "anna", "X-Roles": "data_engineer"}
OTHER = {"X-User-ID": "bert", "X-Roles": "viewer"}
INSTRUCTION = "private-instruction-marker"
QUESTION = "private-question-marker"


@pytest.fixture
def api(foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> TestClient:
    monkeypatch.setenv("FOUNDRY_LITE_HOME", str(tmp_path / "request-runtime"))
    monkeypatch.setattr(runtime, "foundry", foundry)
    return TestClient(app, headers=AUTHOR)


def write(
    api: TestClient,
    path: str,
    key: str,
    body: dict | None = None,
    *,
    headers: dict | None = None,
    method: str = "POST",
    status: int = 200,
) -> dict:
    response = api.request(method, path, json=body, headers={"Idempotency-Key": key, **(headers or {})})
    assert response.status_code == status, response.text
    assert response.headers["X-Request-ID"]
    return response.json()


def project(api: TestClient) -> tuple[str, str]:
    pid = write(api, "/api/projects", "project", {"displayName": "Operations"})["project"]["id"]
    return pid, f"/api/projects/{pid}/grants/user/bert"


def draft(revision: int = 0, **overrides: Any) -> dict:
    return {
        "kind": "agent",
        "expectedRevision": revision,
        "name": "Orders",
        "description": "Inspect orders",
        "definition": {"systemPrompt": INSTRUCTION, "modelAlias": "default-completion", **overrides},
    }


def publication(revision: int = 1, version: int = 0) -> dict:
    return {
        "sourceRef": "orders-agent",
        "sourceRevision": revision,
        "expectedVersion": version,
        "name": "Published orders",
    }


def test_published_agent_preserves_revision_access_and_audit(api: TestClient, foundry: FoundryLite) -> None:
    pid, grant = project(api)
    command = {**draft(), "projectId": pid}
    initial = write(api, SAVE, "first", command)
    assert initial == write(api, SAVE, "first", command)
    assert initial["path"] == "/workspace/agent-builder/orders-agent"
    assert api.get(DRAFT, headers=OTHER).status_code == 403
    write(api, grant, "share", {"role": "viewer"}, method="PUT")
    assert api.get(DRAFT, headers=OTHER).status_code == 403
    release = {**publication(), "projectId": pid}
    receipt = write(api, PUBLISH, "publish", release)
    assert receipt == write(api, PUBLISH, "publish", release)
    assert receipt["path"] == "/workspace/agent-manager/published-orders"
    assert [item["sourceRef"] for item in api.get(DRAFT).json()["publications"]] == ["published-orders"]
    assert _is_private(api, OTHER)
    assert [row["sourceRef"] for row in api.get(FILES, headers=OTHER).json()["items"]] == ["published-orders"]
    write(api, SAVE, "edit", draft(1, systemPrompt="new"))
    assert api.get(PUBLIC).json()["definition"]["systemPrompt"] == INSTRUCTION
    assert api.get(DRAFT + "?version=1").json()["definition"]["systemPrompt"] == INSTRUCTION
    write(api, PUBLISH, "stale", publication(1, 1), status=409)
    write(api, PUBLISH, "next", {**publication(2, 1), "projectId": pid})
    assert api.get(PUBLIC).json()["version"] == 2
    assert api.get(PUBLIC + "?version=1").json()["definition"]["systemPrompt"] == INSTRUCTION
    assert api.get(PUBLIC + "?version=3").status_code == 404
    assert api.get(PUBLIC, headers={"X-Tenant-ID": "tenant-other"}).status_code == 404
    with pytest.raises(PermissionDenied):
        foundry.studio.get_document("published-orders", ctx=RequestContext(application_id="some-app"))
    _proof(foundry, ["saved", "published", "saved", "published"])


def _is_private(api: TestClient, headers: dict) -> bool:
    response = api.get(PUBLIC, headers=headers)
    assert response.status_code == 200 and INSTRUCTION not in response.text
    assert not response.json()["canReviewSource"] and response.json()["sourceRef"] is None
    return response.json()["revision"] == 1


def _proof(foundry: FoundryLite, events: list[str]) -> None:
    with foundry.engine.begin() as conn:
        for table in (db.audit_events, db.outbox_events):
            rows = conn.execute(select(table).where(table.c.event_type.like("aip.studio.%"))).mappings().all()
            assert sorted(row["event_type"] for row in rows) == sorted("aip.studio." + e for e in events)
            assert INSTRUCTION not in str(rows) and QUESTION not in str(rows)
        commands = conn.execute(select(db.resource_idempotency_records)).mappings().all()
        assert INSTRUCTION not in str(commands) and QUESTION not in str(commands)


def test_replay_cannot_bypass_a_role_change_or_trash(api: TestClient) -> None:
    pid, grant = project(api)
    write(api, SAVE, "first", {**draft(), "projectId": pid})
    write(api, grant, "share", {"role": "editor"}, method="PUT")
    updated = write(api, SAVE, "edit", draft(1), headers=OTHER)
    write(api, SAVE, "edit", draft(1, systemPrompt="changed"), headers=OTHER, status=409)
    write(api, grant, "downgrade", {"role": "viewer"}, method="PUT")
    write(api, SAVE, "edit", draft(1), headers=OTHER, status=403)
    write(api, "/api/resources/" + updated["rid"] + "/trash", "trash")
    assert api.get(DRAFT).status_code == 409
    write(api, PUBLISH, "publish", publication(2), status=409)


def test_duplicate_competing_edits_and_delivery_failure(
    api: TestClient, foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch
) -> None:
    with ThreadPoolExecutor(max_workers=2) as pool:
        both = list(pool.map(lambda _: write(api, SAVE, "only-once", draft()), range(2)))
    assert both[0] == both[1]

    def update(n: int) -> int:
        return api.post(
            SAVE, json=draft(1, systemPrompt=f"edit {n}"), headers={"Idempotency-Key": f"e-{n}"}
        ).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(update, [1, 2])) == [200, 409]
    with monkeypatch.context() as patch:
        patch.setattr(SqlAlchemyRuntimeRepository, "insert_outbox_event", lambda *a, **kw: False)
        write(api, PUBLISH, "release", publication(2), status=409)
    assert api.get(PUBLIC).status_code == 404
    assert write(api, PUBLISH, "release", publication(2))["version"] == 1
    _proof(foundry, ["saved", "saved", "published"])


def test_incomplete_draft_rejected_at_publish_and_malformed_data_never_saved(api: TestClient) -> None:
    request = draft(systemPrompt="{{missing}}", completion="output", outputType="struct")
    assert len(write(api, SAVE, "create", request)["problems"]) == 3
    write(api, PUBLISH, "not-ready", publication(), status=400)
    write(api, SAVE, "unknown", draft(1, modelAlias="disabled"), status=400)
    write(api, SAVE, "negative", draft(1, maxOutputTokens=-1), status=400)
    write(api, SAVE, "duplicate", draft(1, inputs=[{"name": "same", "type": "boolean"}] * 2), status=400)
    write(api, SAVE, "role", draft(1, tools=[{"name": "exec", "kind": "WRITE"}]), status=400)
    write(api, SAVE, "fields", draft(1, approval=True), status=400)
    assert api.get(DRAFT).json()["revision"] == 1
    assert api.get(PUBLIC).status_code == 404
    assert api.get("/api/aip/models").json()["models"][0]["isTest"]
    assert api.post(SAVE, json=draft(1)).status_code in (400, 422)
    write(
        api,
        "/api/resources/register",
        "bypass",
        {
            "resourceType": "aip_draft",
            "sourceSurface": "aip_studio",
            "sourceRef": "forged",
            "displayName": "bad",
            "metadata": {},
        },
        status=400,
    )


START = DRAFT + "/sessions"
PREVIEW = {"version": 1, "origin": "preview"}
CHAT = {"version": 1, "origin": "manager"}


def open_path(result: dict) -> str:
    return ROOT + "/sessions/" + result["session"]["id"]


def send(revision: int, text: str = QUESTION) -> dict:
    return {"operation": "message", "expectedRevision": revision, "message": text}


def test_session_continuation_feedback_and_replay(api: TestClient, foundry: FoundryLite) -> None:
    write(api, SAVE, "save", draft())
    first = write(api, START, "start", PREVIEW)
    assert first == write(api, START, "start", PREVIEW)
    path = open_path(first)
    events = path + "/events"
    turn = write(api, events, "message", send(1))
    assert turn == write(api, events, "message", send(1))
    assert [e["type"] for e in turn["events"]] == ["sessionCreated", "userMessage", "assistantMessage"]
    answer = turn["events"][2]["data"]
    assert answer["message"] == "echo: " + QUESTION
    assert answer["trace"]["models"][0]["outputTokens"] > 0
    assert turn == api.get(path).json()
    assert api.get(START).json()["sessions"] == [turn["session"]]
    assert api.get(path, headers=OTHER).status_code == 404
    assert api.get(path, headers={"X-Roles": "viewer"}).status_code == 403
    before = api.get(path + "?through=2").json()
    assert before["isHistorical"] and before["session"]["status"] == "running"
    assert before["events"] == turn["events"][:2]
    assert api.get(path + "?through=4").status_code == 400
    write(api, events, "message", send(3), status=409)
    write(api, events, "stale", send(2), status=409)
    rate = {"operation": "feedback", "target": 3, "expectedRevision": 3, "message": "Good", "rating": "positive"}
    write(api, events, "wrong", {**rate, "target": 2}, status=400)
    write(api, events, "rate", rate)
    write(api, SAVE, "change", draft(1, systemPrompt="Another prompt"))
    more = write(api, events, "follow", send(4, "What next?"))
    assert more["session"]["sourceRevision"] == 1
    assert more["events"][-1]["data"]["message"] == "echo: " + QUESTION + " What next?"
    _private_receipts(foundry, more["events"])


def _private_receipts(foundry: FoundryLite, events: list[dict]) -> None:
    with foundry.engine.begin() as conn:
        for table in (db.audit_events, db.outbox_events):
            rows = conn.execute(select(table).where(table.c.event_type.like("aip.session.%"))).mappings().all()
            assert sorted(row["event_type"] for row in rows) == sorted("aip.session." + e["type"] for e in events)
        for table in (
            db.audit_events,
            db.outbox_events,
            db.resource_idempotency_records,
            db.aip_studio_events,
            db.aip_studio_sessions,
            db.ai_execution_runs,
            db.ai_messages,
            db.ai_execution_events,
            db.ai_model_calls,
            db.ai_prompt_artifacts,
            db.ai_usage_ledger,
            db.ai_context_items,
            db.ai_tool_calls,
        ):
            values = str(conn.execute(select(table)).mappings().all())
            assert QUESTION not in values and INSTRUCTION not in values


def test_bounded_object_sets_and_links(api: TestClient, foundry: FoundryLite) -> None:
    prepare_indexed_demo(foundry)
    inputs = [{"name": "customer", "type": "string"}]
    steps = [
        {
            "name": "orders",
            "kind": "objectSet",
            "input": "customer",
            "property": "customerId",
            "objectType": "Order",
            "properties": ["amount", "status"],
        },
        {"name": "total", "kind": "sum", "source": "orders", "property": "amount"},
        {"name": "count", "kind": "count", "source": "orders"},
        {"name": "clients", "kind": "links", "source": "orders", "linkType": "OrderCustomer"},
    ]
    write(api, SAVE, "save", draft(inputs=inputs, variables=steps, initialMessage="Review {{customer}} for {{total}}"))
    write(api, START, "missing", PREVIEW, status=400)
    write(api, START, "extra", {**PREVIEW, "inputs": {"customer": "C-100", "admin": True}}, status=400)
    write(api, START, "wrong", {**PREVIEW, "inputs": {"customer": 5}}, status=400)
    result = write(api, START, "start", {**PREVIEW, "inputs": {"customer": "C-100"}})
    state = result["events"][0]["data"]
    assert len(state["sources"]) == 3
    assert state["variables"]["total"] == 1500 and state["variables"]["count"] == 2
    assert len(state["variables"]["clients"]) == 1
    assert "margin" not in str(state)
    assert result["events"][1]["data"]["message"] == "Review C-100 for 1500.0"
    assert result["events"][2]["type"] == "assistantMessage"
    assert result["events"][2]["data"]["sources"] == state["sources"]


def test_structured_output_needs_valid_result_and_supports_retry(
    api: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    write(
        api,
        SAVE,
        "save",
        draft(
            initialMessage="Choose a priority",
            completion="output",
            outputType="struct",
            outputFields=[{"name": "priority", "type": "integer"}],
        ),
    )
    first = write(api, START, "open", PREVIEW)
    path = open_path(first) + "/events"
    assert first["session"]["status"] == "failed"
    assert first["events"][-1]["type"] == "runFailed"
    retry = {"operation": "retry", "expectedRevision": 3}
    monkeypatch.setattr(FakeLanguageModel, "_echo", lambda self, request: '{"priority":"abc"}')
    failed = write(api, path, "retry", retry)
    assert failed["session"]["status"] == "failed"
    monkeypatch.setattr(FakeLanguageModel, "_echo", lambda self, request: '{"priority":3}')
    result = write(api, path, "retry2", {**retry, "expectedRevision": 5})
    assert result["session"]["status"] == "completed"
    assert result["events"][-1]["data"]["output"] == {"priority": 3}
    write(api, path, "closed", send(7), status=409)


def test_publication_owner_scoped_and_revocable(api: TestClient) -> None:
    pid, grant = project(api)
    write(api, SAVE, "save", {**draft(), "projectId": pid})
    write(api, PUBLISH, "publish", {**publication(), "projectId": pid})
    write(api, grant, "share", {"role": "viewer"}, method="PUT")
    entry = PUBLIC + "/sessions"
    write(api, START, "pretend", CHAT, status=403)
    write(api, entry, "pretend-preview", PREVIEW, headers=OTHER, status=403)
    result = write(api, entry, "start", CHAT, headers=OTHER)
    path = open_path(result)
    assert INSTRUCTION not in str(result)
    assert api.get(path).status_code == 404
    assert api.get(entry).json()["sessions"] == []
    assert api.get(path, headers={**OTHER, "X-Tenant-ID": "different"}).status_code == 404
    assert api.get(path, headers=OTHER).json()["session"]["version"] == 1
    write(api, SAVE, "edit", draft(1, systemPrompt="Edited"))
    write(api, PUBLISH, "v2", {**publication(2, 1), "projectId": pid})
    turn = write(api, path + "/events", "send", send(1), headers=OTHER)
    assert turn["session"]["version"] == 1 and INSTRUCTION not in str(turn)
    assert turn["events"][-1]["type"] == "assistantMessage"
    write(api, grant, "restrict", {"role": "discoverer"}, method="PUT")
    write(api, entry, "start", CHAT, headers=OTHER, status=403)
    assert api.get(path, headers=OTHER).status_code == 403
    write(api, path + "/events", "send", send(1), headers=OTHER, status=403)


def test_cancel_in_flight_and_avoid_duplicate_calls(api: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    started, finish = Event(), Event()
    calls = []

    def pause(self: FakeLanguageModel, request: Any) -> str:
        calls.append(1)
        started.set()
        assert finish.wait(20)
        return "Late response"

    write(api, SAVE, "save", draft())
    path = open_path(write(api, START, "start", PREVIEW))
    events = path + "/events"
    monkeypatch.setattr(FakeLanguageModel, "_echo", pause)
    with ThreadPoolExecutor(max_workers=1) as pool:
        pending = pool.submit(write, api, events, "turn", send(1))
        try:
            assert started.wait(15)
            replay = write(api, events, "turn", send(1))
            assert replay["session"]["status"] == "running"
            write(api, events, "second", send(2), status=409)
            cancelled = write(api, events, "cancel", {"operation": "cancel", "expectedRevision": 2})
        finally:
            finish.set()
        assert pending.result(timeout=10) == cancelled
    assert calls == [1] and "Late response" not in str(cancelled)
    assert cancelled["session"]["status"] == "cancelled"
    assert [event["type"] for event in cancelled["events"]] == ["sessionCreated", "userMessage", "sessionCancelled"]
    assert api.get(path).json() == cancelled
    write(api, events, "retry", {"operation": "retry", "expectedRevision": 3}, status=409)


def _configure_review_agent(api: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    original = FakeLanguageModel.complete

    def propose(self: FakeLanguageModel, request: ModelRequest) -> ModelResponse:
        result = original(self, request)
        if request.model_call_attempt == 1:
            args = '{"objectId":"O-1001","parameters":{"reason":"Review the order"}}'
            call = ModelToolCall(tool_name="studio.prepare@1", arguments_json=args)
            return replace(result, finish_reason="tool_calls", content="", normalized_tool_calls=(call,))
        return replace(result, content="Order pending. Please check this proposal.")

    monkeypatch.setattr(FakeLanguageModel, "complete", propose)
    config = draft(
        inputs=[{"name": "id", "type": "string"}],
        initialMessage="Review {{id}}.",
        variables=[{"name": "order", "kind": "object", "objectType": "Order", "input": "id", "properties": ["status"]}],
        tools=[
            {
                "kind": "action",
                "name": "prepare",
                "objectType": "Order",
                "actionType": "ApproveOrder",
                "properties": ["status"],
            }
        ],
    )
    write(api, SAVE, "save", config)
    write(api, PUBLISH, "publish", publication())


def test_published_proposal_goes_to_review_once_without_writing_order(
    api: TestClient,
    foundry: FoundryLite,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ctx = prepare_indexed_demo(foundry)
    _configure_review_agent(api, monkeypatch)
    before = foundry.objects.get("Order", "O-1001", ctx=ctx)
    roles = {"X-Roles": "data_engineer,ops_manager"}
    values = {"inputs": {"id": "O-1001"}}
    cmd = {"operation": "review", "target": 3, "expectedRevision": 3}
    preview = write(api, START, "try", {**PREVIEW, **values}, headers=roles)
    write(api, open_path(preview) + "/events", "unsafe", cmd, headers=roles, status=403)
    run = write(api, PUBLIC + "/sessions", "live", {**CHAT, **values}, headers=roles)
    path = open_path(run) + "/events"
    answer = run["events"][-1]
    assert answer["type"] == "assistantMessage", answer
    assert answer["data"]["tool"]["result"]["plan"]["applied"] is False
    assert len(answer["data"]["trace"]["models"]) == 2
    write(api, path, "wrong", {**cmd, "parameters": {}}, headers=roles, status=422)
    assert _review_ids(foundry) == []
    receipt = write(api, path, "submit", cmd, headers=roles)
    assert receipt == write(api, path, "submit", cmd, headers=roles)
    proof = receipt["events"][-1]
    assert proof["type"] == "reviewRequested" and proof["data"]["applied"] is False
    assert _review_ids(foundry) == [proof["data"]["reviewId"]]
    write(api, path, "again", {**cmd, "expectedRevision": 4}, headers=roles, status=409)
    assert before == foundry.objects.get("Order", "O-1001", ctx=ctx)


def _review_ids(foundry: FoundryLite) -> list:
    with foundry.engine.begin() as conn:
        return list(conn.execute(select(db.insight_reviews.c.id)).scalars())


def test_agent_cannot_use_action_tool_without_authority(
    api: TestClient, foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch
) -> None:
    prepare_indexed_demo(foundry)
    _configure_review_agent(api, monkeypatch)
    run = write(api, PUBLIC + "/sessions", "live", {**CHAT, "inputs": {"id": "O-1001"}})
    assert run["events"][-1]["type"] == "runFailed"
    assert _review_ids(foundry) == []


def test_deferred_first_turn_cannot_be_overridden(api: TestClient) -> None:
    write(api, SAVE, "draft", draft(initialMessage="Configured question"))
    session = write(api, START, "prepare", {**PREVIEW, "deferInitial": True})
    assert len(session["events"]) == 1
    path = open_path(session) + "/events"
    write(api, path, "custom", send(1), status=409)
    command = {"operation": "initial", "expectedRevision": 1}
    write(api, path, "override", {**command, "message": "Untrusted"}, status=400)
    answer = write(api, path, "submit", command)
    assert answer["events"][-1]["data"]["message"] == "echo: Configured question"
    write(api, path, "again", {**command, "expectedRevision": 3}, status=409)


def _order_agent(prop: str) -> dict:
    return draft(
        inputs=[{"name": "id", "type": "string"}],
        variables=[{"name": "order", "kind": "object", "objectType": "Order", "input": "id", "properties": [prop]}],
    )


def test_changed_source_blocks_history_and_request_replay(api: TestClient, foundry: FoundryLite) -> None:
    ctx = prepare_indexed_demo(foundry)
    write(api, SAVE, "save", _order_agent("status"))
    values = {**PREVIEW, "inputs": {"id": "O-1001"}}
    first = write(api, START, "start", values)
    path = open_path(first)
    answer = write(api, path + "/events", "turn", send(1))
    assert answer["events"][-1]["type"] == "assistantMessage"
    order = foundry.objects.get("Order", "O-1001", ctx=ctx)
    foundry.actions.apply(
        "ApproveOrder",
        object_type="Order",
        object_id="O-1001",
        expected_object_version=order["objectVersion"],
        params={"reason": "Checked"},
        idempotency_key="studio-source-change",
        ctx=ctx,
    )
    for url in (path, path + "?through=1"):
        response = api.get(url)
        assert response.status_code == 409
        assert QUESTION not in response.text
    write(api, START, "start", values, status=409)
    write(api, path + "/events", "turn", send(1), status=409)
    write(api, path + "/events", "follow", send(3), status=409)
    new = write(api, START, "fresh", values)
    assert new["events"][0]["data"]["sources"][0]["object"]["properties"]["status"] == "APPROVED"


def test_even_privileged_user_cannot_send_sensitive_property_to_agent(api: TestClient, foundry: FoundryLite) -> None:
    prepare_indexed_demo(foundry)
    write(api, SAVE, "save", _order_agent("margin"))
    values = {**PREVIEW, "inputs": {"id": "O-1001"}}
    write(api, START, "start", values, headers={"X-Roles": "data_engineer,finance"}, status=403)
    assert api.get(START).json()["sessions"] == []


def test_model_references_must_be_from_call_context(
    api: TestClient, foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch
) -> None:
    prepare_indexed_demo(foundry)
    original = ModelGatewayService.list_models

    def choices(service: ModelGatewayService, ctx: RequestContext) -> tuple:
        return tuple(replace(choice, is_test=False) for choice in original(service, ctx))

    monkeypatch.setattr(ModelGatewayService, "list_models", choices)
    payload = _order_agent("status")
    payload["definition"]["citations"] = True
    write(api, SAVE, "save", payload)
    first = write(api, START, "start", {**PREVIEW, "inputs": {"id": "O-1001"}})
    path = open_path(first) + "/events"
    source = first["events"][0]["data"]["sources"][0]["contextId"]
    response = {"response": "Pending", "references": ["not-visible"]}

    def echo(self: FakeLanguageModel, request: ModelRequest) -> str:
        schema = json.loads(request.response_schema or "{}")
        assert schema["properties"]["references"]["items"]["enum"] == [source]
        return json.dumps(response)

    monkeypatch.setattr(FakeLanguageModel, "_echo", echo)
    bad = write(api, path, "turn", send(1))
    assert bad["events"][-1]["type"] == "runFailed"
    assert "not-visible" not in str(bad)
    response["references"] = [source]
    good = write(api, path, "retry", {"operation": "retry", "expectedRevision": 3})
    data = good["events"][-1]["data"]
    assert data["message"] == "Pending" and data["references"] == [source]


def test_session_storage_refuses_replaced_proof(api: TestClient, foundry: FoundryLite) -> None:
    write(api, SAVE, "save", draft())
    path = open_path(write(api, START, "start", PREVIEW))
    write(api, path + "/events", "turn", send(1))
    events = db.aip_studio_events
    with foundry.engine.begin() as conn:
        original = conn.execute(select(events.c.artifact).where(events.c.sequence == 2)).scalar_one()
        conn.execute(events.update().where(events.c.sequence == 3).values(artifact=original))
    rejected = api.get(path)
    assert rejected.status_code == 403
    assert QUESTION not in rejected.text
    with foundry.engine.begin() as conn:
        changed = {**original, "artifact_hash": "sha256:" + "0" * 64}
        conn.execute(events.update().where(events.c.sequence == 2).values(artifact=changed))
    assert api.get(path + "?through=2").status_code == 409


def test_preview_override_is_private_pinned_and_never_writable_into_a_release(
    api: TestClient, foundry: FoundryLite
) -> None:
    write(api, SAVE, "save", {**draft(), "kind": "chatbot"})
    write(api, PUBLISH, "v1", publication())
    definition = draft(initialMessage="Try the selected draft")["definition"]
    definition["systemPrompt"] = "unsaved-private-marker"
    preview = {**PREVIEW, "deferInitial": True, "previewDefinition": definition}
    first = write(api, START, "try", preview)
    assert first["events"][0]["data"]["isPreviewOfChanges"]
    assert "unsaved-private-marker" not in str(first) and INSTRUCTION not in str(first)
    path = open_path(first)
    assert first == api.get(path).json()
    write(api, SAVE, "save2", {**draft(1, initialMessage="Published later"), "kind": "chatbot"})
    cmd = {"operation": "initial", "expectedRevision": 1}
    answer = write(api, path + "/events", "run", cmd)
    assert answer["events"][-1]["data"]["message"] == "echo: Try the selected draft"
    assert api.get(DRAFT).json()["revision"] == 2
    assert api.get(PUBLIC).json()["definition"]["systemPrompt"] == INSTRUCTION
    write(api, PUBLIC + "/sessions", "unsafe", {**preview, "origin": "manager"}, status=403)
    write(api, PUBLIC + "/sessions", "pretend", preview, status=403)
    bad = {**preview, "previewDefinition": {**definition, "modelPin": {"modelId": "pretend"}}}
    write(api, START, "extra", bad, status=400)
    with foundry.engine.begin() as conn:
        for table in (
            db.aip_studio_events,
            db.ai_execution_runs,
            db.audit_events,
            db.outbox_events,
            db.resource_idempotency_records,
        ):
            assert "unsaved-private-marker" not in str(conn.execute(select(table)).mappings().all())


def test_author_usage_counts_people_revisions_and_latest_feedback_without_content(api: TestClient) -> None:
    pid, grant = project(api)
    definition = draft(placeholder="Ask me about an order", suggestions=[str(n) for n in range(10)])
    write(api, SAVE, "save", {**definition, "kind": "chatbot", "projectId": pid})
    write(api, PUBLISH, "v1", {**publication(), "projectId": pid})
    write(api, grant, "share", {"role": "viewer"}, method="PUT")
    url = PUBLIC + "/monitoring?days=7"
    assert api.get(url, headers=OTHER).status_code == 403
    assert api.get(PUBLIC + "/monitoring?days=0").status_code == 422
    assert api.get(PUBLIC, headers=OTHER).json()["definition"]["placeholder"] == "Ask me about an order"
    write(api, START, "preview", PREVIEW)
    seen = []
    for n, actor in enumerate([OTHER, OTHER, AUTHOR]):
        view = write(api, PUBLIC + "/sessions", "open-" + str(n), CHAT, headers=actor)
        seen.append(view["session"]["id"])
    events = ROOT + "/sessions/" + seen[0] + "/events"
    write(api, events, "ask", send(1), headers=OTHER)
    for n, rating in enumerate(("negative", "clear", "positive")):
        rate = {
            "operation": "feedback",
            "target": 3,
            "expectedRevision": 3 + n,
            "rating": rating,
            "message": "private-review",
        }
        write(api, events, "feedback-" + str(n), rate, headers=OTHER)
    response = api.get(url)
    assert response.status_code == 200
    metrics = response.json()
    assert len(metrics["daily"]) == 7 and not metrics["isTruncated"]
    totals = metrics["overall"]
    assert totals["sessions"] == 3 and totals["users"] == 2
    assert totals["responses"] == 1 and totals["inputTokens"] > 0
    assert totals["helpful"] == 1 and totals["unhelpful"] == 0
    assert metrics["byOrigin"] == [{"origin": "manager", **totals}]
    assert metrics["byVersion"] == [{"version": 1, **totals}]
    for value in (QUESTION, "private-review", "bert", "anna", *seen):
        assert value not in response.text
