"""No identities, model pins, event claims or permissions are accepted from AIP clients."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from foundry_lite_api.schema_types import JsonObject


class FileTarget(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    project_id: str | None = Field(default=None, alias="projectId", min_length=1, max_length=200)
    folder_id: str | None = Field(default=None, alias="folderId", min_length=1, max_length=200)
    name: str = Field(min_length=1, max_length=128)
    note: str = Field(default="", max_length=500)


class SaveDraft(FileTarget):
    expected_revision: int = Field(alias="expectedRevision", ge=0, lt=2147483647)
    kind: Literal["agent", "chatbot", "logic"]
    description: str = Field(default="", max_length=1500)
    definition: JsonObject


class PublishFile(FileTarget):
    source_ref: str = Field(alias="sourceRef", min_length=3, max_length=96)
    source_revision: int = Field(alias="sourceRevision", ge=1, lt=2147483647)
    expected_version: int = Field(alias="expectedVersion", ge=0, lt=2147483647)


class DocumentReceipt(BaseModel):
    ref: str
    rid: str
    project_id: str = Field(alias="projectId")
    revision: int
    version: int | None
    path: str
    content_hash: str = Field(alias="hash")
    problems: list[str]


class DocumentView(BaseModel):
    resource: JsonObject
    kind: str
    is_published: bool = Field(alias="isPublished")
    description: str
    name: str
    source_ref: str | None = Field(alias="sourceRef")
    revision: int
    version: int | None
    definition: JsonObject
    can_review_source: bool = Field(alias="canReviewSource")
    model: JsonObject
    history: list[JsonObject]
    publications: list[JsonObject]


class DocumentIndex(BaseModel):
    items: list[JsonObject]


class StartConversation(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    version: int = Field(ge=1, lt=2147483647)
    inputs: JsonObject = Field(default_factory=dict)
    screen_id: str = Field(default="", alias="screenId", max_length=60)
    model_alias: str = Field(default="", alias="modelAlias", max_length=200)
    preview_definition: JsonObject | None = Field(default=None, alias="previewDefinition")
    is_initial_deferred: bool = Field(default=False, alias="deferInitial")
    thread: JsonObject | None = None
    workshop: JsonObject | None = None
    selections: JsonObject | None = None
    origin: Literal["preview", "manager", "workshop", "assist", "evals", "threads"]


class ConversationEvent(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    operation: Literal["initial", "message", "cancel", "retry", "feedback", "review"]
    expected_revision: int = Field(alias="expectedRevision", ge=1, le=128)
    message: str = Field(default="", max_length=8000)
    target: int | None = Field(default=None, ge=1, le=128)
    rating: Literal["positive", "negative", "clear", ""] = ""


class AssistSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected_version: int = Field(alias="expectedVersion", ge=1, lt=2147483647)
    expected_revision: int = Field(alias="expectedRevision", ge=0, lt=2147483647)
    is_enabled: bool = Field(alias="isEnabled")


class AssistReceipt(BaseModel):
    rid: str
    project_id: str = Field(alias="projectId")
    version: int
    assist_revision: int = Field(alias="assistRevision")
    assist_enabled: bool = Field(alias="assistEnabled")


class Monitoring(BaseModel):
    since: str = Field(alias="from")
    through: str
    is_truncated: bool = Field(alias="isTruncated")
    limit: int
    overall: JsonObject
    daily: list[JsonObject]
    by_origin: list[JsonObject] = Field(alias="byOrigin")
    by_version: list[JsonObject] = Field(alias="byVersion")


class SessionIndex(BaseModel):
    sessions: list[JsonObject]


class SessionView(BaseModel):
    session: JsonObject
    name: str
    model: JsonObject
    kind: str
    events: list[JsonObject]
    is_historical: bool = Field(alias="isHistorical")


class ThreadIndex(BaseModel):
    threads: list[JsonObject]


class ThreadCatalog(BaseModel):
    documents: list[JsonObject]
    sets: list[JsonObject]
    embedding_model: str | None = Field(alias="embeddingModel")


class ThreadRemoval(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected_revision: int = Field(alias="expectedRevision", ge=1, le=128)


class DeletedThread(BaseModel):
    id: str
    is_deleted: bool = Field(alias="isDeleted")
    deleted_at: str = Field(alias="deletedAt")
