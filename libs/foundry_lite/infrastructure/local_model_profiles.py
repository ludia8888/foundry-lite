"""Compose the selected language model with optional loopback routes and matching catalog records."""

from __future__ import annotations

import os

from foundry_lite.application.ports.language_model import LanguageModelAdapter
from foundry_lite.application.ports.model_registry_repository import ModelCatalogSeed as ModelCatalogSeed
from foundry_lite.infrastructure.adapters.local_chat_config import local_endpoints
from foundry_lite.infrastructure.adapters.local_chat_model import LocalChatModels

_ANTHROPIC_MODEL_ENV = "FOUNDRY_LITE_ANTHROPIC_MODEL"
_ANTHROPIC_AUTH_REFERENCE_ENV = "FOUNDRY_LITE_ANTHROPIC_SECRET_REF"
_ANTHROPIC_REGION_ENV = "FOUNDRY_LITE_ANTHROPIC_REGION"
_DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-5"
_LOCAL_FAKE_AUTH_REFERENCE = "local-fake-reference"


def with_local_profiles(primary: LanguageModelAdapter, *, is_protected: bool) -> LanguageModelAdapter:
    """Validate operator-supplied aliases before the runtime accepts any requests."""
    endpoints = local_endpoints(os.environ, is_protected=is_protected)
    return LocalChatModels(primary, endpoints) if endpoints else primary


def additional_seeds(adapter: LanguageModelAdapter) -> tuple[ModelCatalogSeed, ...]:
    """Seed exactly the optional profiles this runtime can serve."""
    return adapter.seeds if isinstance(adapter, LocalChatModels) else ()


def anthropic_model_catalog_seed() -> ModelCatalogSeed:
    provider_model_id = os.getenv(_ANTHROPIC_MODEL_ENV, _DEFAULT_ANTHROPIC_MODEL).strip()
    if not provider_model_id:
        raise ValueError(f"{_ANTHROPIC_MODEL_ENV} cannot be blank")
    return ModelCatalogSeed(
        provider_id="anthropic-direct-provider",
        provider_type="anthropic",
        profile_name="anthropic",
        region=os.getenv(_ANTHROPIC_REGION_ENV, "global").strip() or "global",
        secret_ref=os.getenv(_ANTHROPIC_AUTH_REFERENCE_ENV, "anthropic_api_key").strip() or "anthropic_api_key",
        retention_policy="anthropic_api_account_policy",
        training_policy="anthropic_api_account_policy",
        model_id=f"anthropic:{provider_model_id}",
        provider_model_id=provider_model_id,
        revision=provider_model_id,
        lifecycle="stable",
        capabilities_json={
            "streaming": True,
            "image_input": True,
            "pdf_input": True,
            "structured_outputs": True,
            "sampling_parameters": not provider_model_id.startswith("claude-sonnet-5"),
        },
        context_limit=1_000_000 if provider_model_id.startswith("claude-sonnet-5") else 200_000,
        output_limit=128_000 if provider_model_id.startswith("claude-sonnet-5") else 64_000,
        pricing_json={},
        allowed_classifications=("public", "internal"),
        aliases=("default-completion", "gpt-governed", "document-vlm"),
    )


def fake_model_catalog_seed() -> ModelCatalogSeed:
    return ModelCatalogSeed(
        provider_id="local-fake-provider",
        provider_type="local-fake",
        profile_name="fake-language-model",
        region="us-east-1",
        secret_ref=_LOCAL_FAKE_AUTH_REFERENCE,
        retention_policy="zero_retention",
        training_policy="no_train",
        model_id="local-fake-model",
        provider_model_id="local-fake-echo",
        revision="2026-06-25",
        lifecycle="stable",
        capabilities_json={
            "streaming": True,
            "native_tools": False,
            "image_input": True,
            "pdf_input": True,
            "structured_outputs": True,
        },
        context_limit=8192,
        output_limit=1024,
        pricing_json={"input_per_1k": 0.002, "output_per_1k": 0.006, "currency": "USD"},
        allowed_classifications=("public", "internal"),
        aliases=("default-completion", "gpt-governed", "document-vlm"),
    )
