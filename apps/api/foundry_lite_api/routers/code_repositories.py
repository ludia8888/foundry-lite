"""Read and mutate SQL Code Repository branches using the authenticated workspace principal."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Header, Query, Request
from foundry_lite.application.ports.compute_adapter import DatasetExplorationResult
from foundry_lite.application.services.code_build_comparison import Comparison
from foundry_lite.application.services.code_build_plans import BuildChoice
from foundry_lite.application.services.code_commands import (
    BranchStart,
    CodeReview,
    CommandReceipt,
    FileChange,
    Head,
    Proposal,
    SyncChoice,
    Tag,
)
from foundry_lite.application.services.code_reader import Payload
from foundry_lite.application.services.transform_workspace_service import SqlFile
from foundry_lite.domain.errors import FoundryLiteError
from pydantic import BaseModel, ConfigDict, Field

from foundry_lite_api import runtime
from foundry_lite_api.errors import _handle_error
from foundry_lite_api.request_context import _ctx
from foundry_lite_api.schemas_dataset_preview import ExploreDatasetRequest

router = APIRouter()


class SyncRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected_main: str = Field(alias="expectedMain", min_length=1, max_length=128)
    resolutions: dict[str, Literal["main", "branch"]] = Field(max_length=20)

    def choice(self) -> SyncChoice:
        return SyncChoice(self.expected_main, dict(self.resolutions))


class BranchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    name: str = Field(min_length=1, max_length=96)
    sync: SyncRequest | None = None
    from_branch_id: str | None = Field(default=None, alias="fromBranchId", min_length=1, max_length=120)
    from_commit_id: str | None = Field(default=None, alias="fromCommitId", min_length=1, max_length=120)


class HeadRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected_commit: str = Field(alias="expectedCommit", min_length=1, max_length=120)


class CommitRequest(HeadRequest):
    api_name: str = Field(alias="apiName", min_length=1, max_length=128)
    sql: str = Field(min_length=1, max_length=50000)
    inputs: dict[str, str] = Field(max_length=12)
    output_dataset_ref: str = Field(alias="outputDatasetRef", min_length=3, max_length=200)
    mode: str = "snapshot"
    checks: list[Payload] = Field(default_factory=list, max_length=50)
    message: str = Field(min_length=1, max_length=500)


class TagRequest(HeadRequest):
    commit_id: str | None = Field(default=None, alias="commitId", min_length=1, max_length=120)
    name: str = Field(min_length=1, max_length=96)
    message: str = Field(default="", max_length=2000)


class PullRequest(HeadRequest):
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=2000)


class ReviewRequest(HeadRequest):
    kind: Literal["comment", "approve", "request_changes", "approve_file", "reject_file", "close"]
    message: str = Field(default="", max_length=2000)
    api_name: str | None = Field(default=None, alias="apiName", max_length=128)
    line_number: int | None = Field(default=None, alias="lineNumber", ge=1)


class BuildRequest(HeadRequest):
    include_base: bool = Field(default=True, alias="includeBase")
    include_head: bool = Field(default=True, alias="includeHead")
    targets: list[str] = Field(default_factory=list, max_length=30)


@router.get("/api/code/branches/{branch_id}/impact")
def code_impact(
    request: Request,
    branch_id: str,
    commit_id: str | None = Query(default=None, alias="commitId", min_length=1, max_length=120),
) -> Payload:
    try:
        return runtime.foundry.code.impact(branch_id, ctx=_ctx(request), commit_id=commit_id)
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/code/branches/{branch_id}/builds")
def build_branch(
    request: Request,
    branch_id: str,
    payload: BuildRequest,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=256),
) -> CommandReceipt:
    try:
        return runtime.foundry.code.build(
            BuildChoice(
                Head(branch_id, payload.expected_commit),
                tuple(payload.targets),
                include_base=payload.include_base,
                include_head=payload.include_head,
            ),
            ctx=_ctx(request),
            idempotency_key=idempotency_key,
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/code/branches/{branch_id}/builds/{build_id}")
def read_branch_build(request: Request, branch_id: str, build_id: str) -> Payload:
    try:
        return runtime.foundry.code.get_build(branch_id, build_id, ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/code/branches/{branch_id}/builds/{build_id}/explore")
def explore_branch_build(
    request: Request, branch_id: str, build_id: str, payload: ExploreDatasetRequest
) -> DatasetExplorationResult:
    try:
        return runtime.foundry.code.query_output(
            branch_id, build_id, payload.version, payload.as_query(), ctx=_ctx(request)
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/code/branches/{branch_id}/builds/{build_id}/compare")
def compare_branch_rows(
    request: Request,
    branch_id: str,
    build_id: str,
    source: Literal["input", "output"],
    name: str = Query(min_length=1, max_length=200),
    key: str = Query(min_length=1, max_length=256),
    additional_keys: Annotated[list[str] | None, Query(alias="additionalKey", max_length=3)] = None,
    input_version: str | None = Query(default=None, alias="inputVersion", min_length=1, max_length=256),
) -> Payload:
    try:
        choice = Comparison(source, name, key, tuple(additional_keys or ()), input_version)
        return runtime.foundry.code.compare_rows(branch_id, build_id, choice, ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/code/branches")
def workspace_code(request: Request) -> Payload:
    try:
        return runtime.foundry.code.list_repository(ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/code/branches/{branch_id}")
def get_branch_code(
    request: Request,
    branch_id: str,
    include_sync: bool = Query(default=False, alias="includeSync"),
    commit_id: str | None = Query(default=None, alias="commitId", min_length=1, max_length=120),
) -> Payload:
    try:
        return runtime.foundry.code.get_branch(
            branch_id, commit_id=commit_id, ctx=_ctx(request), include_sync=include_sync
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/code/branches/{branch_id}/files/{api_name}")
def get_file_code(
    request: Request,
    branch_id: str,
    api_name: str,
    commit_id: str | None = Query(default=None, alias="commitId", min_length=1, max_length=120),
) -> SqlFile:
    try:
        return runtime.foundry.code.get_file(branch_id, api_name, commit_id=commit_id, ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/code/pull-requests/{pull_id}")
def get_pull_request_code(request: Request, pull_id: str) -> Payload:
    try:
        return runtime.foundry.code.get_pull_request(pull_id, ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/code/branches")
def create_branch_code(
    request: Request,
    payload: BranchRequest,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=256),
) -> CommandReceipt:
    try:
        return runtime.foundry.code.create_branch(
            BranchStart(
                payload.name,
                payload.from_branch_id,
                payload.from_commit_id,
                payload.sync.choice() if payload.sync else None,
            ),
            ctx=_ctx(request),
            idempotency_key=idempotency_key,
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/code/branches/{branch_id}/commits")
def commit_code(
    request: Request,
    branch_id: str,
    payload: CommitRequest,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=256),
) -> CommandReceipt:
    try:
        head = Head(branch_id, payload.expected_commit)
        return runtime.foundry.code.commit(
            head,
            FileChange(
                payload.api_name,
                payload.sql,
                payload.inputs,
                payload.output_dataset_ref,
                payload.mode,
                payload.checks,
                payload.message,
            ),
            ctx=_ctx(request),
            idempotency_key=idempotency_key,
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/code/branches/{branch_id}/checks")
def check_code(
    request: Request,
    branch_id: str,
    payload: HeadRequest,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=256),
) -> CommandReceipt:
    try:
        head = Head(branch_id, payload.expected_commit)
        return runtime.foundry.code.check(head, ctx=_ctx(request), idempotency_key=idempotency_key)
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/code/branches/{branch_id}/tags")
def tag_code(
    request: Request,
    branch_id: str,
    payload: TagRequest,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=256),
) -> CommandReceipt:
    try:
        head = Head(branch_id, payload.expected_commit)
        return runtime.foundry.code.tag(
            head,
            Tag(payload.name, payload.message, payload.commit_id),
            ctx=_ctx(request),
            idempotency_key=idempotency_key,
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/code/branches/{branch_id}/archive")
def archive_code(
    request: Request,
    branch_id: str,
    payload: HeadRequest,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=256),
) -> CommandReceipt:
    try:
        head = Head(branch_id, payload.expected_commit)
        return runtime.foundry.code.archive(head, ctx=_ctx(request), idempotency_key=idempotency_key)
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/code/branches/{branch_id}/pull-requests")
def propose_code(
    request: Request,
    branch_id: str,
    payload: PullRequest,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=256),
) -> CommandReceipt:
    try:
        head = Head(branch_id, payload.expected_commit)
        return runtime.foundry.code.propose(
            head, Proposal(payload.title, payload.description), ctx=_ctx(request), idempotency_key=idempotency_key
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/code/pull-requests/{pull_id}/reviews")
def review_code(
    request: Request,
    pull_id: str,
    payload: ReviewRequest,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=256),
) -> CommandReceipt:
    try:
        return runtime.foundry.code.review(
            CodeReview(
                pull_id, payload.expected_commit, payload.kind, payload.message, payload.api_name, payload.line_number
            ),
            ctx=_ctx(request),
            idempotency_key=idempotency_key,
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/code/pull-requests/{pull_id}/merge")
def merge_code(
    request: Request,
    pull_id: str,
    payload: HeadRequest,
    idempotency_key: str = Header(alias="Idempotency-Key", min_length=1, max_length=256),
) -> CommandReceipt:
    try:
        return runtime.foundry.code.review(
            CodeReview(pull_id, payload.expected_commit, "merge"), ctx=_ctx(request), idempotency_key=idempotency_key
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc
