"""Alembic migrations must reproduce the SQLAlchemy metadata schema.

Production upgrades run `alembic upgrade head` rather than create_all, so the
migration chain and the in-code schema must never drift: applying all migrations
to an empty database must yield exactly the tables and columns that
`schema.metadata` declares. When `schema.py` changes, a migration must change too
or this fails — the runtime guard companion to the schema-revision fingerprint.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from foundry_lite.infrastructure import schema as db
from sqlalchemy import MetaData, Table, create_engine, inspect, text

_REPO_ROOT = Path(__file__).resolve().parents[2]


def _upgrade_fresh_db(database_url: str) -> None:
    command.upgrade(_migration_config(database_url), "head")


def _migration_config(database_url: str) -> Config:
    config = Config(str(_REPO_ROOT / "alembic.ini"))
    config.set_main_option("script_location", str(_REPO_ROOT / "migrations"))
    config.set_main_option("sqlalchemy.url", database_url)
    return config


def _script_head() -> str:
    config = Config(str(_REPO_ROOT / "alembic.ini"))
    config.set_main_option("script_location", str(_REPO_ROOT / "migrations"))
    return ScriptDirectory.from_config(config).get_current_head() or ""


def test_migrations_to_head_match_metadata_tables_and_columns(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    database_url = f"sqlite:///{tmp_path / 'migrated.db'}"
    monkeypatch.setenv("FOUNDRY_LITE_DB_URL", database_url)

    _upgrade_fresh_db(database_url)

    inspector = inspect(create_engine(database_url))
    migrated_tables = set(inspector.get_table_names()) - {"alembic_version"}
    assert migrated_tables == set(db.metadata.tables)

    for table_name, table in db.metadata.tables.items():
        migrated_columns = {column["name"] for column in inspector.get_columns(table_name)}
        expected_columns = {column.name for column in table.columns}
        assert migrated_columns == expected_columns, f"column drift in {table_name}"


def test_pipeline_v2_migration_matches_declared_execution_indexes(tmp_path: Path) -> None:
    database_url = f"sqlite:///{tmp_path / 'pipeline-v2-indexes.db'}"

    _upgrade_fresh_db(database_url)

    inspector = inspect(create_engine(database_url))
    for table_name in (
        "pipeline_node_runs",
        "pipeline_run_artifacts",
        "pipeline_preview_runs",
    ):
        declared = {index.name for index in db.metadata.tables[table_name].indexes}
        migrated = {str(index["name"]) for index in inspector.get_indexes(table_name)}
        assert migrated == declared, f"index drift in {table_name}"


def test_pipeline_v2_migration_backfills_existing_schedule_runtime_state(tmp_path: Path) -> None:
    database_url = f"sqlite:///{tmp_path / 'pipeline-v2-schedule-upgrade.db'}"
    config = _migration_config(database_url)
    command.upgrade(config, "f0a2c4e6b8d0")
    engine = create_engine(database_url)
    with engine.begin() as connection:
        legacy_schedules = Table("pipeline_schedules", MetaData(), autoload_with=connection)
        connection.execute(
            legacy_schedules.insert(),
            [
                {
                    "id": "active-schedule",
                    "tenant_id": "tenant-a",
                    "pipeline_id": "pipeline-a",
                    "version_id": "version-a",
                    "schedule": {"type": "interval", "intervalMinutes": 15, "timezone": "Asia/Seoul"},
                    "enabled": True,
                    "updated_by": "user-a",
                    "updated_at": "2026-07-15T01:02:03Z",
                    "last_tick_at": None,
                },
                {
                    "id": "disabled-schedule",
                    "tenant_id": "tenant-a",
                    "pipeline_id": "pipeline-b",
                    "version_id": "version-b",
                    "schedule": {"cronExpression": "0 * * * *"},
                    "enabled": False,
                    "updated_by": "user-a",
                    "updated_at": "2026-07-15T02:03:04Z",
                    "last_tick_at": None,
                },
                {
                    "id": "manual-schedule",
                    "tenant_id": "tenant-a",
                    "pipeline_id": "pipeline-c",
                    "version_id": "version-c",
                    "schedule": {"kind": "manual"},
                    "enabled": True,
                    "updated_by": "user-a",
                    "updated_at": "2026-07-15T03:04:05Z",
                    "last_tick_at": None,
                },
            ],
        )

    upgrade_started_at = datetime.now(UTC).replace(microsecond=0)
    command.upgrade(config, "head")
    upgrade_finished_at = datetime.now(UTC).replace(microsecond=0)

    with engine.connect() as connection:
        rows = {
            row.id: row
            for row in connection.execute(
                text(
                    """
                    select id, trigger_type, timezone, next_due_at, runtime_config_updated_at,
                           status, paused_reason, updated_at
                    from pipeline_schedules
                    order by id
                    """
                )
            )
        }
    assert rows["active-schedule"].trigger_type == "interval"
    assert rows["active-schedule"].timezone == "Asia/Seoul"
    assert rows["active-schedule"].runtime_config_updated_at is None
    active_next_due_at = datetime.fromisoformat(rows["active-schedule"].next_due_at.replace("Z", "+00:00"))
    assert upgrade_started_at <= active_next_due_at <= upgrade_finished_at + timedelta(seconds=1)
    assert rows["active-schedule"].status == "active"
    assert rows["disabled-schedule"].trigger_type == "cron"
    assert rows["disabled-schedule"].timezone == "UTC"
    assert rows["disabled-schedule"].runtime_config_updated_at is None
    assert rows["disabled-schedule"].next_due_at is None
    assert rows["disabled-schedule"].status == "paused"
    assert rows["disabled-schedule"].paused_reason == "disabled_before_pipeline_v2_upgrade"
    assert rows["manual-schedule"].trigger_type == "manual"
    assert rows["manual-schedule"].runtime_config_updated_at is None
    assert rows["manual-schedule"].status == "active"


def test_semantic_row_cache_migration_keeps_tenant_key_uniqueness(tmp_path: Path) -> None:
    database_url = f"sqlite:///{tmp_path / 'pipeline-semantic-cache.db'}"

    _upgrade_fresh_db(database_url)

    inspector = inspect(create_engine(database_url))
    constraints = inspector.get_unique_constraints("pipeline_semantic_row_cache")
    names = {str(constraint["name"]) for constraint in constraints}
    assert names == {"uq_pipeline_semantic_row_cache_key"}


def test_create_all_bootstrap_stamps_head_and_stays_migration_compatible(tmp_path: Path) -> None:
    """A create_all-bootstrapped database must join the Alembic lineage: it is stamped at
    head so a later `alembic upgrade head` is a no-op instead of failing with 'table already
    exists'. This pins the fix for create_all vs. Alembic drift."""
    database_url = f"sqlite:///{tmp_path / 'bootstrapped.db'}"
    engine = create_engine(database_url)

    db.create_database(engine)

    inspector = inspect(engine)
    assert inspector.has_table("alembic_version")
    with engine.connect() as connection:
        stamped = connection.execute(text("select version_num from alembic_version")).scalar()
    assert stamped == _script_head()

    # Must not raise "table already exists"; the DB is already at head.
    _upgrade_fresh_db(database_url)


