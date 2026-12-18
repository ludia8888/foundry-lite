"""Exercise the same personal/project boundaries, CAS and rollback on both storage engines."""

from __future__ import annotations

import pytest
from foundry_lite.application.ports.exploration_repository import (
    ExplorationDocument,
    ExplorationRepository,
    ExplorationRow,
    ExplorationVersion,
)
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.repositories.exploration_repository import SqlAlchemyExplorationRepository
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine

from tests.contracts.conftest import PostgresFixture, skip_if_no_postgres

TENANT = "tenant-demo"
TIME = "2026-12-18T09:00:01Z"
DOC = ExplorationDocument(description="Saved customers", layout=None, objectIds=["C-100"])


def _check_contract(engine: Engine) -> None:
    repo: ExplorationRepository = SqlAlchemyExplorationRepository(engine)
    personal = ExplorationRow(
        id="e1",
        tenant_id=TENANT,
        owner_user_id="alice",
        display_name="personal",
        resource_rid=None,
        kind="list",
        object_type="Customer",
        head=1,
        created_at=TIME,
        updated_at=TIME,
    )
    shared: ExplorationRow = {**personal, "id": "e2", "resource_rid": "rid2", "display_name": "team"}
    version = ExplorationVersion(
        tenant_id=TENANT,
        exploration_id="e1",
        version=1,
        author_user_id="alice",
        restored_from=None,
        document=DOC,
        created_at=TIME,
    )
    with engine.begin() as conn:
        repo.lock_write(transaction=conn, tenant_id=TENANT, key="create", exploration_id=None)
        repo.insert_exploration(transaction=conn, record=personal)
        repo.insert_exploration(transaction=conn, record=shared)
        repo.insert_version(transaction=conn, record=version)
        assert repo.exploration_by_id(transaction=conn, tenant_id=TENANT, exploration_id="e1") == personal
        assert repo.exploration_by_id(transaction=conn, tenant_id="other", exploration_id="e1") is None
        assert repo.list_explorations(
            transaction=conn, tenant_id=TENANT, actor_user_id="alice", resource_rids=[], limit=10
        ) == [personal]
        assert repo.list_explorations(
            transaction=conn, tenant_id=TENANT, actor_user_id="bob", resource_rids=["rid2"], limit=10
        ) == [shared]
        assert (
            repo.list_explorations(
                transaction=conn, tenant_id="other", actor_user_id="alice", resource_rids=["rid2"], limit=10
            )
            == []
        )
    with engine.begin() as conn:
        repo.lock_write(transaction=conn, tenant_id=TENANT, key="next", exploration_id="e1")
        assert not repo.advance_exploration(
            transaction=conn, tenant_id="other", exploration_id="e1", expected_version=1, now=TIME
        )
        assert repo.advance_exploration(
            transaction=conn, tenant_id=TENANT, exploration_id="e1", expected_version=1, now=TIME
        )
        assert not repo.advance_exploration(
            transaction=conn, tenant_id=TENANT, exploration_id="e1", expected_version=1, now=TIME
        )
        repo.insert_version(transaction=conn, record={**version, "version": 2, "restored_from": 1})
        assert repo.exploration_version(transaction=conn, tenant_id=TENANT, exploration_id="e1", version=1) == version
        assert repo.exploration_version(transaction=conn, tenant_id="other", exploration_id="e1", version=1) is None
        recent = repo.list_revisions(transaction=conn, tenant_id=TENANT, exploration_id="e1", before=3, limit=1)
        assert recent == [{"version": 2, "author_user_id": "alice", "restored_from": 1, "created_at": TIME}]
        assert [
            r["version"]
            for r in repo.list_revisions(transaction=conn, tenant_id=TENANT, exploration_id="e1", before=2, limit=3)
        ] == [1]
        assert repo.set_favorite(
            transaction=conn, tenant_id=TENANT, actor_user_id="alice", exploration_id="e1", is_active=True, now=TIME
        )
        assert not repo.set_favorite(
            transaction=conn, tenant_id=TENANT, actor_user_id="alice", exploration_id="e1", is_active=True, now=TIME
        )
        assert repo.favorite_ids(transaction=conn, tenant_id=TENANT, actor_user_id="alice") == {"e1"}
        assert repo.favorite_ids(transaction=conn, tenant_id=TENANT, actor_user_id="bob") == set()
        assert repo.favorite_ids(transaction=conn, tenant_id="other", actor_user_id="alice") == set()
        for tenant, actor in [("other", "alice"), (TENANT, "bob")]:
            assert not repo.set_favorite(
                transaction=conn, tenant_id=tenant, actor_user_id=actor, exploration_id="e1", is_active=False, now=TIME
            )
        assert repo.favorite_ids(transaction=conn, tenant_id=TENANT, actor_user_id="alice") == {"e1"}
    with pytest.raises(RuntimeError, match="rollback"), engine.begin() as conn:
        assert repo.set_favorite(
            transaction=conn, tenant_id=TENANT, actor_user_id="alice", exploration_id="e1", is_active=False, now=TIME
        )
        assert repo.advance_exploration(
            transaction=conn, tenant_id=TENANT, exploration_id="e1", expected_version=2, now=TIME
        )
        raise RuntimeError("rollback")
    with engine.begin() as conn:
        row = repo.exploration_by_id(transaction=conn, tenant_id=TENANT, exploration_id="e1")
        assert row and row["head"] == 2
        assert repo.favorite_ids(transaction=conn, tenant_id=TENANT, actor_user_id="alice") == {"e1"}
        assert repo.set_favorite(
            transaction=conn, tenant_id=TENANT, actor_user_id="alice", exploration_id="e1", is_active=False, now=TIME
        )
        assert repo.favorite_ids(transaction=conn, tenant_id=TENANT, actor_user_id="alice") == set()


def test_exploration_repository_sqlite() -> None:
    engine = create_engine("sqlite:///:memory:", future=True)
    try:
        db.metadata.create_all(engine)
        _check_contract(engine)
    finally:
        engine.dispose()


@skip_if_no_postgres
def test_exploration_repository_postgresql(postgres_fixture: PostgresFixture) -> None:
    _check_contract(postgres_fixture.engine)
