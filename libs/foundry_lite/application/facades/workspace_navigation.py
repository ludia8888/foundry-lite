"""Interactive navigation facade."""

from foundry_lite.application.services.workspace_navigation import ShortcutChange, ShortcutReceipt, WorkspaceShortcuts
from foundry_lite.application.services.workspace_navigation_service import WorkspaceNavigationService
from foundry_lite.domain.context import RequestContext


class WorkspaceNavigation:
    def __init__(self, service: WorkspaceNavigationService) -> None:
        self._service = service

    def get_shortcuts(self, *, ctx: RequestContext) -> WorkspaceShortcuts:
        return self._service.get_shortcuts(ctx=ctx)

    def save_shortcuts(self, change: ShortcutChange, *, ctx: RequestContext, idempotency_key: str) -> ShortcutReceipt:
        return self._service.save_shortcuts(change, ctx=ctx, idempotency_key=idempotency_key)
