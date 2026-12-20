"""Competing Workshop saves exercise the catalog lock order on live PostgreSQL."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
from uuid import uuid4

from foundry_lite.application.foundry import FoundryLite
from foundry_lite.application.services.workshop_definitions import Payload, SaveLayout, WorkshopChange
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.local_runtime import create_local_core_dependencies
from foundry_lite.security.tenant_context import tenant_context
from sqlalchemy import event, select

from tests.contracts.conftest import PostgresFixture, skip_if_no_postgres
from tests.contracts.test_postgres_rls_contract import _grant_rls_role, _rls_forced, _set_rls_test_role, _visible_values

REF = "order-inspection"
ACTOR = RequestContext(actor_user_id="alice", roles=("data_engineer",))


def _save(runtime: FoundryLite, key: str, revision: int) -> Payload:
    page = {"id": "orders", "name": key, "sections": [{"id": "main", "widgets": []}]}
    command = SaveLayout({"name": key, "pages": [page], "page": page}, should_publish=revision > 0)
    return runtime.workshop.change_version(WorkshopChange(REF, revision, command), idempotency_key=key, ctx=ACTOR)


def _race(runtime: FoundryLite, keys: list[str], revision: int) -> list[Payload]:
    barrier = Barrier(len(keys), timeout=15)

    def execute(key: str) -> Payload:
        with tenant_context(ACTOR.tenant_id):
            barrier.wait()
            try:
                if key == "catalog":
                    return runtime.resources.register_resource(
                        resource_type="workshop_app",
                        display_name="Bypass",
                        source_surface="workshop",
                        source_ref=REF,
                        idempotency_key=key,
                        metadata={"kind": "foundry-lite.workshop.app-definition"},
                        ctx=ACTOR,
                    )
                return _save(runtime, key, revision)
            except ConflictDetected as error:
                return {"conflict": str(error)}

    with ThreadPoolExecutor(max_workers=len(keys)) as workers:
        return list(workers.map(execute, keys))


@skip_if_no_postgres
def test_racing_saves_and_catalog_updates_respect_revision_and_tenant(
    postgres_fixture: PostgresFixture, tmp_path: Path
) -> None:
    engine = postgres_fixture.engine
    role = f"workshop_rls_{uuid4().hex}"
    _grant_rls_role(engine, role)
    runtime = FoundryLite(
        dependencies=create_local_core_dependencies(
            db_url=engine.url.render_as_string(hide_password=False),
            storage_root=tmp_path / "workshop",
        )
    )
    event.listen(runtime.engine, "begin", _set_rls_test_role(role))
    try:
        pending = _race(runtime, ["first", "first", "first"], 0)
        assert pending[0] == pending[1] == pending[2]
        assert pending[0]["headVersion"] == 1 and pending[0]["publishedVersion"] is None
        a, b, legacy = _race(runtime, ["alice-left", "alice-right", "catalog"], 1)
        assert "Workshop versions" in str(legacy["conflict"])
        assert sum("conflict" in result for result in (a, b)) == 1
        assert (a if "conflict" not in a else b)["revision"] == 2
        with tenant_context(ACTOR.tenant_id):
            view = runtime.workshop.get_module(REF, ctx=ACTOR)
            assert view["headVersion"] == view["publishedVersion"] == 2
            assert view["definition"] == runtime.workshop.get_module(REF, ctx=ACTOR, use_published=True)["definition"]
    finally:
        runtime.close()
    for table in (db.workshop_modules, db.workshop_versions):
        assert _rls_forced(engine, table.name)
        assert not _visible_values(engine, role, "tenant-other", table.c.resource_id)
    assert _visible_values(engine, role, ACTOR.tenant_id, db.workshop_versions.c.version) == ["1", "2"]
    with engine.begin() as conn:
        for log in (db.audit_events, db.outbox_events):
            rows = conn.execute(select(log.c.event_type).where(log.c.event_type.like("workshop.%"))).scalars()
            assert sorted(rows) == ["workshop.save", "workshop.save_and_publish"]
