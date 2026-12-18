"""Typed application boundary for the Object Explorer library."""

from __future__ import annotations

from foundry_lite.application.services.exploration_documents import (
    ExplorationChange,
    ExplorationInput,
    ExplorationList,
    ExplorationReceipt,
    ExplorationTarget,
    OpenExploration,
)
from foundry_lite.application.services.exploration_service import ExplorationService
from foundry_lite.domain.context import RequestContext


class Explorations:
    def __init__(self, service: ExplorationService) -> None:
        self._service = service

    def list_explorations(self, *, ctx: RequestContext) -> ExplorationList:
        return self._service.list_explorations(ctx=ctx)

    def get_exploration(
        self, exploration_id: str, *, ctx: RequestContext, version: int | None = None, before: int | None = None
    ) -> OpenExploration:
        return self._service.get_exploration(exploration_id, ctx=ctx, version=version, before=before)

    def create_exploration(
        self, target: ExplorationTarget, document: ExplorationInput, *, ctx: RequestContext, idempotency_key: str
    ) -> ExplorationReceipt:
        return self._service.create_exploration(target, document, ctx=ctx, idempotency_key=idempotency_key)

    def save_exploration(
        self, change: ExplorationChange, *, ctx: RequestContext, idempotency_key: str
    ) -> ExplorationReceipt:
        return self._service.save_exploration(change, ctx=ctx, idempotency_key=idempotency_key)

    def favorite(
        self, exploration_id: str, is_active: bool, *, ctx: RequestContext, idempotency_key: str
    ) -> ExplorationReceipt:
        return self._service.favorite(exploration_id, is_active, ctx=ctx, idempotency_key=idempotency_key)