def test_dev_startup_does_not_preempt_pending_migrations(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'pending.db'}"
    config = _migration_config(url)
    command.upgrade(config, "b8d632ea045c")
    engine = create_engine(url)
    with pytest.raises(RuntimeError, match="Run Alembic migrations"):
        db.create_database(engine)
    assert not inspect(engine).has_table("ontology_type_groups")
    command.upgrade(config, "head")
    db.create_database(engine)
    assert inspect(engine).has_table("ontology_type_groups")


def test_exploration_upgrade_preserves_the_existing_discovery_workspace(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'saved-views.db'}"
    config = _migration_config(url)
    command.upgrade(config, "c9e743fb156d")
    engine = create_engine(url)
    with engine.begin() as conn:
        names = set(inspect(conn).get_table_names())
        assert "ontology_type_groups" in names and "explorations" not in names
    with pytest.raises(RuntimeError, match="Run Alembic migrations"):
        db.create_database(engine)
    command.upgrade(config, "d8c549a82fe1")
    with engine.connect() as conn:
        assert conn.scalar(text("SELECT version_num FROM alembic_version")) == "d8c549a82fe1"
        assert set(inspect(conn).get_table_names()) - names == {
            "explorations",
            "exploration_versions",
            "exploration_favorites",
        }
        assert conn.scalar(text("SELECT COUNT(*) FROM explorations")) == 0
        names = set(inspect(conn).get_table_names())
    with pytest.raises(RuntimeError, match="Run Alembic migrations"):
        db.create_database(engine)
    command.upgrade(config, "ea18bf729c63")
    with engine.connect() as conn:
        assert conn.scalar(text("SELECT version_num FROM alembic_version")) == "ea18bf729c63"
        assert set(inspect(conn).get_table_names()) - names == {"workshop_modules", "workshop_versions"}
        assert conn.scalar(text("SELECT COUNT(*) FROM workshop_versions")) == 0
        names = set(inspect(conn).get_table_names())
    with pytest.raises(RuntimeError, match="Run Alembic migrations"):
        db.create_database(engine)
    command.upgrade(config, "7ab1936f4e21")
    with engine.connect() as conn:
        assert conn.scalar(text("SELECT version_num FROM alembic_version")) == "7ab1936f4e21"
        assert set(inspect(conn).get_table_names()) - names == {"workspace_navigation"}
        assert conn.scalar(text("SELECT COUNT(*) FROM workspace_navigation")) == 0
        names = set(inspect(conn).get_table_names())
    with pytest.raises(RuntimeError, match="Run Alembic migrations"):
        db.create_database(engine)
    command.upgrade(config, "a81d02b36e97")
    with engine.connect() as conn:
        assert conn.scalar(text("SELECT version_num FROM alembic_version")) == "a81d02b36e97"
        assert set(inspect(conn).get_table_names()) - names == {
            "aip_studio_versions",
            "aip_studio_releases",
            "aip_studio_sessions",
            "aip_studio_events",
        }
        assert conn.scalar(text("SELECT COUNT(*) FROM aip_studio_events")) == 0
    db.create_database(engine)


def test_discovery_upgrade_recognizes_matching_dev_bootstrap(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'local-discovery.db'}"
    config = _migration_config(url)
    command.upgrade(config, "b8d632ea045c")
    engine = create_engine(url)
    db.metadata.create_all(engine)  # Reproduce a development reload before the upgrade.
    command.upgrade(config, "c9e743fb156d")
    with engine.connect() as conn:
        assert conn.scalar(text("SELECT version_num FROM alembic_version")) == "c9e743fb156d"


def test_discovery_upgrade_refuses_to_adopt_incompatible_local_table(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'local-drift.db'}"
    config = _migration_config(url)
    command.upgrade(config, "b8d632ea045c")
    engine = create_engine(url)
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE ontology_type_groups (id VARCHAR PRIMARY KEY)"))
    with pytest.raises(RuntimeError, match="Unexpected existing SQLite schema for ontology_type_groups"):
        command.upgrade(config, "c9e743fb156d")
    with engine.connect() as conn:
        assert conn.scalar(text("SELECT version_num FROM alembic_version")) == "b8d632ea045c"
        assert [col["name"] for col in inspect(conn).get_columns("ontology_type_groups")] == ["id"]
