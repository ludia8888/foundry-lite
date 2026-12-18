"""Enforce user context before opening interactive tools that do not interpret application scopes."""

from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import PermissionDenied


def require_workspace_user(ctx: RequestContext) -> None:
    if (
        ctx.application_id is not None
        or ctx.token_scopes
        or ctx.is_human_oauth is False
        or ctx.originating_service_principal_id is not None
        or not ctx.actor_user_id.strip()
    ):
        raise PermissionDenied("interactive workspace requires an unscoped user session")
