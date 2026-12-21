"""Transactional storage for Compass-linked AIP Studio documents, releases and private sessions."""

from __future__ import annotations

from typing import Protocol, TypedDict

from foundry_lite.application.ports.transaction_context import TransactionContext


class StudioVersionSummary(TypedDict):
    tenant_id: str
    resource_id: str
    revision: int
    kind: str
    name: str
    description: str
    author_id: str
    created_at: str
    note: str
    content_hash: str


class StudioVersion(StudioVersionSummary):
    definition: dict[str, object]
    model_pin: dict[str, object]


class StudioRelease(TypedDict):
    tenant_id: str
    resource_id: str
    version: int
    source_resource_id: str
    source_ref: str
    source_revision: int
    author_id: str
    created_at: str
    note: str


class StudioSession(TypedDict):
    tenant_id: str
    id: str
    actor_user_id: str
    resource_id: str
    resource_ref: str
    source_resource_id: str
    source_revision: int
    release_version: int | None
    origin: str
    status: str
    revision: int
    active_run_id: str | None
    access_hash: str
    created_at: str
    updated_at: str


class StudioEvent(TypedDict):
    tenant_id: str
    session_id: str
    sequence: int
    event_type: str
    run_id: str | None
    created_at: str
    summary: dict[str, object]
    artifact: dict[str, object]


class StudioSignal(TypedDict):
    session_id: str
    actor_user_id: str
    origin: str
    created_at: str
    version: int
    event_type: str
    summary: dict[str, object]


class ThreadPdf(TypedDict):
    """One native PDF processed with the complete page-text processor specification."""

    version_id: str
    version: int
    content_hash: str
    set_id: str
    namespace: str
    set_name: str
    path: str
    committed_at: str
    byte_size: int
    classification: str
    version_envelope: dict[str, object]
    derivative_envelope: dict[str, object]
    derivative_id: str
    pages: int
    characters: int


class ThreadPage(TypedDict):
    """A committed text page read by its tenant, derivative and version."""

    unit_id: str
    version_id: str
    derivative_id: str
    page: int
    text: str
    text_hash: str
    security_envelope: dict[str, object]


class ThreadRow(StudioSession):
    message_count: int


class ThreadSet(TypedDict):
    id: str
    namespace: str
    name: str
    classification: str


class AipStudioRepository(Protocol):
    def thread_sets(
        self, *, transaction: TransactionContext, tenant_id: str, classifications: tuple[str, ...]
    ) -> list[ThreadSet]: ...

    def thread_pdfs(
        self,
        *,
        transaction: TransactionContext,
        tenant_id: str,
        classifications: tuple[str, ...],
        spec_hash: str,
        version_ids: tuple[str, ...],
    ) -> list[ThreadPdf]: ...

    def thread_pages(
        self, *, transaction: TransactionContext, tenant_id: str, derivative_ids: tuple[str, ...], limit: int
    ) -> list[ThreadPage]: ...

    def list_threads(
        self, *, transaction: TransactionContext, tenant_id: str, actor_user_id: str, limit: int = 100
    ) -> list[ThreadRow]: ...

    def session_signals(
        self, *, transaction: TransactionContext, tenant_id: str, resource_id: str, since: str, limit: int
    ) -> list[StudioSignal]: ...

    def draft_creators(
        self, *, transaction: TransactionContext, tenant_id: str, resource_ids: list[str]
    ) -> dict[str, str]: ...

    def insert_version(self, *, transaction: TransactionContext, record: StudioVersion) -> None: ...

    def get_version(
        self, *, transaction: TransactionContext, tenant_id: str, resource_id: str, revision: int | None
    ) -> StudioVersion | None: ...

    def list_versions(
        self,
        *,
        transaction: TransactionContext,
        tenant_id: str,
        resource_id: str,
        before: int | None = None,
        limit: int = 50,
    ) -> list[StudioVersionSummary]: ...

    def publication_ids(
        self, *, transaction: TransactionContext, tenant_id: str, source_resource_id: str
    ) -> list[str]: ...

    def insert_release(self, *, transaction: TransactionContext, record: StudioRelease) -> None: ...

    def get_release(
        self, *, transaction: TransactionContext, tenant_id: str, resource_id: str, version: int | None
    ) -> StudioRelease | None: ...

    def list_releases(
        self, *, transaction: TransactionContext, tenant_id: str, resource_id: str, limit: int = 50
    ) -> list[StudioRelease]: ...

    def save_session(
        self, *, transaction: TransactionContext, record: StudioSession, previous_revision: int | None
    ) -> bool: ...

    def get_session(
        self, *, transaction: TransactionContext, tenant_id: str, actor_user_id: str, session_id: str
    ) -> StudioSession | None: ...

    def list_sessions(
        self, *, transaction: TransactionContext, tenant_id: str, actor_user_id: str, resource_id: str, limit: int = 100
    ) -> list[StudioSession]: ...

    def insert_event(self, *, transaction: TransactionContext, record: StudioEvent) -> None: ...

    def list_events(
        self, *, transaction: TransactionContext, tenant_id: str, session_id: str, through: int
    ) -> list[StudioEvent]: ...
