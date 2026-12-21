"""AIP Assist discovery and revocation over real project, publish and session boundaries."""

from concurrent.futures import ThreadPoolExecutor
from threading import Event
from typing import Any

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.infrastructure.adapters.fake_language_model import FakeLanguageModel
from foundry_lite.infrastructure.repositories.runtime_repository import SqlAlchemyRuntimeRepository

from tests.integration.studio_http import (
    CHAT,
    DRAFT,
    FILES,
    OTHER,
    PUBLIC,
    PUBLISH,
    SAVE,
    assert_studio_events,
    draft,
    open_path,
    project,
    publication,
    send,
    write,
)
from tests.integration.studio_http import (
    studio_client as studio_client,
)

ASSIST = PUBLIC + "/assist"
CONVERSATIONS = PUBLIC + "/sessions"
SESSION = {**CHAT, "origin": "assist"}
ENABLE = {"isEnabled": True, "expectedVersion": 1, "expectedRevision": 0}
DISABLE = {"isEnabled": False, "expectedVersion": 1, "expectedRevision": 1}


def shared_chatbot(api: TestClient) -> str:
    pid, grant = project(api)
    write(api, SAVE, "save", {**draft(), "kind": "chatbot", "projectId": pid})
    write(api, PUBLISH, "release", {**publication(), "projectId": pid})
    write(api, grant, "share", {"role": "viewer"}, method="PUT")
    return grant


def test_switch_limits_discovery_and_history_with_audit_delivery(api: TestClient, foundry: FoundryLite) -> None:
    shared_chatbot(api)
    write(api, ASSIST, "viewer", ENABLE, headers=OTHER, status=403)
    write(api, DRAFT + "/assist", "draft", ENABLE, status=400)
    write(api, CONVERSATIONS, "off", SESSION, headers=OTHER, status=403)
    first = write(api, ASSIST, "on", ENABLE)
    assert first["assistRevision"] == 1 and first["assistEnabled"]
    assert first == write(api, ASSIST, "on", ENABLE)
    metadata = api.get(FILES, headers=OTHER).json()["items"][0]["metadata"]
    assert metadata["assistEnabled"] and "creator" not in metadata
    write(api, ASSIST, "on", DISABLE, status=409)
    write(api, ASSIST, "stale", ENABLE, status=409)
    write(api, ASSIST, "stale-version", {**DISABLE, "expectedVersion": 2}, status=409)
    view = write(api, CONVERSATIONS, "begin", SESSION, headers=OTHER)
    path = open_path(view)
    write(api, path + "/events", "ask", send(1), headers=OTHER)
    assert api.get(path, headers=OTHER).status_code == 200
    off = write(api, ASSIST, "disable", DISABLE)
    assert not off["assistEnabled"] and off["assistRevision"] == 2
    assert not api.get(CONVERSATIONS, headers=OTHER).json()["sessions"]
    assert api.get(path, headers=OTHER).status_code == 403
    write(api, CONVERSATIONS, "begin", SESSION, headers=OTHER, status=403)
    write(api, path + "/events", "ask", send(1), headers=OTHER, status=403)
    write(api, CONVERSATIONS, "manager", CHAT, headers=OTHER)
    assert_studio_events(foundry, ["saved", "published", "assist.updated", "assist.updated"])


def test_exposure_is_latest_for_new_conversations_and_pinned_for_open_ones(api: TestClient) -> None:
    grant = shared_chatbot(api)
    write(api, grant, "edit", {"role": "editor"}, method="PUT")
    write(api, ASSIST, "on", ENABLE, headers=OTHER)
    first = write(api, CONVERSATIONS, "open", SESSION, headers=OTHER)
    write(api, SAVE, "edit-bot", {**draft(1, systemPrompt="new"), "kind": "chatbot"})
    write(api, PUBLISH, "publish-bot", publication(2, 1))
    write(api, CONVERSATIONS, "old", SESSION, headers=OTHER, status=409)
    second = write(api, CONVERSATIONS, "latest", {**SESSION, "version": 2}, headers=OTHER)
    assert second["session"]["version"] == 2
    result = write(api, open_path(first) + "/events", "ask", send(1), headers=OTHER)
    assert result["session"]["version"] == 1
    write(api, grant, "downgrade", {"role": "viewer"}, method="PUT")
    write(api, ASSIST, "on", ENABLE, headers=OTHER, status=403)
    write(api, grant, "lost", {"role": "discoverer"}, method="PUT")
    assert api.get(open_path(first), headers=OTHER).status_code == 403
    assert not api.get(FILES, headers=OTHER).json()["items"]


