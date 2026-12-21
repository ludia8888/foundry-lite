"""Exercise identical AipStudioRepository behavior on SQLite and PostgreSQL."""

from foundry_lite.application.ports.aip_studio_repository import (
    AipStudioRepository,
    StudioEvent,
    StudioRelease,
    StudioSession,
    StudioVersion,
)
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.repositories.aip_studio_repository import SqlAlchemyAipStudioRepository
from sqlalchemy import create_engine
from sqlalchemy.engine import Connection, Engine

from tests.contracts.conftest import PostgresFixture, skip_if_no_postgres

TENANT = "tenant-demo"
NOW = "2026-12-21T00:00:00Z"


def _contract(engine: Engine) -> None:
    repo: AipStudioRepository = SqlAlchemyAipStudioRepository(engine)
    draft = StudioVersion(
        tenant_id=TENANT,
        resource_id="draft",
        revision=1,
        kind="agent",
        name="발주",
        description="",
        author_id="alice",
        created_at=NOW,
        note="one",
        definition={"inputs": []},
        model_pin={"alias": "model1"},
        content_hash="test-hash",
    )
    released = StudioRelease(
        tenant_id=TENANT,
        resource_id="published",
        version=1,
        source_resource_id="draft",
        source_ref="ref",
        source_revision=1,
        author_id="alice",
        created_at=NOW,
        note="first release",
    )
    with engine.begin() as conn:
        repo.insert_version(transaction=conn, record=draft)
        repo.insert_release(transaction=conn, record=released)
        repo.insert_version(transaction=conn, record={**draft, "name": "draft two", "revision": 2, "author_id": "bob"})
        assert repo.draft_creators(transaction=conn, tenant_id=TENANT, resource_ids=["draft"]) == {"draft": "alice"}
        assert not repo.draft_creators(transaction=conn, tenant_id="other", resource_ids=["draft"])
        assert not repo.draft_creators(transaction=conn, tenant_id=TENANT, resource_ids=[])
        latest = repo.get_version(transaction=conn, tenant_id=TENANT, resource_id="draft", revision=None)
        assert latest and latest["revision"] == 2
        assert repo.get_version(transaction=conn, tenant_id=TENANT, resource_id="draft", revision=1) == draft
        assert repo.get_version(transaction=conn, tenant_id="other", resource_id="draft", revision=1) is None
        history = repo.list_versions(transaction=conn, tenant_id=TENANT, resource_id="draft", before=2)
        assert len(history) == 1 and history[0]["name"] == "발주" and "definition" not in history[0]
        assert repo.get_release(transaction=conn, tenant_id=TENANT, resource_id="published", version=None) == released
        assert repo.get_release(transaction=conn, tenant_id=TENANT, resource_id="published", version=2) is None
        assert repo.get_release(transaction=conn, tenant_id="other", resource_id="published", version=1) is None
        assert repo.list_releases(transaction=conn, tenant_id=TENANT, resource_id="published") == [released]
    _private_history(repo, engine)


def _signals(repo: AipStudioRepository, conn: Connection) -> None:
    rows = repo.session_signals(transaction=conn, tenant_id=TENANT, resource_id="published", since=NOW, limit=1)
    assert [r["event_type"] for r in rows] == ["created", "running"]
    assert rows[0] == {
        "session_id": "session1",
        "origin": "manager",
        "created_at": NOW,
        "event_type": "created",
        "summary": {},
        "version": 1,
        "actor_user_id": "alice",
    }
    for tenant, resource, since in (
        (TENANT, "draft", NOW),
        ("other", "published", NOW),
        (TENANT, "published", "2099-01-01"),
    ):
        assert not repo.session_signals(transaction=conn, tenant_id=tenant, resource_id=resource, since=since, limit=1)


