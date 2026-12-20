"""Read and update the signed-in user's application and object shortcuts."""

from fastapi import APIRouter, Header, Request
from foundry_lite.application.services.workspace_navigation import (
    ShortcutChange,
    ShortcutOperation,
    ShortcutReceipt,
    WorkspaceShortcuts,
)
from foundry_lite.domain.errors import FoundryLiteError
from pydantic import BaseModel, ConfigDict, Field

from foundry_lite_api import runtime
from foundry_lite_api.errors import _handle_error
from foundry_lite_api.request_context import _ctx

router = APIRouter()


class ShortcutRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    operation: ShortcutOperation
    expected_version: int = Field(alias="expectedVersion", ge=0, le=2_147_483_646)
    app_ids: list[str] | None = Field(None, alias="appIds", max_length=64)
    object_type: str | None = Field(None, alias="objectType", min_length=1, max_length=160)
    object_id: str | None = Field(None, alias="objectId", min_length=1, max_length=512)

    def change(self) -> ShortcutChange:
        apps = tuple(self.app_ids) if self.app_ids is not None else None
        return ShortcutChange(self.operation, self.expected_version, apps, self.object_type, self.object_id)


@router.get("/api/workspace/shortcuts")
def get_workspace_shortcuts(request: Request) -> WorkspaceShortcuts:
    try:
        return runtime.foundry.workspace_navigation.get_shortcuts(ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.put("/api/workspace/shortcuts")
def save_workspace_shortcuts(
    request: Request,
    payload: ShortcutRequest,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=200),
) -> ShortcutReceipt:
    try:
        return runtime.foundry.workspace_navigation.save_shortcuts(
            payload.change(), ctx=_ctx(request), idempotency_key=idempotency_key
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc
