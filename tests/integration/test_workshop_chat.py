"""Versioned Workshop chats use independent application, file and Ontology permissions."""

from concurrent.futures import ThreadPoolExecutor
from threading import Event

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.adapters.fake_language_model import FakeLanguageModel
from sqlalchemy import select

from tests.conftest import prepare_indexed_demo
from tests.integration.studio_http import (
    INSTRUCTION,
    OTHER,
    PUBLIC,
    PUBLISH,
    QUESTION,
    SAVE,
    draft,
    open_path,
    publication,
    send,
    write,
)
from tests.integration.studio_http import studio_client as studio_client
from tests.integration.test_workshop_versions import BASE, save
from tests.integration.test_workshop_versions import SAVE as LAYOUT

START = PUBLIC + "/sessions"
APP = {"sourceRef": "orders", "widgetId": "assistant", "version": 1, "isPreview": False}
HISTORY = START + "?workshopRef=orders&appVersion=1&widgetId=assistant&isPreview=false"
LAUNCH = {"origin": "workshop", "version": 1, "workshop": APP}
BOT = {"sourceRef": "published-orders", "showReasoning": True}
TABLE = {"id": "orders-table", "kind": "objectTable", "config": {"objectApiName": "Order", "enableMultiSelect": True}}
TABLE_SET = {"tableId": "orders-table", "output": "selected"}
OBJECT_SLOT = {
    "name": "chosen",
    "kind": "selection",
    "objectType": "Order",
    "properties": ["amount", "status"],
    "limit": 3,
}
INPUT = {"name": "identifier", "type": "string", "required": False}
CHAT = {"kind": "chatbot"}


def module(config: dict, revision: int = 0, project: str | None = None) -> dict:
    layout = save(revision, "Order operations")
    layout.update(projectId=project)
    d = layout["definition"]
    d["variables"] = [
        {"id": key, "name": key, "type": kind, "defaultValue": None}
        for key, kind in [
            ("message", "string"),
            ("reply", "string"),
            ("ask", "string"),
            ("active", "string"),
            ("num", "number"),
            ("ok", "boolean"),
        ]
    ]
    d["page"]["sections"][0]["widgets"] = [
        TABLE,
        {"kind": "aipChatbot", "id": "assistant", "config": {"chatbot": config}},
    ]
    return layout


def bot(api: TestClient, project: str | None = None, revision: int = 1, **values: object) -> None:
    content = {**draft(revision - 1, **values), **CHAT, "projectId": project}
    write(api, SAVE, f"bot-{revision}", content)
    write(api, PUBLISH, f"release-{revision}", {**publication(revision, revision - 1), "projectId": project})


def grant(api: TestClient, name: str) -> tuple[str, str]:
    pid = write(api, "/api/projects", name, {"displayName": name})["project"]["id"]
    return pid, f"/api/projects/{pid}/grants/user/bert"


def publish(api: TestClient, version: int, revision: int) -> None:
    write(api, LAYOUT + f"/{version}/publish", f"publish-{revision}", {"expectedRevision": revision})


