"""Operator-defined loopback chat servers, separate from all existing aliases."""

from __future__ import annotations

import json
import re
from collections.abc import Mapping
from dataclasses import dataclass

from foundry_lite.application.ports.model_registry_repository import ModelCatalogSeed

LOCAL_CHAT = "local-chat"
# The registry requires a reference. This route never resolves or sends credentials.
LOOPBACK_WITHOUT_CREDENTIALS = "local-no-auth"
_ENV = "FOUNDRY_LITE_LOCAL_CHAT_MODELS"


@dataclass(frozen=True)
class ChatEndpoint:
    alias: str
    model: str
    revision: str
    port: int
    context: int
    output: int

    def seed(self) -> ModelCatalogSeed:
        return ModelCatalogSeed(
            provider_id="loopback-chat-provider",
            provider_type=LOCAL_CHAT,
            profile_name=LOCAL_CHAT,
            region="loopback",
            secret_ref=LOOPBACK_WITHOUT_CREDENTIALS,
            retention_policy="operator_managed",
            training_policy="operator_managed",
            model_id=f"local-chat:{self.alias}:{self.revision}",
            provider_model_id=self.model,
            revision=self.revision,
            lifecycle="stable",
            capabilities_json={
                "streaming": False,
                "native_tools": True,
                "image_input": False,
                "pdf_input": False,
                "structured_outputs": True,
            },
            context_limit=self.context,
            output_limit=self.output,
            pricing_json={},
            allowed_classifications=("public", "internal"),
            aliases=(self.alias,),
        )


def local_endpoints(env: Mapping[str, str], *, is_protected: bool) -> tuple[ChatEndpoint, ...]:
    raw = env.get(_ENV, "").strip()
    if not raw:
        return ()
    if is_protected:
        raise ValueError("local chat profiles are only available in non-protected runtimes")
    try:
        entries = json.loads(raw)
        if not isinstance(entries, list) or not 1 <= len(entries) <= 8:
            raise ValueError
        endpoints = tuple(_endpoint(item) for item in entries)
        if len({endpoint.alias for endpoint in endpoints}) != len(entries):
            raise ValueError
        return endpoints
    except (ValueError, KeyError, TypeError, RecursionError):
        raise ValueError(f"invalid {_ENV} registration") from None


def _endpoint(entry: object) -> ChatEndpoint:
    if not isinstance(entry, dict) or entry.keys() - {"alias", "model", "revision", "port", "context", "output"}:
        raise ValueError
    config = ChatEndpoint(
        entry["alias"],
        entry["model"],
        entry["revision"],
        entry["port"],
        entry.get("context", 8192),
        entry.get("output", 1024),
    )
    if not re.fullmatch(r"local-[a-z0-9][a-z0-9_.-]{0,56}", config.alias):
        raise ValueError
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}", config.model):
        raise ValueError
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._:-]{0,95}", config.revision):
        raise ValueError
    _validate_limits(config)
    return config


def _validate_limits(config: ChatEndpoint) -> None:
    """Keep loopback ports unprivileged and reserve context for the input."""
    if type(config.port) is not int or not 1024 <= config.port <= 65535:
        raise ValueError
    if type(config.context) is not int or not 1024 <= config.context <= 262144:
        raise ValueError
    if type(config.output) is not int or not 1 <= config.output < config.context:
        raise ValueError
