"""Authenticated AIP authoring, publication and interactive session endpoints."""

from fastapi import APIRouter, Header, Query, Request
from foundry_lite.application.services.aip.studio_access import Target
from foundry_lite.application.services.aip.studio_documents import AssistExposure, Draft, Publication
from foundry_lite.application.services.aip.studio_events import SessionCommand, StartSession
from foundry_lite.domain.errors import FoundryLiteError

from foundry_lite_api import runtime
from foundry_lite_api.errors import _handle_error
from foundry_lite_api.request_context import _ctx
from foundry_lite_api.schema_types import JsonObject
from foundry_lite_api.schemas_aip_studio import (
    AssistReceipt,
    AssistSettings,
    ConversationEvent,
    DeletedThread,
    DocumentIndex,
    DocumentReceipt,
    DocumentView,
    Monitoring,
    PublishFile,
    SaveDraft,
    SessionIndex,
    SessionView,
    StartConversation,
    ThreadCatalog,
    ThreadIndex,
    ThreadRemoval,
)

router = APIRouter()


@router.get("/api/aip/studio/files", response_model=DocumentIndex)
def list_studio_files(request: Request) -> JsonObject:
    try:
        return runtime.foundry.studio.list_documents(ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/aip/studio/files/{ref}", response_model=DocumentView)
def get_studio_file(
    request: Request,
    ref: str,
    version: int | None = Query(None, ge=1, lt=2147483647),
    before: int | None = Query(None, ge=1, lt=2147483647),
) -> JsonObject:
    try:
        return runtime.foundry.studio.get_document(ref, ctx=_ctx(request), version=version, before=before)
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/aip/studio/files/{ref}/versions", response_model=DocumentReceipt)
def save_studio_file(
    request: Request,
    ref: str,
    payload: SaveDraft,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=160),
) -> JsonObject:
    try:
        target = Target(ref, payload.name, payload.project_id, payload.folder_id)
        command = Draft(
            target, payload.expected_revision, payload.kind, payload.definition, payload.description, payload.note
        )
        return runtime.foundry.studio.change_document(command, idempotency_key=idempotency_key, ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/aip/studio/files/{ref}/publish", response_model=DocumentReceipt)
def publish_studio_file(
    request: Request,
    ref: str,
    payload: PublishFile,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=160),
) -> JsonObject:
    try:
        target = Target(ref, payload.name, payload.project_id, payload.folder_id)
        command = Publication(
            target, payload.source_ref, payload.source_revision, payload.expected_version, payload.note
        )
        return runtime.foundry.studio.change_document(command, idempotency_key=idempotency_key, ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/aip/studio/files/{ref}/assist", response_model=AssistReceipt)
def set_studio_assist(
    request: Request,
    ref: str,
    payload: AssistSettings,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=160),
) -> JsonObject:
    try:
        cmd = AssistExposure(ref, payload.expected_version, payload.expected_revision, payload.is_enabled)
        return runtime.foundry.studio.set_assist(cmd, idempotency_key=idempotency_key, ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/aip/studio/files/{ref}/monitoring", response_model=Monitoring)
def get_studio_monitoring(request: Request, ref: str, days: int = Query(30, ge=1, le=90)) -> JsonObject:
    try:
        return runtime.foundry.studio.get_monitoring(ref, days=days, ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/aip/studio/files/{ref}/sessions", response_model=SessionIndex)
def list_studio_sessions(
    request: Request,
    ref: str,
    workshop_ref: str | None = Query(None, alias="workshopRef", max_length=200),
    widget_id: str | None = Query(None, alias="widgetId", max_length=200),
    app_version: int | None = Query(None, alias="appVersion", ge=1),
    is_preview: bool | None = Query(None, alias="isPreview"),
) -> JsonObject:
    try:
        workshop: JsonObject | None = None
        if any(value is not None for value in (workshop_ref, widget_id, app_version, is_preview)):
            workshop = {
                "sourceRef": workshop_ref,
                "widgetId": widget_id,
                "version": app_version,
                "isPreview": is_preview or False,
            }
        return runtime.foundry.studio.list_sessions(ref, ctx=_ctx(request), workshop=workshop)
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/aip/studio/files/{ref}/sessions", response_model=SessionView)
def start_studio_session(
    request: Request,
    ref: str,
    payload: StartConversation,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=160),
) -> JsonObject:
    try:
        command = StartSession(
            ref,
            payload.version,
            payload.inputs,
            payload.origin,
            is_initial_deferred=payload.is_initial_deferred,
            preview_definition=payload.preview_definition,
            screen_id=payload.screen_id,
            model_alias=payload.model_alias,
            thread=payload.thread,
            workshop=payload.workshop,
            selections=payload.selections,
        )
        return runtime.foundry.studio.change_session(command, ctx=_ctx(request), idempotency_key=idempotency_key)
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/aip/studio/sessions/{session_id}", response_model=SessionView)
def get_studio_session(
    request: Request,
    session_id: str,
    through: int | None = Query(None, ge=1, le=128),
) -> JsonObject:
    try:
        return runtime.foundry.studio.get_session(session_id, ctx=_ctx(request), through=through)
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/aip/studio/sessions/{session_id}/events", response_model=SessionView)
def change_studio_session(
    request: Request,
    session_id: str,
    payload: ConversationEvent,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=160),
) -> JsonObject:
    try:
        command = SessionCommand(
            session_id, payload.expected_revision, payload.operation, payload.message, payload.target, payload.rating
        )
        return runtime.foundry.studio.change_session(command, ctx=_ctx(request), idempotency_key=idempotency_key)
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/aip/threads", response_model=ThreadIndex)
def list_threads(request: Request) -> JsonObject:
    try:
        return runtime.foundry.studio.list_threads(ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/aip/threads/documents", response_model=ThreadCatalog)
def list_thread_documents(request: Request) -> JsonObject:
    try:
        return runtime.foundry.studio.list_thread_documents(ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/aip/threads/{session_id}/delete", response_model=DeletedThread)
def delete_thread(
    request: Request,
    session_id: str,
    payload: ThreadRemoval,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=160),
) -> JsonObject:
    try:
        return runtime.foundry.studio.delete_thread(
            session_id, payload.expected_revision, ctx=_ctx(request), idempotency_key=idempotency_key
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc
