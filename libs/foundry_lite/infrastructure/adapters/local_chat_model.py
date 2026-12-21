"""Opt-in self-hosted text model. Requests cannot select hosts, paths, headers or credentials."""

from __future__ import annotations

from collections.abc import Iterable
from http.client import HTTPConnection, HTTPException
from time import monotonic

from foundry_lite.application.ports.adapter_failure import (
    AdapterError,
    AdapterFailure,
    AdapterFailureContract,
    AdapterFailureKind,
    AdapterFailureMode,
)
from foundry_lite.application.ports.language_model import (
    LanguageModelAdapter,
    ModelEvent,
    ModelInvocationRoute,
    ModelRequest,
    ModelResponse,
)
from foundry_lite.application.ports.model_registry_repository import ModelCatalogSeed
from foundry_lite.infrastructure.adapters.chat_completion_codec import chat_request, chat_response, chat_validation
from foundry_lite.infrastructure.adapters.local_chat_config import (
    LOCAL_CHAT,
    LOOPBACK_WITHOUT_CREDENTIALS,
    ChatEndpoint,
)

_LIMIT = 2_097_152
_MODES = (
    AdapterFailureMode("complete", "timeout", True, "The local chat server timed out."),
    AdapterFailureMode("complete", "rate_limited", True, "The local chat server is busy."),
    AdapterFailureMode("complete", "unavailable", True, "The local chat server is unavailable."),
    AdapterFailureMode("complete", "validation", False, "Invalid chat completion."),
)


class LocalChatModels:
    """Route only exact catalog pins. Never fall back after a failed generation."""

    profile_name = LOCAL_CHAT

    def __init__(self, primary: LanguageModelAdapter, endpoints: tuple[ChatEndpoint, ...]) -> None:
        self._primary = primary
        self._endpoints = {e.alias: e for e in endpoints}
        self.seeds: tuple[ModelCatalogSeed, ...] = tuple(e.seed() for e in endpoints)
        self.supported_provider_profiles = (*primary.supported_provider_profiles, LOCAL_CHAT)

    def accepts_pin(self, alias: str, model_id: str, revision: str, provider_profile: str) -> bool:
        if provider_profile in self._primary.supported_provider_profiles:
            return True
        endpoint = self._endpoints.get(alias)
        return (
            provider_profile == LOCAL_CHAT
            and endpoint is not None
            and model_id == endpoint.seed().model_id
            and revision == endpoint.revision
        )

    def _route(self, request: ModelRequest) -> ChatEndpoint | None:
        route = request.resolved_route
        if route is None:
            raise chat_validation("route_required")
        if route.provider_profile in self._primary.supported_provider_profiles:
            return None
        endpoint = self._endpoints.get(request.model_alias)
        if (
            route.provider_profile != LOCAL_CHAT
            or route.provider_type != LOCAL_CHAT
            or route.secret_ref != LOOPBACK_WITHOUT_CREDENTIALS
            or endpoint is None
            or not _matches_endpoint(endpoint, route)
        ):
            raise chat_validation("registration_mismatch")
        return endpoint

    def complete(self, request: ModelRequest) -> ModelResponse:
        endpoint = self._route(request)
        if not endpoint:
            return self._primary.complete(request)
        started = monotonic()
        try:
            result = _send(endpoint.port, chat_request(request), min(max(request.timeout_seconds, 1), 180))
            return chat_response(request, result, monotonic() - started)
        except TimeoutError:
            raise _failure("timeout") from None
        except (OSError, HTTPException):
            raise _failure("unavailable") from None
        except (ValueError, RecursionError, OverflowError, TypeError):
            raise chat_validation("invalid_message") from None

    def stream(self, request: ModelRequest) -> Iterable[ModelEvent]:
        if self._route(request) is None:
            return self._primary.stream(request)
        response = self.complete(request)
        return (ModelEvent(delta_text=response.content, finish_reason=response.finish_reason),)

    def failure_contract(self) -> AdapterFailureContract:
        return AdapterFailureContract(self.profile_name, (*_MODES, *self._primary.failure_contract().modes))


def _send(port: int, payload: bytes, timeout: int) -> bytes:
    # A direct connection avoids environment proxies and never follows HTTP redirects.
    conn = HTTPConnection("127.0.0.1", port, timeout=timeout)
    try:
        conn.request("POST", "/v1/chat/completions", body=payload, headers={"Content-Type": "application/json"})
        response = conn.getresponse()
        if response.status == 429:
            raise _failure("rate_limited")
        if response.status >= 500:
            raise _failure("unavailable")
        if response.status != 200:
            raise chat_validation("request_rejected")
        body = response.read(_LIMIT + 1)
        if len(body) > _LIMIT:
            raise chat_validation("response_limit")
        return body
    finally:
        conn.close()


def _failure(kind: AdapterFailureKind) -> AdapterError:
    mode = next(item for item in _MODES if item.kind == kind)
    return AdapterError(AdapterFailure(LOCAL_CHAT, "complete", kind, mode.is_retryable, mode.operator_message))


def _matches_endpoint(endpoint: ChatEndpoint, route: ModelInvocationRoute) -> bool:
    """Reject alias drift even if the server would accept the incorrect model."""
    return (
        endpoint.model == route.provider_model_id
        and endpoint.revision == route.model_revision
        and route.catalog_model_id == endpoint.seed().model_id
        and endpoint.context == route.context_limit
        and endpoint.output == route.output_limit
    )
