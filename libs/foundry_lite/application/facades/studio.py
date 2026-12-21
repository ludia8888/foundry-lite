"""Public AIP authoring and session APIs."""

from __future__ import annotations

from foundry_lite.application.services.aip.studio_documents import AssistExposure, Draft, Publication
from foundry_lite.application.services.aip.studio_events import SessionCommand, StartSession
from foundry_lite.application.services.aip.studio_service import StudioService
from foundry_lite.application.services.aip.studio_session_service import StudioSessionService
from foundry_lite.application.services.aip.studio_validation import Payload
from foundry_lite.domain.context import RequestContext


class AipStudio:
    def __init__(self, studio: StudioService, sessions: StudioSessionService) -> None:
        self._studio = studio
        self._sessions = sessions

    def list_documents(self, *, ctx: RequestContext) -> Payload:
        return self._studio.list_documents(ctx)

    def set_assist(self, cmd: AssistExposure, *, idempotency_key: str, ctx: RequestContext) -> Payload:
        return self._studio.set_assist(ctx, cmd, idempotency_key=idempotency_key)

    def get_monitoring(self, ref: str, *, ctx: RequestContext, days: int = 30) -> Payload:
        return self._studio.get_monitoring(ctx, ref, days)

    def get_document(
        self, ref: str, *, ctx: RequestContext, version: int | None = None, before: int | None = None
    ) -> Payload:
        return self._studio.get_document(ctx, ref, version=version, before=before)

    def change_document(self, command: Draft | Publication, *, idempotency_key: str, ctx: RequestContext) -> Payload:
        return self._studio.change_document(ctx, command, idempotency_key=idempotency_key)

    def list_sessions(self, ref: str, *, ctx: RequestContext, workshop: Payload | None = None) -> Payload:
        return self._sessions.list_sessions(ctx, ref, workshop=workshop)

    def get_session(self, session_id: str, *, ctx: RequestContext, through: int | None = None) -> Payload:
        return self._sessions.get_session(ctx, session_id, through=through)

    def change_session(
        self, command: StartSession | SessionCommand, *, ctx: RequestContext, idempotency_key: str
    ) -> Payload:
        return self._sessions.change_session(ctx, command, idempotency_key=idempotency_key)

    def list_threads(self, *, ctx: RequestContext) -> Payload:
        return self._sessions.list_threads(ctx)

    def list_thread_documents(self, *, ctx: RequestContext) -> Payload:
        return self._sessions.list_thread_documents(ctx)

    def delete_thread(self, session_id: str, revision: int, *, ctx: RequestContext, idempotency_key: str) -> Payload:
        return self._sessions.delete_thread(ctx, session_id, revision, idempotency_key=idempotency_key)
