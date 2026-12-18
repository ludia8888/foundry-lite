"""Workshop module lifecycle exposed to interactive clients."""

from __future__ import annotations

from foundry_lite.application.services.workshop_definitions import Payload, WorkshopChange
from foundry_lite.application.services.workshop_service import WorkshopService
from foundry_lite.application.services.workshop_versions import View
from foundry_lite.domain.context import RequestContext


class Workshop:
    def __init__(self, service: WorkshopService) -> None:
        self._service = service

    def get_module(
        self,
        source_ref: str,
        *,
        ctx: RequestContext,
        version: int | None = None,
        before: int | None = None,
        use_published: bool = False,
    ) -> Payload:
        return self._service.get_module(source_ref, ctx=ctx, view=View(version, before, use_published))

    def change_version(self, change: WorkshopChange, *, ctx: RequestContext, idempotency_key: str) -> Payload:
        return self._service.change_version(change, ctx=ctx, idempotency_key=idempotency_key)
