"""Exercise Workshop revision checks, private layouts and transaction rollback on both engines."""

from __future__ import annotations

import pytest
from foundry_lite.application.ports.workshop_repository import (
    WorkshopModule,
    WorkshopRepository,
    WorkshopVersion,
)
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.repositories.workshop_repository import SqlAlchemyWorkshopRepository
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine

from tests.contracts.conftest import PostgresFixture, skip_if_no_postgres

TENANT = "tenant-demo"
TIME = "2026-01-01T12:00:00Z"
RESOURCE = "r-workshop"


def _check_contract(engine: Engine) -> None:
    repo: WorkshopRepository = SqlAlchemyWorkshopRepository(engine)
    first = WorkshopModule(
        tenant_id=TENANT,
        resource_id=RESOURCE,
        revision=1,
        head_version=1,
        published_version=None,
        auto_publish_enabled=False,
        should_prompt_description=True,
        updated_at=TIME,
    )
    release: WorkshopModule = {**first, "revision": 2, "head_version": 2, "published_version": 1}
    v1 = WorkshopVersion(
        tenant_id=TENANT,
        resource_id=RESOURCE,
        version=1,
        schema_version=5,
        definition={"name": "주문"},
        description="",
        editor_user_id="alice",
        restored_from=None,
        created_at=TIME,
    )
    with engine.begin() as conn:
        assert repo.store_module(transaction=conn, previous_revision=None, record=first)
        repo.insert_version(transaction=conn, record=v1)
        assert repo.get_module(transaction=conn, tenant_id=TENANT, resource_id=RESOURCE) == first
        assert repo.get_module(transaction=conn, tenant_id="other", resource_id=RESOURCE) is None
        assert repo.get_version(transaction=conn, tenant_id="other", resource_id=RESOURCE, version=1) is None
        assert not repo.store_module(transaction=conn, previous_revision=0, record=release)
        assert repo.store_module(transaction=conn, previous_revision=1, record=release)
        repo.insert_version(transaction=conn, record={**v1, "version": 2, "restored_from": 1})
    _published_only(repo, engine)
    _summaries(repo, engine)
    with pytest.raises(RuntimeError, match="rollback"), engine.begin() as conn:
        assert repo.store_module(transaction=conn, previous_revision=2, record={**release, "revision": 3})
        assert repo.update_description(
            transaction=conn, tenant_id=TENANT, resource_id=RESOURCE, version=1, description="reverted"
        )
        raise RuntimeError("rollback")
    with engine.begin() as conn:
        assert repo.get_module(transaction=conn, tenant_id=TENANT, resource_id=RESOURCE) == release
        assert repo.get_version(transaction=conn, tenant_id=TENANT, resource_id=RESOURCE, version=1) == v1


def _published_only(repo: WorkshopRepository, engine: Engine) -> None:
    with engine.begin() as conn:
        conn.execute(
            db.resources.insert().values(
                id=RESOURCE,
                rid="ri.test.workshop",
                tenant_id=TENANT,
                project_id="a",
                resource_type="workshop_app",
                source_surface="workshop",
                source_ref="hello",
                status="active",
                display_name="Orders",
                metadata={"kind": "foundry-lite.workshop.app-definition"},
                created_at=TIME,
                updated_at=TIME,
            )
        )
        for tenant, ids in (("other", ["a"]), (TENANT, ["b"]), (TENANT, [])):
            assert not list(repo.published_modules(transaction=conn, tenant_id=tenant, project_ids=ids))
        assert list(repo.published_modules(transaction=conn, tenant_id=TENANT, project_ids=["a"])) == [
            {"source_ref": "hello", "display_name": "Orders", "version": 1, "definition": {"name": "주문"}}
        ]
        conn.execute(db.resources.update().where(db.resources.c.id == RESOURCE).values(status="trashed"))
        assert not list(repo.published_modules(transaction=conn, tenant_id=TENANT, project_ids=["a"]))


def _summaries(repo: WorkshopRepository, engine: Engine) -> None:
    with engine.begin() as conn:
        assert not repo.update_description(
            transaction=conn, tenant_id="other", resource_id=RESOURCE, version=2, description="not permitted"
        )
        assert repo.update_description(
            transaction=conn, tenant_id=TENANT, resource_id=RESOURCE, version=2, description="버전 복구"
        )
        top = repo.list_versions(transaction=conn, tenant_id=TENANT, resource_id=RESOURCE, before=None, limit=1)
        assert len(top) == 1
        assert top[0]["version"] == 2 and top[0]["description"] == "버전 복구"
        assert top[0]["restored_from"] == 1 and "definition" not in top[0]
        page = repo.list_versions(transaction=conn, tenant_id=TENANT, resource_id=RESOURCE, before=2, limit=10)
        assert [r["version"] for r in page] == [1]
        assert not repo.list_versions(transaction=conn, tenant_id="other", resource_id=RESOURCE, before=None, limit=10)
        assert not repo.list_versions(transaction=conn, tenant_id=TENANT, resource_id="other", before=None, limit=10)


def test_workshop_repository_sqlite() -> None:
    engine = create_engine("sqlite:///:memory:", future=True)
    try:
        db.metadata.create_all(engine)
        _check_contract(engine)
    finally:
        engine.dispose()


@skip_if_no_postgres
def test_workshop_repository_postgresql(postgres_fixture: PostgresFixture) -> None:
    _check_contract(postgres_fixture.engine)
