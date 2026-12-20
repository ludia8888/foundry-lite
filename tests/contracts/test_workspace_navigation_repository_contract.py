"""Verify the personal navigation repository contract on SQLite and PostgreSQL."""

import pytest
from foundry_lite.application.ports.workspace_navigation_repository import NavigationRow, WorkspaceNavigationRepository
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.repositories.workspace_navigation_repository import (
    SqlAlchemyWorkspaceNavigationRepository,
)
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine

from tests.contracts.conftest import PostgresFixture, skip_if_no_postgres


def _check_contract(engine: Engine) -> None:
    repo: WorkspaceNavigationRepository = SqlAlchemyWorkspaceNavigationRepository(engine)
    row = NavigationRow(
        tenant_id="tenant-demo",
        actor_user_id="nav-editor",
        version=1,
        app_ids=["objects", "sql-studio"],
        object_refs=[{"objectType": "Order", "objectId": "a/b"}],
        updated_at="t1",
    )
    with engine.begin() as conn:
        repo.lock_change(transaction=conn, tenant_id=row["tenant_id"], operation="create", target=row["actor_user_id"])
        assert repo.put_preferences(transaction=conn, record=row, expected_version=0)
        assert repo.preferences(transaction=conn, tenant_id="other", actor_user_id="nav-editor") is None
        assert repo.preferences(transaction=conn, tenant_id="tenant-demo", actor_user_id="other") is None
        assert not repo.put_preferences(transaction=conn, record={**row, "version": 10}, expected_version=4)
    with pytest.raises(RuntimeError, match="rollback"), engine.begin() as conn:
        assert repo.put_preferences(transaction=conn, record={**row, "version": 2, "app_ids": []}, expected_version=1)
        raise RuntimeError("rollback")
    with engine.begin() as conn:
        assert repo.preferences(transaction=conn, tenant_id="tenant-demo", actor_user_id="nav-editor") == row


def test_workspace_navigation_repository_sqlite() -> None:
    engine = create_engine("sqlite:///:memory:", future=True)
    try:
        db.metadata.create_all(engine)
        _check_contract(engine)
    finally:
        engine.dispose()


@skip_if_no_postgres
def test_workspace_navigation_repository_postgresql(postgres_fixture: PostgresFixture) -> None:
    _check_contract(postgres_fixture.engine)
