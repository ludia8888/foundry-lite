"""Persistence contract for editable SQL branches and immutable review evidence."""

from __future__ import annotations

import pytest
from foundry_lite.application.ports.code_repository import (
    CodeBranchRow,
    CodeBuildRow,
    CodeCheckRow,
    CodeCommitRow,
    CodeEventRow,
    CodePullRow,
    CodeRepository,
    CodeTagRow,
)
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.repositories.code_repository import SqlAlchemyCodeRepository
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine

from tests.contracts.conftest import PostgresFixture, skip_if_no_postgres

TENANT = "tenant-demo"
TIME = "2026-12-18T06:11:12Z"


def _check_contract(engine: Engine) -> None:
    repo: CodeRepository = SqlAlchemyCodeRepository(engine)
    branch = CodeBranchRow(
        id="cb_a",
        tenant_id=TENANT,
        name="new-orders",
        base_commit_id="c1",
        head_commit_id="c1",
        owner_user_id="author",
        status="open",
        created_at=TIME,
        updated_at=TIME,
    )
    commit = CodeCommitRow(
        id="c1",
        tenant_id=TENANT,
        branch_id="cb_a",
        parent_id=None,
        files={},
        author_user_id="author",
        message="Initial",
        created_at=TIME,
    )
    pull = CodePullRow(
        id="pr1",
        tenant_id=TENANT,
        branch_id="cb_a",
        head_commit_id="c2",
        title="Update",
        description="Review",
        author_user_id="author",
        reviewer_user_id=None,
        status="open",
        created_at=TIME,
        updated_at=TIME,
    )
    event = CodeEventRow(
        id="evt1",
        tenant_id=TENANT,
        pull_id="pr1",
        commit_id="c2",
        actor_user_id="reviewer",
        kind="comment",
        message="Why?",
        api_name="orders",
        line_number=3,
        created_at=TIME,
    )
    check = CodeCheckRow(
        id="run1",
        tenant_id=TENANT,
        branch_id="cb_a",
        commit_id="c2",
        actor_user_id="author",
        status="passed",
        evidence=[{"sampled": 10}],
        created_at=TIME,
    )
    tag = CodeTagRow(
        id="ctag1",
        tenant_id=TENANT,
        name="v1",
        branch_id="cb_a",
        commit_id="c2",
        author_user_id="author",
        message="release",
        created_at=TIME,
    )
    with engine.begin() as conn:
        repo.lock_repository(transaction=conn, tenant_id=TENANT)
        repo.insert_branch(transaction=conn, record=branch)
        repo.insert_commit(transaction=conn, record=commit)
        repo.insert_commit(transaction=conn, record={**commit, "id": "c2", "parent_id": "c1"})
        repo.insert_pull(transaction=conn, record=pull)
        repo.insert_event(transaction=conn, record=event)
        repo.insert_check(transaction=conn, record=check)
        repo.insert_tag(transaction=conn, record=tag)
        build = CodeBuildRow(
            id="b1",
            tenant_id=TENANT,
            branch_id="cb_a",
            commit_id="c2",
            base_commit_id="c1",
            actor_user_id="author",
            status="failed",
            request_id="req-a",
            started_at=TIME,
            finished_at=TIME,
            inputs={},
            outputs=[],
            selected=["orders"],
            failure={"stage": "checks"},
        )
        repo.insert_build(transaction=conn, record=build)
    with engine.begin() as conn:
        assert repo.branch_by_id(transaction=conn, tenant_id=TENANT, branch_id="cb_a") == branch
        assert repo.branch_by_name(transaction=conn, tenant_id=TENANT, name="new-orders") == branch
        assert repo.commit_by_id(transaction=conn, tenant_id=TENANT, commit_id="c1") == commit
        assert repo.pull_by_id(transaction=conn, tenant_id=TENANT, pull_id="pr1") == pull
        assert repo.latest_pull(transaction=conn, tenant_id=TENANT, branch_id="cb_a") == pull
        assert repo.tag_by_name(transaction=conn, tenant_id=TENANT, name="v1") == tag
        assert repo.build_by_id(transaction=conn, tenant_id=TENANT, build_id="b1") == build
        assert repo.build_by_id(transaction=conn, tenant_id="other", build_id="b1") is None
        assert repo.list_builds(transaction=conn, tenant_id=TENANT, branch_id="cb_a", limit=1) == [build]
        assert repo.list_builds(transaction=conn, tenant_id=TENANT, branch_id="wrong", limit=1) == []
        assert repo.list_builds(transaction=conn, tenant_id="other", branch_id="cb_a", limit=1) == []
        assert repo.list_branch_checks(transaction=conn, tenant_id=TENANT, branch_id="cb_a", limit=1) == [check]
        assert repo.latest_checks(transaction=conn, tenant_id=TENANT, branch_ids=[]) == []
        assert repo.latest_checks(transaction=conn, tenant_id="other", branch_ids=["cb_a"]) == []
        assert repo.latest_checks(transaction=conn, tenant_id=TENANT, branch_ids=["missing"]) == []
        later: CodeCheckRow = {**check, "id": "run2", "status": "failed"}
        repo.insert_check(transaction=conn, record=later)
        assert repo.latest_checks(transaction=conn, tenant_id=TENANT, branch_ids=["cb_a", "absent"]) == [later]
        assert repo.list_branch_checks(transaction=conn, tenant_id=TENANT, branch_id="cb_a", limit=1) == [later]
        assert repo.list_review_events(transaction=conn, tenant_id=TENANT, pull_id="pr1", limit=1) == [event]
        assert repo.list_tags(transaction=conn, tenant_id=TENANT, limit=1) == [tag]
        assert repo.list_pull_requests(transaction=conn, tenant_id=TENANT, limit=1) == [pull]
        assert repo.list_commits(transaction=conn, tenant_id=TENANT, branch_id="cb_a", limit=1)[0]["id"] == "c2"
        assert not repo.list_branches(transaction=conn, tenant_id="other", limit=1)
        assert not repo.list_pull_requests(transaction=conn, tenant_id="other", limit=1)
        assert not repo.list_tags(transaction=conn, tenant_id="other", limit=1)
        assert not repo.list_review_events(transaction=conn, tenant_id="other", pull_id="pr1", limit=1)
        assert not repo.list_branch_checks(transaction=conn, tenant_id="other", branch_id="cb_a", limit=1)
        assert repo.commit_by_id(transaction=conn, tenant_id="other", commit_id="c1") is None
        assert repo.branch_by_name(transaction=conn, tenant_id="other", name="new-orders") is None
        assert repo.tag_by_name(transaction=conn, tenant_id="other", name="v1") is None
        advanced: CodeBranchRow = {**branch, "head_commit_id": "c2"}
        assert repo.replace_branch(transaction=conn, before=branch, after=advanced)
        assert not repo.replace_branch(transaction=conn, before=branch, after={**branch, "status": "merged"})
        assert not repo.replace_pull(transaction=conn, before={**pull, "tenant_id": "other"}, after=pull)
        assert repo.replace_pull(
            transaction=conn, before=pull, after={**pull, "status": "approved", "reviewer_user_id": "ops"}
        )
        assert not repo.replace_pull(transaction=conn, before=pull, after={**pull, "status": "closed"})
    with pytest.raises(RuntimeError), engine.begin() as conn:
        repo.insert_event(transaction=conn, record={**event, "id": "transient"})
        raise RuntimeError("rollback")
    with engine.begin() as conn:
        assert repo.list_review_events(transaction=conn, tenant_id=TENANT, pull_id="pr1", limit=10) == [event]


def test_code_repository_sqlite() -> None:
    engine = create_engine("sqlite:///:memory:", future=True)
    try:
        db.metadata.create_all(engine)
        _check_contract(engine)
    finally:
        engine.dispose()


@skip_if_no_postgres
def test_code_repository_postgresql(postgres_fixture: PostgresFixture) -> None:
    _check_contract(postgres_fixture.engine)
