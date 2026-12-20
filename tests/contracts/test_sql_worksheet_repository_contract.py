"""Exercise the same personal/project boundaries, CAS and rollback on both storage engines."""

from __future__ import annotations

import pytest
from foundry_lite.application.ports.sql_worksheet_repository import (
    SqlWorksheetRepository,
    WorksheetDocument,
    WorksheetDraftRow,
    WorksheetRow,
    WorksheetVersionRow,
)
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.repositories.sql_worksheet_repository import SqlAlchemySqlWorksheetRepository
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine

from tests.contracts.conftest import PostgresFixture, skip_if_no_postgres

TENANT = "tenant-demo"
TIME = "2026-12-18T09:00:01Z"
DOC = WorksheetDocument(sql="select 1", sampleRows=100, limit=25, versions={"test.input": "v1"})


def _check_contract(engine: Engine) -> None:
    repo: SqlWorksheetRepository = SqlAlchemySqlWorksheetRepository(engine)
    sheet = WorksheetRow(
        id="ws1",
        tenant_id=TENANT,
        owner_user_id="alice",
        display_name="personal",
        resource_rid=None,
        head=1,
        created_at=TIME,
        updated_at=TIME,
    )
    shared: WorksheetRow = {**sheet, "id": "ws2", "resource_rid": "rid2", "display_name": "team"}
    version = WorksheetVersionRow(
        tenant_id=TENANT,
        worksheet_id="ws1",
        version=1,
        author_user_id="alice",
        restored_from=None,
        document=DOC,
        created_at=TIME,
    )
    draft = WorksheetDraftRow(
        tenant_id=TENANT,
        worksheet_id="ws1",
        actor_user_id="alice",
        revision="r1",
        base_version=1,
        document=DOC,
        updated_at=TIME,
    )
    with engine.begin() as conn:
        repo.lock_write(transaction=conn, tenant_id=TENANT, key="create", worksheet_id=None)
        repo.insert_worksheet(transaction=conn, record=sheet)
        repo.insert_worksheet(transaction=conn, record=shared)
        repo.insert_version(transaction=conn, record=version)
        assert repo.worksheet_by_id(transaction=conn, tenant_id=TENANT, worksheet_id="ws1") == sheet
        assert repo.worksheet_by_id(transaction=conn, tenant_id="other", worksheet_id="ws1") is None
        assert repo.list_worksheets(
            transaction=conn, tenant_id=TENANT, actor_user_id="alice", resource_rids=[], limit=10
        ) == [sheet]
        assert repo.list_worksheets(
            transaction=conn, tenant_id=TENANT, actor_user_id="bob", resource_rids=["rid2"], limit=10
        ) == [shared]
        assert (
            repo.list_worksheets(
                transaction=conn, tenant_id="other", actor_user_id="alice", resource_rids=["rid2"], limit=10
            )
            == []
        )
    with engine.begin() as conn:
        repo.lock_write(transaction=conn, tenant_id=TENANT, key="next", worksheet_id="ws1")
        assert not repo.advance_worksheet(
            transaction=conn, tenant_id="other", worksheet_id="ws1", expected_version=1, now=TIME
        )
        assert repo.advance_worksheet(
            transaction=conn, tenant_id=TENANT, worksheet_id="ws1", expected_version=1, now=TIME
        )
        assert not repo.advance_worksheet(
            transaction=conn, tenant_id=TENANT, worksheet_id="ws1", expected_version=1, now=TIME
        )
        repo.insert_version(transaction=conn, record={**version, "version": 2, "restored_from": 1})
        assert repo.worksheet_version(transaction=conn, tenant_id=TENANT, worksheet_id="ws1", version=1) == version
        assert repo.worksheet_version(transaction=conn, tenant_id="other", worksheet_id="ws1", version=1) is None
        recent = repo.list_revisions(transaction=conn, tenant_id=TENANT, worksheet_id="ws1", before=3, limit=1)
        assert recent == [{"version": 2, "author_user_id": "alice", "restored_from": 1, "created_at": TIME}]
        assert [
            r["version"]
            for r in repo.list_revisions(transaction=conn, tenant_id=TENANT, worksheet_id="ws1", before=2, limit=3)
        ] == [1]
        assert repo.put_draft(transaction=conn, record=draft, expected_revision=None)
        assert repo.user_draft(transaction=conn, tenant_id=TENANT, worksheet_id="ws1", actor_user_id="bob") is None
        assert not repo.put_draft(transaction=conn, record={**draft, "revision": "r2"}, expected_revision="wrong")
        assert not repo.remove_draft(
            transaction=conn, tenant_id=TENANT, worksheet_id="ws1", actor_user_id="alice", expected_revision="r2"
        )
        assert repo.user_draft(transaction=conn, tenant_id=TENANT, worksheet_id="ws1", actor_user_id="alice") == draft
        assert repo.put_draft(transaction=conn, record={**draft, "revision": "r2"}, expected_revision="r1")
    with pytest.raises(RuntimeError, match="rollback"), engine.begin() as conn:
        assert repo.remove_draft(
            transaction=conn, tenant_id=TENANT, worksheet_id="ws1", actor_user_id="alice", expected_revision="r2"
        )
        raise RuntimeError("rollback")
    with engine.begin() as conn:
        assert repo.user_draft(transaction=conn, tenant_id=TENANT, worksheet_id="ws1", actor_user_id="alice") == {
            **draft,
            "revision": "r2",
        }
        assert repo.remove_draft(
            transaction=conn, tenant_id=TENANT, worksheet_id="ws1", actor_user_id="alice", expected_revision="r2"
        )
        assert repo.user_draft(transaction=conn, tenant_id=TENANT, worksheet_id="ws1", actor_user_id="alice") is None


def test_sql_worksheet_repository_sqlite() -> None:
    engine = create_engine("sqlite:///:memory:", future=True)
    try:
        db.metadata.create_all(engine)
        _check_contract(engine)
    finally:
        engine.dispose()


@skip_if_no_postgres
def test_sql_worksheet_repository_postgresql(postgres_fixture: PostgresFixture) -> None:
    _check_contract(postgres_fixture.engine)