def test_workshop_widget_pins_the_published_chatbot_and_both_project_grants(api: TestClient) -> None:
    project, chat_acl = grant(api, "Chat tools")
    app_project, app_acl = grant(api, "Apps")
    bot(api, project)
    original = module({**BOT, "version": 1}, project=app_project)
    write(api, LAYOUT, "save", original)
    write(api, START, "missing", {"version": 1, "origin": "workshop"}, status=403)
    write(api, START, "spoof", {**LAUNCH, "origin": "manager"}, status=403)
    write(api, START, "unknown", LAUNCH, status=409)
    preview = {**LAUNCH, "workshop": {**APP, "isPreview": True}}
    author = write(api, START, "preview", preview)
    assert author["events"][0]["data"]["workshop"] == preview["workshop"]
    assert "workshopIdentity" not in str(author)
    publish(api, 1, 1)
    write(api, app_acl, "give-app", {"role": "viewer"}, method="PUT")
    write(api, START, "no-chat", LAUNCH, headers=OTHER, status=403)
    write(api, chat_acl, "give-chat", {"role": "viewer"}, method="PUT")
    write(api, START, "no-preview", preview, headers=OTHER, status=403)
    write(api, START, "no-widget", {**LAUNCH, "workshop": {**APP, "widgetId": "unknown"}}, headers=OTHER, status=403)
    bot(api, project, 2)
    write(api, START, "ignore-pin", {**LAUNCH, "version": 2}, headers=OTHER, status=409)
    result = write(api, START, "begin", LAUNCH, headers=OTHER)
    assert result == write(api, START, "begin", LAUNCH, headers=OTHER)
    assert result["session"]["version"] == 1 and INSTRUCTION not in str(result)
    path = open_path(result)
    reply = write(api, path + "/events", "ask", send(1), headers=OTHER)
    assert reply["events"][-1]["type"] == "assistantMessage"
    assert not api.get(START, headers=OTHER).json()["sessions"]
    scoped = api.get(HISTORY, headers=OTHER).json()["sessions"]
    assert [entry["id"] for entry in scoped] == [result["session"]["id"]]
    assert QUESTION not in str(scoped) and INSTRUCTION not in str(scoped)
    assert not api.get(HISTORY).json()["sessions"]
    assert not api.get(HISTORY.replace("assistant", "other"), headers=OTHER).json()["sessions"]
    assert not api.get(HISTORY.replace("false", "true"), headers=OTHER).json()["sessions"]
    assert api.get(START + "?widgetId=assistant", headers=OTHER).status_code == 400
    write(api, app_acl, "take-app", method="DELETE")
    assert not api.get(HISTORY, headers=OTHER).json()["sessions"]
    assert api.get(path, headers=OTHER).status_code == 403
    write(api, START, "begin", LAUNCH, headers=OTHER, status=403)
    write(api, START, "fresh", LAUNCH, headers=OTHER, status=403)
    write(api, path + "/events", "deny", send(3), headers=OTHER, status=403)
    assert api.get(path + "?through=1", headers=OTHER).status_code == 403
    write(api, app_acl, "restore-app", {"role": "viewer"}, method="PUT")
    assert api.get(path, headers=OTHER).status_code == 200
    write(api, chat_acl, "take-chat", method="DELETE")
    assert api.get(path, headers=OTHER).status_code == 403


def test_latest_is_resolved_at_start_until_workshop_publication_changes(api: TestClient) -> None:
    bot(api)
    write(api, LAYOUT, "layout", module(BOT))
    publish(api, 1, 1)
    path = open_path(write(api, START, "first", LAUNCH))
    bot(api, None, 2)
    write(api, START, "stale", LAUNCH, status=409)
    write(api, START, "latest", {**LAUNCH, "version": 2})
    assert api.get(path).json()["session"]["version"] == 1
    write(api, LAYOUT, "second", module(BOT, 2))
    assert api.get(path).status_code == 200
    publish(api, 2, 3)
    assert api.get(path + "?through=1").status_code == 409
    assert not api.get(HISTORY).json()["sessions"]
    write(api, START, "first", LAUNCH, status=409)
    write(api, path + "/events", "old", send(1), status=409)


def test_context_is_limited_to_verified_selected_ids_and_recomputes_typed_values(
    api: TestClient, foundry: FoundryLite
) -> None:
    prepare_indexed_demo(foundry)
    variables = [
        OBJECT_SLOT,
        {"kind": "sum", "property": "amount", "source": "chosen", "name": "total"},
        {"kind": "count", "source": "chosen", "name": "count"},
    ]
    bot(api, inputs=[INPUT], variables=variables)
    config = {
        **BOT,
        "selections": {"chosen": TABLE_SET},
        "inputs": {"identifier": {"tableId": "orders-table"}},
        "lastUser": "message",
        "lastAssistant": "reply",
        "textbox": "ask",
    }
    write(api, LAYOUT, "layout", module(config))
    publish(api, 1, 1)
    empty = write(api, START, "empty", LAUNCH)["events"][0]["data"]
    assert empty["variables"]["chosen"] == [] and not empty["sources"]
    payload = {**LAUNCH, "selections": {"chosen": ["O-1001", "O-1003"]}, "inputs": {"identifier": "O-1001"}}
    start = write(api, START, "begin", payload)
    state = start["events"][0]["data"]
    assert state["variables"]["count"] == 2 and state["variables"]["total"] == 1500
    assert {s["object"]["objectId"] for s in state["sources"]} == {"O-1001", "O-1003"}
    assert all(set(s["object"]["properties"]) == {"amount", "status"} for s in state["sources"])
    assert "margin" not in str(start) and "O-1002" not in str(start)
    answer = write(api, open_path(start) + "/events", "turn", send(1))
    assert answer["events"][-1]["data"]["sources"] == state["sources"]
    entries = api.get(HISTORY).json()["sessions"]
    assert len(entries) == 2
    indexed = {entry["id"]: entry["appState"] for entry in entries}
    assert indexed[start["session"]["id"]] == {"inputs": payload["inputs"], "selections": payload["selections"]}
    assert all(set(entry["appState"]) == {"inputs", "selections"} for entry in entries)
    assert QUESTION not in str(entries)
    with foundry.engine.begin() as tx:
        for table in [db.aip_studio_events, db.resource_idempotency_records, db.audit_events, db.outbox_events]:
            stored = str(tx.execute(select(table)).mappings().all())
            assert QUESTION not in stored and INSTRUCTION not in stored
    for n, items in enumerate(
        [
            {"unknown": []},
            {"chosen": ["O-1001", "O-1001"]},
            {"chosen": [{}]},
            {"chosen": [1]},
            {"chosen": ["a", "b", "c", "d"]},
            {"chosen": "*"},
        ]
    ):
        write(api, START, "bad-" + str(n), {**LAUNCH, "selections": items}, status=400)
    write(api, START, "missing", {**LAUNCH, "selections": {"chosen": ["nonexistent"]}}, status=404)


def test_rejects_incompatible_fields_duplicate_writers_and_draft_agents(api: TestClient) -> None:
    bot(
        api,
        inputs=[INPUT],
        variables=[OBJECT_SLOT],
        completion="output",
        outputType="struct",
        initialMessage="Assess the order",
        outputFields=[{"name": "isApproved", "type": "boolean"}],
    )
    valid = {**BOT, "outputs": {"isApproved": "ok"}, "inputs": {"identifier": {"variableId": "active"}}}
    invalid = [
        {"textbox": "num"},
        {"lastAssistant": "missing"},
        {"lastAssistant": "reply", "lastUser": "reply"},
        {"outputs": {"isApproved": "num"}},
        {"outputs": {"invented": "reply"}},
        {"inputs": {"identifier": {"variableId": "num"}}},
        {"inputs": {"identifier": {"tableId": "unrelated"}}},
        {"inputs": {"unknown": {"variableId": "message"}}},
        {"inputs": {"identifier": {"variableId": "reply"}}, "textbox": "reply"},
        {"selections": {"chosen": {"tableId": "orders-table", "output": "all"}}},
        {"version": False},
        {"sourceRef": "orders-agent"},
        {"endpoint": "never-accepted"},
    ]
    for n, item in enumerate(invalid):
        code = 403 if item.get("sourceRef") == "orders-agent" else 400
        write(api, LAYOUT, f"bad-config-{n}", module({**valid, **item}), status=code)
    twice = module(valid)
    twice["definition"]["pages"][0]["sections"][0]["widgets"].append(
        {"kind": "aipChatbot", "id": "duplicate", "config": {"chatbot": valid}}
    )
    write(api, LAYOUT, "duplicate", twice, status=400)
    assert api.get(BASE).json()["revision"] == 0
    assert write(api, LAYOUT, "accepted", module(valid))["revision"] == 1


def test_republication_rechecks_the_selected_chatbot_before_changing_the_module(api: TestClient) -> None:
    bot(api, inputs=[INPUT])
    config = {**BOT, "inputs": {"identifier": {"variableId": "active"}}}
    write(api, LAYOUT, "first", module(config))
    bot(api, None, 2)
    write(api, LAYOUT + "/1/publish", "stale", {"expectedRevision": 1}, status=400)
    view = api.get(BASE).json()
    assert view["revision"] == 1 and view["publishedVersion"] is None
    write(api, LAYOUT, "pin", module({**config, "version": 1}, 1))
    publish(api, 2, 2)
    assert api.get(BASE).json()["publishedVersion"] == 2


def test_replacing_the_application_during_generation_discards_late_completion(
    api: TestClient, foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch
) -> None:
    bot(api)
    write(api, LAYOUT, "layout", module(BOT))
    publish(api, 1, 1)
    path = open_path(write(api, START, "session", LAUNCH))
    write(api, LAYOUT, "replacement", save(2))
    started, finish = Event(), Event()

    def delayed(self: FakeLanguageModel, request: object) -> str:
        started.set()
        assert finish.wait(25)
        return "late reply"

    monkeypatch.setattr(FakeLanguageModel, "_echo", delayed)
    with ThreadPoolExecutor(max_workers=1) as pool:
        pending = pool.submit(write, api, path + "/events", "message", send(1), status=409)
        try:
            assert started.wait(25)
            publish(api, 2, 3)
        finally:
            finish.set()
        pending.result(timeout=25)
    with foundry.engine.begin() as tx:
        rows = tx.execute(select(db.aip_studio_events.c.event_type).order_by(db.aip_studio_events.c.sequence)).scalars()
        assert list(rows) == ["sessionCreated", "userMessage", "sessionCancelled"]
