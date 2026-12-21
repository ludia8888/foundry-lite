"""Safe selector projection. Registration secrets and endpoint coordinates stay in the gateway."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Protocol, runtime_checkable

from foundry_lite.application.ports.language_model import LanguageModelAdapter
from foundry_lite.application.ports.model_registry_repository import (
    ModelAliasRecord,
    ModelProviderRecord,
    ModelRecord,
    ModelRegistryRepository,
)
from foundry_lite.application.ports.transaction_context import TransactionContext
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, ValidationFailed


@runtime_checkable
class _RoutedModels(Protocol):
    def accepts_pin(self, alias: str, model_id: str, revision: str, provider_profile: str) -> bool: ...


@dataclass(frozen=True)
class ModelChoice:
    alias: str
    model_id: str
    model: str
    revision: str
    provider: str
    region: str
    context_limit: int
    output_limit: int
    capabilities: Mapping[str, bool]
    classifications: tuple[str, ...]
    retention_policy: str
    training_policy: str
    is_test: bool

    def to_payload(self) -> dict[str, object]:
        return {
            "alias": self.alias,
            "modelId": self.model_id,
            "model": self.model,
            "revision": self.revision,
            "provider": self.provider,
            "region": self.region,
            "contextLimit": self.context_limit,
            "outputLimit": self.output_limit,
            "capabilities": dict(self.capabilities),
            "classifications": list(self.classifications),
            "retentionPolicy": self.retention_policy,
            "trainingPolicy": self.training_policy,
            "isTest": self.is_test,
        }

    def pin(self) -> dict[str, str]:
        return {"modelId": self.model_id, "revision": self.revision, "alias": self.alias}


def model_choices(
    repository: ModelRegistryRepository,
    conn: TransactionContext,
    ctx: RequestContext,
    adapter: LanguageModelAdapter,
) -> tuple[ModelChoice, ...]:
    aliases = repository.list_aliases(transaction=conn, tenant_id=ctx.tenant_id, environment="prod")
    models = repository.get_models(
        transaction=conn, tenant_id=ctx.tenant_id, model_ids=sorted({a.model_id for a in aliases})
    )
    providers = repository.get_providers(
        transaction=conn, tenant_id=ctx.tenant_id, provider_ids=sorted({m.provider_id for m in models})
    )
    by_id = {m.model_id: m for m in models}
    by_provider = {p.provider_id: p for p in providers}
    choices = []
    for alias in aliases:
        model = by_id.get(alias.model_id)
        if not model or not _active(model, alias):
            continue
        provider = by_provider.get(model.provider_id)
        if not provider or not _servable(adapter, alias, model, provider):
            continue
        choices.append(_choice(alias, model, provider))
    return tuple(sorted(choices, key=lambda item: (item.is_test, item.alias != "default-completion", item.alias)))


def _active(model: ModelRecord, alias: ModelAliasRecord) -> bool:
    """Treat an expired model as unavailable even while the alias remains enabled."""
    return model.lifecycle not in {"sunset", "deprecated"} and alias.status == "enabled"


def _servable(
    adapter: LanguageModelAdapter, alias: ModelAliasRecord, model: ModelRecord, provider: ModelProviderRecord
) -> bool:
    """Match the live adapter and exact revision before advertising a registered model."""
    if provider.status != "active" or provider.profile_name not in adapter.supported_provider_profiles:
        return False
    return not isinstance(adapter, _RoutedModels) or adapter.accepts_pin(
        alias.alias, model.model_id, alias.version or model.revision, provider.profile_name
    )


def _choice(alias: ModelAliasRecord, model: ModelRecord, provider: ModelProviderRecord) -> ModelChoice:
    return ModelChoice(
        alias=alias.alias,
        model_id=model.model_id,
        model=model.provider_model_id,
        revision=alias.version or model.revision,
        provider=provider.provider_type,
        region=provider.region,
        context_limit=model.context_limit,
        output_limit=model.output_limit,
        capabilities={
            k: v
            for k, v in model.capabilities_json.items()
            if type(v) is bool
            and k
            in {"structured_outputs", "native_tools", "streaming", "image_input", "pdf_input", "sampling_parameters"}
        },
        classifications=model.allowed_classifications,
        retention_policy=provider.retention_policy,
        training_policy=provider.training_policy,
        is_test=provider.provider_type == "local-fake",
    )


def select_model(
    choices: tuple[ModelChoice, ...], alias: str, *, expected: Mapping[str, object] | None = None
) -> ModelChoice:
    choice = next((item for item in choices if item.alias == alias), None)
    if not choice or "internal" not in choice.classifications:
        raise ValidationFailed("Select an available model approved for internal data")
    if expected is not None and choice.pin() != expected:
        raise ConflictDetected("The configured model revision changed. Save and review a new version.")
    return choice