def test_only_published_chatbots_are_supported(api: TestClient) -> None:
    write(api, SAVE, "save", draft())
    write(api, PUBLISH, "release", publication())
    write(api, ASSIST, "wrong", ENABLE, status=400)
    write(api, CONVERSATIONS, "wrong-entry", SESSION, status=403)
    assert api.post(ASSIST, json=ENABLE).status_code in {400, 422}
    write(api, ASSIST, "forged", {**ENABLE, "tenant_id": "tenant2"}, status=422)


def test_concurrent_switches_serialize_and_a_failed_delivery_rolls_back(
    api: TestClient, foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch
) -> None:
    shared_chatbot(api)
    with monkeypatch.context() as patch:
        patch.setattr(SqlAlchemyRuntimeRepository, "insert_outbox_event", lambda *a, **kw: False)
        write(api, ASSIST, "on", ENABLE, status=409)
    assert not api.get(PUBLIC).json()["resource"]["metadata"].get("assistEnabled")

    def enable(key: str) -> int:
        return api.post(ASSIST, json=ENABLE, headers={"Idempotency-Key": key}).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(enable, ["on", "second"])) == [200, 409]
    assert_studio_events(foundry, ["saved", "published", "assist.updated"])


def test_switch_off_during_inference_discards_late_answer(api: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    shared_chatbot(api)
    write(api, ASSIST, "on", ENABLE)
    created = write(api, CONVERSATIONS, "open", SESSION, headers=OTHER)
    path = open_path(created)
    started, finish = Event(), Event()

    def pause(self: FakeLanguageModel, request: Any) -> str:
        started.set()
        assert finish.wait(25)
        return "discard this answer"

    monkeypatch.setattr(FakeLanguageModel, "_echo", pause)
    with ThreadPoolExecutor(max_workers=1) as pool:
        pending = pool.submit(write, api, path + "/events", "send", send(1), headers=OTHER, status=403)
        try:
            assert started.wait(15)
            write(api, ASSIST, "disable", DISABLE)
        finally:
            finish.set()
        pending.result(timeout=10)
    write(api, ASSIST, "reopen", {**ENABLE, "expectedRevision": 2})
    view = api.get(path, headers=OTHER).json()
    assert view["session"]["status"] == "cancelled"
    assert view["events"][-1]["type"] == "sessionCancelled"
    assert "discard this answer" not in str(view)


@pytest.mark.parametrize(
    ("mode", "topic", "expected"),
    [
        ("_assist", "챗봇 공개와 노출 방법", "assist/agents-in-aip-assist"),
        ("_platform", "데이터 계보 흐름", "data-lineage/overview"),
        ("_developer", "브랜치 SQL 변경 영향 분석", "code-repositories/analyze-impact"),
    ],
)
def test_help_is_grounded_in_workspace_guides_without_browsing_user_data(
    api: TestClient, mode: str, topic: str, expected: str
) -> None:
    entry = FILES + "/" + mode
    file = api.get(entry).json()
    assert file["isPublished"] and not file["canReviewSource"]
    assert not api.get(FILES).json()["items"]
    start = {**SESSION, "modelAlias": "default-completion", "screenId": "projects"}
    view = write(api, entry + "/sessions", "start", start)
    assert view == write(api, entry + "/sessions", "start", start)
    path = open_path(view)
    response = write(api, path + "/events", "ask", send(1, topic))
    assert response["events"][-1]["type"] == "assistantMessage"
    sources = response["events"][-1]["data"]["sources"]
    assert 1 <= len(sources) <= 2
    assert not any(s["guide"]["screenId"] == "projects" for s in sources)
    assert all(s["method"] == "workspace_guide" for s in sources)
    assert sources[0]["guide"]["officialUrl"] == "https://www.palantir.com/docs/foundry/" + expected + "/"
    assert sources[0]["guide"]["title"] in sources[0]["excerpt"]
    assert api.get(path).json() == response
    assert not api.get(entry + "/sessions", headers=OTHER).json()["sessions"]
    assert api.get(path, headers=OTHER).status_code == 404
    assert not api.get(FILES).json()["items"]
    assert api.get(entry + "/monitoring").status_code in (400, 404)


def test_help_cannot_substitute_files_model_or_untrusted_page_content(api: TestClient) -> None:
    path = FILES + "/_assist"
    write(api, path + "/versions", "forged", draft(), status=400)
    write(api, path + "/sessions", "wrong", CHAT, status=403)
    write(api, path + "/sessions", "forged", {**SESSION, "inputs": {"code": "not authorized"}}, status=403)
    write(api, path + "/sessions", "injection", {**SESSION, "screenId": "projects?secret"}, status=400)
    write(api, path + "/sessions", "model", {**SESSION, "modelAlias": "unknown"}, status=400)
    assert api.get(FILES + "/_intruder").status_code == 404
    shared_chatbot(api)
    write(api, ASSIST, "on", ENABLE)
    write(api, CONVERSATIONS, "wrong-alias", {**SESSION, "modelAlias": "default-completion"}, status=403)
