"""Ontology discovery and type group endpoints. Access and identity are resolved by the service."""

from __future__ import annotations

from fastapi import APIRouter, Header, Request
from foundry_lite.application.services.ontology_discovery import (
    DiscoveryAction,
    DiscoveryChange,
    DiscoveryHome,
    DiscoveryReceipt,
    TypeGroupChange,
)
from foundry_lite.domain.errors import FoundryLiteError
from pydantic import BaseModel, ConfigDict, Field

from foundry_lite_api import runtime
from foundry_lite_api.errors import _handle_error
from foundry_lite_api.request_context import _ctx

router = APIRouter()


class DiscoveryUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    operation: DiscoveryAction
    object_type: str | None = Field(None, alias="objectType", min_length=1, max_length=160)
    group_id: str | None = Field(None, alias="groupId", min_length=1, max_length=120)
    is_favorite: bool | None = Field(None, alias="isFavorite")
    expected_version: int | None = Field(None, alias="expectedVersion", ge=0, le=2_147_483_646)
    items_per_section: int | None = Field(None, alias="itemsPerSection", ge=1, le=12)
    sections: list[str] | None = Field(None, min_length=1, max_length=12)

    def change(self) -> DiscoveryChange:
        return DiscoveryChange(
            self.operation,
            self.object_type,
            self.group_id,
            self.is_favorite,
            tuple(self.sections) if self.sections is not None else None,
            self.items_per_section,
            self.expected_version,
        )


class TypeGroupRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    project_id: str = Field(alias="projectId", min_length=1, max_length=160)
    display_name: str = Field(alias="displayName", min_length=1, max_length=120)
    description: str = Field(default="", max_length=2000)
    object_types: list[str] = Field(alias="objectTypes", max_length=200)
    expected_version: int = Field(alias="expectedVersion", ge=0, le=2_147_483_646)

    def change(self) -> TypeGroupChange:
        return TypeGroupChange(
            self.project_id, self.display_name, self.description, tuple(self.object_types), self.expected_version
        )


@router.get("/api/ontology/discover")
def get_ontology_discovery(request: Request) -> DiscoveryHome:
    try:
        return runtime.foundry.ontology.get_discovery(ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.put("/api/ontology/discover")
def save_ontology_discovery(
    request: Request,
    payload: DiscoveryUpdate,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=200),
) -> DiscoveryReceipt:
    try:
        return runtime.foundry.ontology.save_discovery(
            payload.change(), ctx=_ctx(request), idempotency_key=idempotency_key
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/ontology/type-groups")
def create_type_group(
    request: Request,
    payload: TypeGroupRequest,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=200),
) -> DiscoveryReceipt:
    try:
        return runtime.foundry.ontology.save_type_group(
            None, payload.change(), ctx=_ctx(request), idempotency_key=idempotency_key
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.put("/api/ontology/type-groups/{group_id}")
def update_type_group(
    request: Request,
    group_id: str,
    payload: TypeGroupRequest,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=200),
) -> DiscoveryReceipt:
    try:
        return runtime.foundry.ontology.save_type_group(
            group_id, payload.change(), ctx=_ctx(request), idempotency_key=idempotency_key
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc
