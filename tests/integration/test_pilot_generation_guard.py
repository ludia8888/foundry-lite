"""Exercise durable Pilot request binding and recovery with real generated resources."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from threading import Event
from typing import Any

import pytest
from foundry_lite.application.services.aip import fde_pilot_generation
from foundry_lite.application.services.aip.fde_pilot import FdePilotService
from foundry_lite.application.services.aip.fde_pilot_generation import generation
from foundry_lite.application.services.workshop_definitions import SaveLayout, WorkshopChange
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, PermissionDenied
from foundry_lite.infrastructure import schema as db
from sqlalchemy import select

from tests.integration.test_ai_fde_platform import FDE_USER, _property_maintenance_domain_brief

KEY = "guarded-pilot"
OTHER = RequestContext(actor_user_id="other-editor", roles=("data_engineer",))


@pytest.fixture
def plan(foundry: Any) -> dict[str, Any]:
    foundry.ontology.apply_text("objectTypes: []\nactionTypes: []\nlinkTypes: []\n", ctx=FDE_USER)
    return dict(
        foundry.aip.plan_pilot_application(
            {
                "applicationName": "Repairs",
                "domainDescription": "시설 수리 완료 증거를 남깁니다.",
                "domainBrief": _property_maintenance_domain_brief(),
            },
            ctx=FDE_USER,
        )
    )


def _run(
    foundry: Any, plan: dict[str, Any], ctx: RequestContext = FDE_USER, project_id: str | None = None
) -> dict[str, Any]:
    return dict(foundry.aip.generate_pilot_application(plan, ctx=ctx, project_id=project_id, idempotency_key=KEY))


def _grant(foundry: Any, project_id: str, role: str) -> None:
    foundry.resources.upsert_project_grant(
        project_id,
        principal_type="user",
        principal_id=OTHER.actor_user_id,
        role=role,
        idempotency_key="change-" + role,
        ctx=FDE_USER,
    )


def _one_seed(foundry: Any, result: dict[str, Any]) -> None:
    for item in result["seed"]["datasets"]:
        versions = foundry.datasets.list_versions(item["datasetRef"], ctx=FDE_USER)
        assert len(versions) == 1


def test_same_key_does_not_adopt_a_different_design_or_principal(foundry: Any, plan: dict[str, Any]) -> None:
    first = _run(foundry, plan)
    project_id = first["project"]["id"]
    _grant(foundry, project_id, "editor")
    with pytest.raises(ConflictDetected):
        _run(foundry, {**plan, "domainDescription": "전혀 다른 업무"})
    with pytest.raises(ConflictDetected):
        _run(foundry, plan, ctx=OTHER)
    with pytest.raises(ConflictDetected):
        _run(foundry, plan, project_id=project_id)
    resources = foundry.resources.list_resources(project_id=project_id, ctx=FDE_USER)["items"]
    roles = [
        r["metadata"]["principalId"] for r in resources if r["resourceType"] == "business_application_role_mapping"
    ]
    assert roles == [FDE_USER.actor_user_id]
    with foundry.engine.begin() as conn:
        row = (
            conn.execute(
                select(db.resource_idempotency_records).where(
                    db.resource_idempotency_records.c.scope == "aip.pilot.generate"
                )
            )
            .mappings()
            .one()
        )
        assert not row["response_payload"]["owner"] and KEY not in str(row)
        assert plan["domainDescription"] not in str(row)
    _one_seed(foundry, first)


def test_partial_completion_retries_the_same_bundle_and_keeps_current_workshop_layout(
    foundry: Any,
    plan: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def interrupted(*args: Any, **kwargs: Any) -> None:
        raise RuntimeError("interrupted after creating project and application")

    with monkeypatch.context() as patch:
        patch.setattr(FdePilotService, "_ensure_workshop_resource", interrupted)
        with pytest.raises(RuntimeError, match="interrupted"):
            _run(foundry, plan)
    first = _run(foundry, plan)
    assert first["isReplayed"]
    source = first["workshopResource"]["sourceRef"]
    before = foundry.workshop.get_module(source, ctx=FDE_USER)
    page = {"id": "p", "name": "수리 현황", "sections": [{"id": "s", "widgets": []}]}
    edit = SaveLayout({"name": "수리 대장", "pages": [page], "page": page}, should_publish=True)
    changed = foundry.workshop.change_version(
        WorkshopChange(source, before["revision"], edit), ctx=FDE_USER, idempotency_key="changed-app"
    )
    replay = _run(foundry, plan)
    assert replay["resource"]["rid"] == first["resource"]["rid"]
    assert replay["workshopResource"]["rid"] == first["workshopResource"]["rid"]
    current = foundry.workshop.get_module(source, ctx=FDE_USER)
    assert current["publishedVersion"] == changed["publishedVersion"]
    assert current["definition"]["name"] == "수리 대장"
    assert replay["workshopResource"]["metadata"]["definition"]["name"] == "수리 대장"
    _one_seed(foundry, replay)
    rid = replay["workshopResource"]["rid"]
    foundry.resources.trash_resource(rid, ctx=FDE_USER, idempotency_key="trash-workshop")
    with pytest.raises(ConflictDetected):
        _run(foundry, plan)
    foundry.resources.restore_resource(rid, ctx=FDE_USER, idempotency_key="restore-workshop")
    assert _run(foundry, plan)["workshopResource"]["metadata"]["definition"]["name"] == "수리 대장"


@pytest.mark.parametrize("later_change", ["none", "branch", "dataset"])
def test_recovery_cannot_overwrite_new_seed_or_branch_content(
    foundry: Any,
    plan: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
    later_change: str,
) -> None:
    def fail(*args: Any, **kwargs: Any) -> None:
        raise RuntimeError("stop after ontology")

    with monkeypatch.context() as patch:
        patch.setattr(FdePilotService, "_application", fail)
        with pytest.raises(RuntimeError, match="stop after ontology"):
            _run(foundry, plan)
    branch = next(b for b in foundry.ontology.list_branches(ctx=FDE_USER)["items"] if b["name"] == "pilot-repairs")
    detail = foundry.ontology.get_branch(branch["id"], ctx=FDE_USER)
    if later_change == "none":
        restored = _run(foundry, plan)
        assert restored["ontologyBranch"]["contentFingerprint"] == detail["contentFingerprint"]
        _one_seed(foundry, restored)
    elif later_change == "branch":
        edited = foundry.ontology.update_branch(
            branch["id"],
            yaml_text=detail["baseYamlText"],
            expected_fingerprint=detail["contentFingerprint"],
            ctx=FDE_USER,
        )
        with pytest.raises(ConflictDetected, match="branch changed"):
            _run(foundry, plan)
        assert (
            foundry.ontology.get_branch(branch["id"], ctx=FDE_USER)["contentFingerprint"]
            == edited["contentFingerprint"]
        )
    else:
        item = plan["seed"]["datasets"][0]
        ref = item["datasetRef"]
        foundry.aip._fde_pilot.dataset_ingest_service.sync_rows_batch(
            ref,
            item["rows"],
            fieldnames=sorted({k for row in item["rows"] for k in row}),
            tx_type="SNAPSHOT",
            ctx=FDE_USER,
        )
        before = foundry.datasets.list_versions(ref, ctx=FDE_USER)
        assert len(before) == 2
        with pytest.raises(ConflictDetected, match="dataset changed"):
            _run(foundry, plan)
        assert foundry.datasets.list_versions(ref, ctx=FDE_USER) == before


def test_expired_worker_cannot_commit_or_release_a_replacement(
    foundry: Any,
    plan: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    catalog = foundry.aip._fde_pilot.resource_catalog_service
    with generation(catalog, FDE_USER, plan, KEY, None) as (first, _):
        with pytest.raises(ConflictDetected):
            with generation(catalog, FDE_USER, plan, KEY, None):
                pytest.fail("simultaneous worker acquired the same request")
        monkeypatch.setattr(fde_pilot_generation, "_utc_now", lambda: "2099-01-01T00:00:00Z")
        with generation(catalog, FDE_USER, plan, KEY, None) as (replacement, _):
            with pytest.raises(ConflictDetected):
                first.checkpoint()
            first.checkpoint(should_release=True)
            replacement.checkpoint()


def test_competing_requests_cannot_start_a_second_import(
    foundry: Any,
    plan: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    entered, release = Event(), Event()
    original = FdePilotService._seed

    def blocked(*args: Any, **kwargs: Any) -> Any:
        entered.set()
        assert release.wait(timeout=30)
        return original(*args, **kwargs)

    monkeypatch.setattr(FdePilotService, "_seed", blocked)
    with ThreadPoolExecutor(max_workers=1) as workers:
        first = workers.submit(_run, foundry, plan)
        try:
            assert entered.wait(timeout=30)
            with pytest.raises(ConflictDetected) as failure:
                _run(foundry, plan)
            assert failure.value.details == {"inProgress": True}
        finally:
            release.set()
        created = first.result(timeout=45)
    replay = _run(foundry, plan)
    assert replay["isReplayed"] and replay["resource"]["rid"] == created["resource"]["rid"]
    _one_seed(foundry, replay)


def test_replay_requires_an_active_resource_and_current_project_editing_rights(
    foundry: Any, plan: dict[str, Any]
) -> None:
    project_id = foundry.resources.create_project(
        display_name="Shared repairs", idempotency_key="shared", ctx=FDE_USER
    )["project"]["id"]
    _grant(foundry, project_id, "editor")
    first = _run(foundry, plan, ctx=OTHER, project_id=project_id)
    _grant(foundry, project_id, "viewer")
    with pytest.raises(PermissionDenied):
        _run(foundry, plan, ctx=OTHER, project_id=project_id)
    foundry.resources.upsert_project_grant(
        project_id,
        principal_type="user",
        principal_id=OTHER.actor_user_id,
        role="editor",
        idempotency_key="regain",
        ctx=FDE_USER,
    )
    rid = first["resource"]["rid"]
    foundry.resources.trash_resource(rid, ctx=FDE_USER, idempotency_key="trash")
    with pytest.raises(ConflictDetected):
        _run(foundry, plan, ctx=OTHER, project_id=project_id)
    foundry.resources.restore_resource(rid, ctx=FDE_USER, idempotency_key="restore")
    assert _run(foundry, plan, ctx=OTHER, project_id=project_id)["isReplayed"]
