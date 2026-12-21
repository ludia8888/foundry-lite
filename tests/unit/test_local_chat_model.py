"""Real loopback protocol at the gateway boundary without a vendor key or any outbound network."""

from __future__ import annotations

import json
from dataclasses import replace
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from threading import Thread
from typing import Any

import pytest
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.application.ports.adapter_failure import AdapterError
from foundry_lite.application.ports.language_model import (
    ModelInvocationRoute,
    ModelMessage,
    ModelRequest,
    ModelToolSchema,
)
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import PermissionDenied
from foundry_lite.infrastructure.adapters.anthropic_message_codec import (
    build_anthropic_payload,
    parse_anthropic_response,
)
from foundry_lite.infrastructure.adapters.chat_completion_codec import chat_request, chat_response
from foundry_lite.infrastructure.adapters.fake_language_model import FakeLanguageModel
from foundry_lite.infrastructure.adapters.local_chat_config import local_endpoints
from foundry_lite.infrastructure.adapters.local_chat_model import LocalChatModels
from foundry_lite.infrastructure.local_runtime import create_local_core_dependencies

_VAR = "FOUNDRY_LITE_LOCAL_CHAT_MODELS"
_CONFIG = {"alias": "local-text", "model": "Test-Chat", "revision": "rev-1", "port": 18911}


def _payload(**overrides: object) -> bytes:
    return json.dumps(
        {
            "model": "Test-Chat",
            "choices": [{"message": {"role": "assistant", "content": "Grounded"}, "finish_reason": "stop"}],
            "usage": {"prompt_tokens": 19, "completion_tokens": 4},
            **overrides,
        }
    ).encode()


def _request() -> ModelRequest:
    endpoint = local_endpoints({_VAR: json.dumps([_CONFIG])}, is_protected=False)[0]
    seed = endpoint.seed()
    route = ModelInvocationRoute(
        "tenant-demo", "local-chat", "local-chat", "Test-Chat", seed.model_id, "rev-1", seed.secret_ref, {}, 8192, 1024
    )
    return ModelRequest("local-text", (ModelMessage("user", "Tell me"),), resolved_route=route)


@pytest.mark.parametrize(
    "change",
    [
        {"alias": "default-completion"},
        {"port": True},
        {"port": 80},
        {"port": 65536},
        {"url": "http://example.invalid"},
        {"model": " "},
        {"context": 10},
        {"output": 8500},
    ],
)
def test_registration_has_no_client_host_and_never_runs_in_protected_profile(change: dict[str, object]) -> None:
    with pytest.raises(ValueError):
        local_endpoints({_VAR: json.dumps([{**_CONFIG, **change}])}, is_protected=False)
    with pytest.raises(ValueError):
        local_endpoints({_VAR: json.dumps([_CONFIG])}, is_protected=True)


def test_loopback_gateway_routes_registered_alias_and_hides_secrets(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    received: list[dict[str, Any]] = []

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            assert self.path == "/v1/chat/completions"
            assert self.headers.get("Authorization") is None
            received.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
            status = 200 if len(received) == 1 else 302 if len(received) == 2 else 503
            self.send_response(status)
            self.send_header("Location", "/should-not-follow")
            self.end_headers()
            self.wfile.write(_payload() if status == 200 else b"private provider diagnostic")

    server = HTTPServer(("127.0.0.1", 0), Handler)
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    monkeypatch.setenv(_VAR, json.dumps([{**_CONFIG, "port": server.server_port}]))
    try:
        runtime = FoundryLite(dependencies=create_local_core_dependencies(storage_root=tmp_path / "fl"))
        try:
            _check_catalog(runtime)
            for index in range(3):
                result = runtime.aip.run_agent_payload(
                    payload={
                        "agentVersionId": "test.v1",
                        "promptVersionId": "test-prompt.v1",
                        "agentRunId": f"loop-{index}",
                        "stateJson": {},
                        "modelAlias": "local-text",
                        "securityPartition": "tenant-demo:internal",
                        "userMessage": "Check my value",
                        "maxOutputTokens": 28,
                    }
                )
                if index == 0:
                    assert result.answer == "Grounded"
                    assert result.usage and result.usage["inputTokens"] == 19
                else:
                    assert result.run_status == "failed"
                    assert result.error and "private provider diagnostic" not in str(result.error)
            assert len(received) == 3
            assert received[0]["model"] == "Test-Chat"
            assert received[0]["messages"][-1]["content"] == "Check my value"
            assert received[0]["max_tokens"] == 28
        finally:
            runtime.close()
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


def _check_catalog(runtime: FoundryLite) -> None:
    payload = runtime.aip.list_models(ctx=RequestContext())
    models = payload["models"]
    assert isinstance(models, list)
    assert models[0]["model"] == "Test-Chat" and not models[0]["isTest"]
    assert models[1]["alias"] == "default-completion" and models[1]["isTest"]
    assert "secret" not in str(models).lower() and "local-no-auth" not in str(models)
    assert runtime.aip.list_models(ctx=RequestContext(tenant_id="other")) == {"models": []}
    with pytest.raises(PermissionDenied):
        runtime.aip.list_models(ctx=RequestContext(application_id="some-app"))


def test_unregistered_route_or_drift_cannot_fall_back_to_test_adapter() -> None:
    endpoints = local_endpoints({_VAR: json.dumps([_CONFIG])}, is_protected=False)
    adapter = LocalChatModels(FakeLanguageModel(), endpoints)
    request = _request()
    assert request.resolved_route
    with pytest.raises(AdapterError, match="Invalid"):
        adapter.complete(replace(request, resolved_route=replace(request.resolved_route, model_revision="rev-2")))
    with pytest.raises(AdapterError, match="Invalid"):
        adapter.complete(
            replace(request, resolved_route=replace(request.resolved_route, secret_ref="managed-provider"))
        )
    with pytest.raises(AdapterError):
        adapter.complete(replace(request, resolved_route=None))


def test_schema_and_tool_wire_names_round_trip_for_both_adapters() -> None:
    spec = ModelToolSchema("ontology.lookup@1", "Lookup", {"type": "object", "properties": {}})
    request = replace(_request(), tools=(spec.name,), tool_schemas=(spec,))
    payload = json.loads(chat_request(request))
    name = payload["tools"][0]["function"]["name"]
    assert name == "tool_0_ontology_lookup_1"
    call = {"function": {"name": name, "arguments": "{}"}}
    message = {"role": "assistant", "content": None, "tool_calls": [call]}
    data = _payload(choices=[{"message": message, "finish_reason": "tool_calls"}])
    assert chat_response(request, data, 0).normalized_tool_calls[0].tool_name == spec.name
    assert request.resolved_route
    route = replace(request.resolved_route, provider_type="anthropic", provider_profile="anthropic")
    anthropic = replace(request, resolved_route=route)
    assert build_anthropic_payload(anthropic, None)["tools"] == [
        {"name": name, "description": "Lookup", "input_schema": spec.parameters}
    ]
    response = parse_anthropic_response(
        anthropic,
        {
            "model": "Test-Chat",
            "stop_reason": "tool_use",
            "content": [{"type": "tool_use", "name": name, "input": {}}],
        },
        {},
        latency_ms=1,
    )
    assert response.normalized_tool_calls[0].tool_name == spec.name
    with pytest.raises(AdapterError):
        chat_response(request, data.replace(name.encode(), b"unlisted"), 0)
    with pytest.raises(AdapterError):
        chat_request(replace(request, tool_schemas=()))
    schema = {"type": "object", "properties": {"count": {"type": "integer"}}}
    structured = json.loads(chat_request(replace(_request(), response_schema=json.dumps(schema))))
    assert structured["response_format"]["json_schema"]["schema"] == schema
    with pytest.raises(AdapterError):
        chat_request(replace(_request(), response_schema='{"type":"object","$ref":"outside"}'))


@pytest.mark.parametrize(
    "data",
    [_payload(model="other"), _payload(usage={}), _payload(choices=[]), _payload().replace(b'"stop"', b'"length"')],
)
def test_invalid_or_truncated_answers_fail_closed(data: bytes) -> None:
    with pytest.raises(AdapterError):
        chat_response(_request(), data, 0)
