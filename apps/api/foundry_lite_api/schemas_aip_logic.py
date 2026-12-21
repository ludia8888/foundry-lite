"""Strict invocation contracts. The client cannot supply execution state, proof or model results."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from foundry_lite_api.schema_types import JsonObject


class ExecuteLogic(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    version: int = Field(ge=1, lt=2147483647)
    inputs: JsonObject = Field(default_factory=dict)
    attempt_id: str | None = Field(default=None, alias="attemptId", pattern=r"^[a-zA-Z0-9_-]{1,64}$")
    preview: JsonObject | None = None
    test_index: int | None = Field(default=None, alias="testIndex", ge=0, lt=30)


class LogicOperation(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected_revision: int = Field(alias="expectedRevision", ge=1, lt=2147483647)
    operation: Literal["cancel", "review"]
    target: int | None = Field(default=None, ge=0, lt=20)


class LogicRunSummary(BaseModel):
    id: str
    ref: str
    origin: Literal["logic"]
    status: Literal["running", "completed", "failed", "cancelled"]
    revision: int
    source_revision: int = Field(alias="sourceRevision")
    version: int | None
    creator: str
    created_at: str = Field(alias="createdAt")
    updated_at: str = Field(alias="updatedAt")
    active_run_id: str | None = Field(alias="activeRunId")
    can_debug: bool = Field(alias="canDebug")
    is_preview: bool = Field(alias="isPreview")
    attempt_id: str | None = Field(alias="attemptId")
    test_index: int | None = Field(alias="testIndex")
    has_passed: bool | None = Field(alias="passed")
    elapsed_ms: float | None = Field(alias="elapsedMs")
    block_count: int | None = Field(alias="blockCount")
    usage: JsonObject


class LogicRunView(LogicRunSummary):
    inputs: JsonObject
    output: object | None
    proposals: list[JsonObject]
    reason: str | None
    trace: list[JsonObject] | None = None
    is_truncated: bool | None = Field(default=None, alias="truncated")
    model_traces: list[JsonObject] | None = Field(default=None, alias="modelTraces")
    model: JsonObject | None = None
    sources: list[JsonObject] | None = None
    dependencies: list[JsonObject] | None = None
    preview: JsonObject | None = None


class LogicRunIndex(BaseModel):
    runs: list[LogicRunSummary]
    scope: Literal["user"]
    history_hours: int = Field(alias="historyHours")
