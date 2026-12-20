"""Live PostgreSQL races and tenant policy checks for private shortcuts."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
from uuid import uuid4

from foundry_lite.application.foundry import FoundryLite
from foundry_lite.application.services.workspace_navigation import ShortcutChange
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.local_runtime import create_local_core_dependencies
from foundry_lite.security.tenant_context import tenant_context
from sqlalchemy import event, select

from tests.contracts.conftest import PostgresFixture, skip_if_no_postgres
from tests.contracts.test_postgres_rls_contract import _grant_rls_role, _rls_forced, _set_rls_test_role, _visible_values

ACTOR = RequestContext(actor_user_id="shortcuts-user", roles=("viewer",))


def _race(runtime: FoundryLite, keys: list[str], version: int) -> list[int]:
    barrier = Barrier(len(keys), timeout=20)

    def execute(key: str) -> int:
        with tenant_context(ACTOR.tenant_id):
            barrier.wait()
            try:
                change = ShortcutChange("apps", version, ("objects",) if key == "first" else ("workshop",))
                return runtime.workspace_navigation.save_shortcuts(change, ctx=ACTOR, idempotency_key=key)["version"]
            except ConflictDetected:
                return -1

    with ThreadPoolExecutor(max_workers=len(keys)) as pool:
        return list(pool.map(execute, keys))


@skip_if_no_postgres
def test_private_shortcut_receipts_race_and_tenant_profiles(postgres_fixture: PostgresFixture, tmp_path: Path) -> None:
    engine = postgres_fixture.engine
    role = f"nav_rls_{uuid4().hex}"
    _grant_rls_role(engine, role)
    runtime = FoundryLite(
        dependencies=create_local_core_dependencies(
            db_url=engine.url.render_as_string(hide_password=False),
            storage_root=tmp_path / "nav",
        )
    )
    event.listen(runtime.engine, "begin", _set_rls_test_role(role))
    try:
        assert _race(runtime, ["first"] * 3, 0) == [1, 1, 1]
        assert sorted(_race(runtime, ["edit-left", "edit-right"], 1)) == [-1, 2]
        with tenant_context(ACTOR.tenant_id):
            assert runtime.workspace_navigation.get_shortcuts(ctx=ACTOR)["appIds"] == ["workshop"]
    finally:
        runtime.close()
    table = db.workspace_navigation
    assert _rls_forced(engine, table.name)
    assert not _visible_values(engine, role, "tenant-other", table.c.actor_user_id)
    assert ACTOR.actor_user_id in _visible_values(engine, role, ACTOR.tenant_id, table.c.actor_user_id)
    with engine.begin() as conn:
        for log in (db.audit_events, db.outbox_events):
            rows = conn.execute(
                select(log.c.event_type).where(log.c.event_type == "workspace.shortcuts.apps")
            ).scalars()
            assert len(list(rows)) == 2