def _private_history(repo: AipStudioRepository, engine: Engine) -> None:
    first = StudioSession(
        tenant_id=TENANT,
        id="session1",
        actor_user_id="alice",
        resource_id="published",
        resource_ref="a1",
        source_resource_id="draft",
        source_revision=1,
        release_version=1,
        origin="manager",
        status="open",
        revision=1,
        active_run_id=None,
        access_hash="scope-hash",
        created_at=NOW,
        updated_at=NOW,
    )
    active: StudioSession = {**first, "status": "running", "revision": 2, "active_run_id": "run1"}
    event = StudioEvent(
        tenant_id=TENANT,
        session_id="session1",
        sequence=1,
        event_type="created",
        run_id=None,
        created_at=NOW,
        summary={},
        artifact={"ref": "artifact-1"},
    )
    with engine.begin() as conn:
        assert repo.save_session(transaction=conn, record=first, previous_revision=None)
        repo.insert_event(transaction=conn, record=event)
        assert not repo.save_session(transaction=conn, record={**active, "actor_user_id": "bob"}, previous_revision=1)
        assert repo.save_session(transaction=conn, record=active, previous_revision=1)
        assert not repo.save_session(transaction=conn, record=active, previous_revision=1)
        repo.insert_event(transaction=conn, record={**event, "sequence": 2, "event_type": "running", "run_id": "run1"})
        assert (
            repo.get_session(transaction=conn, tenant_id=TENANT, actor_user_id="alice", session_id="session1") == active
        )
        assert repo.list_sessions(
            transaction=conn, tenant_id=TENANT, actor_user_id="alice", resource_id="published"
        ) == [active]
        _signals(repo, conn)
        _threads(repo, conn, first, event)
        for tenant, user in ((TENANT, "bob"), ("other", "alice")):
            assert (
                repo.get_session(transaction=conn, tenant_id=tenant, actor_user_id=user, session_id="session1") is None
            )
            assert not repo.list_sessions(
                transaction=conn, tenant_id=tenant, actor_user_id=user, resource_id="published"
            )
        assert repo.list_events(transaction=conn, tenant_id=TENANT, session_id="session1", through=1) == [event]
        assert repo.list_events(transaction=conn, tenant_id="other", session_id="session1", through=2) == []

        invalid: StudioSession = {**active, "revision": 3}
        assert not repo.save_session(transaction=conn, record=invalid, previous_revision=2)
        cancelled: StudioSession = {**invalid, "status": "cancelled", "active_run_id": None}
        assert repo.save_session(transaction=conn, record=cancelled, previous_revision=2)
        assert not repo.save_session(transaction=conn, record={**first, "revision": 4}, previous_revision=3)


def test_aip_studio_repository_sqlite() -> None:
    engine = create_engine("sqlite:///:memory:", future=True)
    try:
        db.metadata.create_all(engine)
        _contract(engine)
    finally:
        engine.dispose()


@skip_if_no_postgres
def test_aip_studio_repository_postgresql(postgres_fixture: PostgresFixture) -> None:
    _contract(postgres_fixture.engine)


def _threads(repo: AipStudioRepository, conn: Connection, first: StudioSession, event: StudioEvent) -> None:
    thread: StudioSession = {**first, "id": "thread1", "resource_id": "guide:_threads", "origin": "threads"}
    assert not repo.list_threads(transaction=conn, tenant_id=TENANT, actor_user_id="alice")
    assert repo.save_session(transaction=conn, record=thread, previous_revision=None)
    repo.insert_event(transaction=conn, record={**event, "session_id": "thread1", "event_type": "userMessage"})
    actual = repo.list_threads(transaction=conn, tenant_id=TENANT, actor_user_id="alice")
    assert actual == [{**thread, "message_count": 1}]
    assert not repo.list_threads(transaction=conn, tenant_id="other", actor_user_id="alice")
    assert not repo.list_threads(transaction=conn, tenant_id=TENANT, actor_user_id="bob")
    assert not repo.thread_sets(transaction=conn, tenant_id=TENANT, classifications=("internal",))
    assert not repo.thread_pages(transaction=conn, tenant_id=TENANT, derivative_ids=("none",), limit=50)
    assert not repo.thread_pdfs(
        transaction=conn, tenant_id=TENANT, classifications=("public",), spec_hash="unknown", version_ids=()
    )
    assert repo.save_session(
        transaction=conn, record={**thread, "revision": 2, "status": "deleted"}, previous_revision=1
    )
    assert not repo.list_threads(transaction=conn, tenant_id=TENANT, actor_user_id="alice")
    assert not repo.save_session(transaction=conn, record={**thread, "revision": 3}, previous_revision=2)
