"""Authenticated Workshop version and settings operations."""

from __future__ import annotations

from fastapi import APIRouter, Header, Query, Request
from foundry_lite.application.services.workshop_definitions import (
    SaveLayout,
    SaveSettings,
    VersionTask,
    WorkshopChange,
)
from foundry_lite.domain.errors import FoundryLiteError

from foundry_lite_api import runtime
from foundry_lite_api.errors import _handle_error
from foundry_lite_api.request_context import _ctx
from foundry_lite_api.schema_types import JsonObject
from foundry_lite_api.schemas_workshop import (
    WorkshopDescription,
    WorkshopModuleView,
    WorkshopReceipt,
    WorkshopRevision,
    WorkshopSave,
    WorkshopSettings,
)

router = APIRouter()


@router.get("/api/workshop/modules/{source_ref}", response_model=WorkshopModuleView)
def get_workshop_module(
    request: Request,
    source_ref: str,
    version: int | None = Query(default=None, ge=1, lt=2_147_483_647),
    before: int | None = Query(default=None, ge=1, lt=2_147_483_647),
    use_published: bool = Query(default=False, alias="published"),
) -> JsonObject:
    try:
        return runtime.foundry.workshop.get_module(
            source_ref,
            ctx=_ctx(request),
            version=version,
            before=before,
            use_published=use_published,
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/workshop/modules/{source_ref}/versions", response_model=WorkshopReceipt)
def save_workshop_version(
    request: Request,
    source_ref: str,
    payload: WorkshopSave,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=200),
) -> JsonObject:
    try:
        command = SaveLayout(payload.definition, payload.description, payload.project_id)
        return runtime.foundry.workshop.change_version(
            WorkshopChange(source_ref, payload.expected_revision, command),
            ctx=_ctx(request),
            idempotency_key=idempotency_key,
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/workshop/modules/{source_ref}/versions/{version}/publish", response_model=WorkshopReceipt)
def publish_workshop_version(
    request: Request,
    source_ref: str,
    version: int,
    payload: WorkshopRevision,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=200),
) -> JsonObject:
    try:
        command = VersionTask("publish", version)
        return runtime.foundry.workshop.change_version(
            WorkshopChange(source_ref, payload.expected_revision, command),
            ctx=_ctx(request),
            idempotency_key=idempotency_key,
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/workshop/modules/{source_ref}/versions/{version}/restore", response_model=WorkshopReceipt)
def restore_workshop_version(
    request: Request,
    source_ref: str,
    version: int,
    payload: WorkshopRevision,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=200),
) -> JsonObject:
    try:
        command = VersionTask("restore", version)
        return runtime.foundry.workshop.change_version(
            WorkshopChange(source_ref, payload.expected_revision, command),
            ctx=_ctx(request),
            idempotency_key=idempotency_key,
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/workshop/modules/{source_ref}/versions/{version}/description", response_model=WorkshopReceipt)
def describe_workshop_version(
    request: Request,
    source_ref: str,
    version: int,
    payload: WorkshopDescription,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=200),
) -> JsonObject:
    try:
        command = VersionTask("describe", version, payload.description)
        return runtime.foundry.workshop.change_version(
            WorkshopChange(source_ref, payload.expected_revision, command),
            ctx=_ctx(request),
            idempotency_key=idempotency_key,
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/workshop/modules/{source_ref}/settings", response_model=WorkshopReceipt)
def configure_workshop_settings(
    request: Request,
    source_ref: str,
    payload: WorkshopSettings,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=200),
) -> JsonObject:
    try:
        command = SaveSettings(payload.auto_publish_enabled, payload.should_prompt_description)
        return runtime.foundry.workshop.change_version(
            WorkshopChange(source_ref, payload.expected_revision, command),
            ctx=_ctx(request),
            idempotency_key=idempotency_key,
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc
