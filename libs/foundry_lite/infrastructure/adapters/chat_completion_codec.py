"""Bounded provider messages with opaque wire tool names and server-owned schemas."""

from __future__ import annotations

import json
import math
import re
from collections.abc import Mapping

from foundry_lite.application.ports.adapter_failure import AdapterError, AdapterFailure
from foundry_lite.application.ports.language_model import ModelRequest, ModelResponse, ModelToolCall, ModelToolSchema
from foundry_lite.infrastructure.adapters.local_chat_config import LOCAL_CHAT


def chat_validation(reason: str) -> AdapterError:
    return AdapterError(
        AdapterFailure(
            LOCAL_CHAT, "complete", "validation", False, "Invalid chat completion.", details={"reason": reason}
        )
    )


def wire_name(index: int, tool: ModelToolSchema) -> str:
    label = re.sub(r"[^a-zA-Z0-9_-]", "_", tool.name)
    return f"tool_{index}_{label[:48]}"


def _guard_schema(value: object, depth: int = 0) -> None:
    if depth > 12:
        raise chat_validation("schema_depth")
    if isinstance(value, Mapping):
        if any(key.startswith("$") or key in {"pattern", "patternProperties"} for key in value):
            raise chat_validation("unsupported_schema")
        for key, item in value.items():
            _guard_constraint(key, item)
            _guard_schema(item, depth + 1)
    elif isinstance(value, list):
        for item in value:
            _guard_schema(item, depth + 1)


def _guard_constraint(key: str, item: object) -> None:
    """Cap schema bounds before a grammar is built by the model server."""
    if key in {"maxItems", "minItems", "minLength", "maxLength"} and (type(item) is not int or not 0 <= item <= 4096):
        raise chat_validation("schema_limit")


def _function(index: int, tool: ModelToolSchema) -> dict[str, object]:
    _guard_schema(tool.parameters)
    if tool.parameters.get("type") != "object":
        raise chat_validation("tool_schema_required")
    return {"name": wire_name(index, tool), "description": tool.description, "parameters": dict(tool.parameters)}


def _request_model(request: ModelRequest) -> str:
    """Reject missing model pins or unsupported messages before contacting the provider."""
    route = request.resolved_route
    if not route or route.provider_profile != LOCAL_CHAT:
        raise chat_validation("route_required")
    if not 0 <= request.temperature <= 2 or not 1 <= request.max_output_tokens <= route.output_limit:
        raise chat_validation("sampling_parameters")
    if any(m.media_references for m in request.messages) or not any(m.role == "user" for m in request.messages):
        raise chat_validation("text_messages_required")
    return route.provider_model_id


def chat_request(request: ModelRequest) -> bytes:
    """Encode a single text completion with serial tool calls or a response schema."""
    payload: dict[str, object] = {
        "model": _request_model(request),
        "messages": [{"role": m.role, "content": m.content} for m in request.messages],
        "temperature": request.temperature,
        "stream": False,
        "max_tokens": request.max_output_tokens,
    }
    _set_response_mode(request, payload)
    data = json.dumps(payload, ensure_ascii=False, allow_nan=False).encode()
    if len(data) > 1_048_576:
        raise chat_validation("request_size")
    return data


def _set_response_mode(request: ModelRequest, payload: dict[str, object]) -> None:
    """Expose only typed tools, reserving structured output for a final answer."""
    if request.tools != tuple(tool.name for tool in request.tool_schemas):
        raise chat_validation("tool_schema_required")
    if request.tools:
        payload["tools"] = [
            {"type": "function", "function": _function(i, t)} for i, t in enumerate(request.tool_schemas)
        ]
        payload["parallel_tool_calls"] = False
    elif request.response_schema:
        schema = json.loads(request.response_schema)
        if not isinstance(schema, dict) or schema.get("type") != "object":
            raise chat_validation("schema_object_required")
        _guard_schema(schema)
        payload["response_format"] = {
            "type": "json_schema",
            "json_schema": {"name": "response", "strict": True, "schema": schema},
        }


def _object(value: object) -> Mapping[str, object]:
    if not isinstance(value, dict):
        raise chat_validation("expected_object")
    return value


def _tool_call(request: ModelRequest, raw: object) -> ModelToolCall:
    function = _object(_object(raw).get("function"))
    name = function.get("name")
    args = function.get("arguments")
    if not isinstance(args, str) or len(args) > 32768:
        raise chat_validation("tool_arguments")
    _object(json.loads(args))
    for index, tool in enumerate(request.tool_schemas):
        if name == wire_name(index, tool):
            return ModelToolCall(tool.name, args)
    raise chat_validation("unknown_tool")


def _count(value: object) -> int:
    if type(value) is not int or not 0 <= value <= 100_000_000:
        raise chat_validation("token_count")
    return value


def _one_choice(body: Mapping[str, object]) -> Mapping[str, object]:
    """Select an unambiguous, completed assistant turn."""
    choices = body.get("choices")
    if not isinstance(choices, list) or len(choices) != 1:
        raise chat_validation("expected_one_choice")
    return _object(choices[0])


def _content(value: object, calls: list[object]) -> str:
    """Only a tool invocation can omit the assistant's visible answer."""
    if value is None and calls:
        return ""
    if not isinstance(value, str) or (not value.strip() and not calls):
        raise chat_validation("missing_content")
    return value


def _assistant(choice: Mapping[str, object]) -> tuple[str, str, list[object]]:
    """Reject truncated messages and unsolicited parallel tool invocations."""
    message = _object(choice.get("message"))
    content = message.get("content")
    finish = choice.get("finish_reason")
    if message.get("role") != "assistant" or finish not in ("stop", "tool_calls"):
        raise chat_validation("incomplete_response")
    calls = message.get("tool_calls", [])
    if not isinstance(calls, list) or len(calls) > 1 or bool(calls) != (finish == "tool_calls"):
        raise chat_validation("unexpected_tools")
    return _content(content, calls), str(finish), calls


def chat_response(request: ModelRequest, data: bytes, latency: float) -> ModelResponse:
    route = request.resolved_route
    body = _object(json.loads(data))
    if not route or body.get("model") != route.provider_model_id:
        raise chat_validation("unexpected_model")
    content, finish, calls = _assistant(_one_choice(body))
    usage = _object(body.get("usage"))
    return ModelResponse(
        provider=LOCAL_CHAT,
        resolved_model_id=route.catalog_model_id,
        resolved_model_revision=route.model_revision,
        content=content,
        finish_reason=str(finish),
        input_tokens=_count(usage.get("prompt_tokens")),
        output_tokens=_count(usage.get("completion_tokens")),
        normalized_tool_calls=tuple(_tool_call(request, raw) for raw in calls),
        latency_ms=math.ceil(latency * 1000),
    )
