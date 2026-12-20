"""Check private settings and group storage on SQLite and PostgreSQL."""

from __future__ import annotations

import pytest
from foundry_lite.application.ports.ontology_discovery_repository import (
    DiscoveryRow,
    OntologyDiscoveryRepository,
    TypeGroupRow,
)
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.repositories.ontology_discovery_repository import SqlAlchemyOntologyDiscoveryRepository
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine

from tests.contracts.conftest import PostgresFixture, skip_if_no_postgres

TENANT = "tenant-demo"
TIME = "2026-12-18T10:02:00Z"


def _check_contract(engine: Engine) -> None:
    repo: OntologyDiscoveryRepository = SqlAlchemyOntologyDiscoveryRepository(engine)
    preferences = DiscoveryRow(
        tenant_id=TENANT,
        actor_user_id="alice",
        version=1,
        favorite_objects=["Order"],
        favorite_groups=["group1"],
        recent_objects=["Order", "Customer"],
        sections=["recent", "favorites"],
        items_per_section=3,
        updated_at=TIME,
    )
    group = TypeGroupRow(
        id="group1",
        tenant_id=TENANT,
        project_id="project1",
        version=1,
        display_name="Business",
        name_key="business",
        description="Examples",
        object_types=["Order"],
        created_at=TIME,
        updated_at=TIME,
    )
    with engine.begin() as conn:
        repo.lock_discovery_write(transaction=conn, tenant_id=TENANT, operation="a", target="home/alice")
        assert repo.put_preferences(transaction=conn, record=preferences, expected_version=0)
        assert repo.preferences(transaction=conn, tenant_id=TENANT, actor_user_id="alice") == preferences
        assert repo.preferences(transaction=conn, tenant_id=TENANT, actor_user_id="bob") is None
        assert repo.preferences(transaction=conn, tenant_id="another", actor_user_id="alice") is None
        assert not repo.put_preferences(transaction=conn, record=preferences, expected_version=2)
        assert repo.put_preferences(transaction=conn, record={**preferences, "version": 2}, expected_version=1)
        assert repo.put_type_group(transaction=conn, record=group, expected_version=0)
        assert repo.type_group(transaction=conn, tenant_id="other", group_id="group1") is None
        assert repo.type_group(transaction=conn, tenant_id=TENANT, group_id="group1") == group
        assert repo.list_type_groups(transaction=conn, tenant_id=TENANT, project_ids=["project1"]) == [group]
        assert repo.list_type_groups(transaction=conn, tenant_id=TENANT, project_ids=[]) == []
        assert repo.list_type_groups(transaction=conn, tenant_id="other", project_ids=["project1"]) == []
        assert repo.list_type_groups(transaction=conn, tenant_id=TENANT, project_ids=["project2"]) == []
        assert not repo.put_type_group(transaction=conn, record={**group, "project_id": "other"}, expected_version=1)
        assert not repo.put_type_group(transaction=conn, record=group, expected_version=9)
    with pytest.raises(RuntimeError, match="abort"):
        with engine.begin() as conn:
            assert repo.put_type_group(transaction=conn, record={**group, "version": 2}, expected_version=1)
            raise RuntimeError("abort")
    with engine.begin() as conn:
        assert repo.type_group(transaction=conn, tenant_id=TENANT, group_id="group1") == group


def test_ontology_discovery_repository_sqlite() -> None:
    engine = create_engine("sqlite:///:memory:", future=True)
    try:
        db.metadata.create_all(engine)
        _check_contract(engine)
    finally:
        engine.dispose()


@skip_if_no_postgres
def test_ontology_discovery_repository_postgresql(postgres_fixture: PostgresFixture) -> None:
    _check_contract(postgres_fixture.engine)
