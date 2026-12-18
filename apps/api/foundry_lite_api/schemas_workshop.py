"""Version-aware editor commands with independent viewer and editor state."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field

from foundry_lite_api.schema_types import JsonObject


class WorkshopRevision(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected_revision: int = Field(alias="expectedRevision", ge=0, lt=2_147_483_647)


class WorkshopPublication(WorkshopRevision):
    description: str = Field(default="", max_length=1000)


class WorkshopSave(WorkshopPublication):
    definition: JsonObject
    project_id: str | None = Field(default=None, alias="projectId", min_length=1, max_length=200)


class WorkshopDescription(WorkshopRevision):
    description: str = Field(max_length=1000)


class WorkshopSettings(WorkshopRevision):
    auto_publish_enabled: bool = Field(alias="autoPublish")
    should_prompt_description: bool = Field(alias="promptDescription")


class WorkshopHistoryEntry(BaseModel):
    version: int
    editor: str | None
    created_at: str = Field(alias="createdAt")
    restored_from: int | None = Field(alias="restoredFrom")
    description: str


class WorkshopModuleView(BaseModel):
    source_ref: str = Field(alias="sourceRef")
    operating_application_id: str | None = Field(alias="operatingApplicationId")
    rid: str | None
    project_id: str | None = Field(alias="projectId")
    can_edit: bool = Field(alias="canEdit")
    revision: int
    head_version: int = Field(alias="headVersion")
    published_version: int | None = Field(alias="publishedVersion")
    selected_version: int | None = Field(alias="selectedVersion")
    definition: JsonObject | None
    versions: list[WorkshopHistoryEntry]
    next_before: int | None = Field(alias="nextBefore")
    auto_publish_enabled: bool = Field(alias="autoPublish")
    should_prompt_description: bool = Field(alias="promptDescription")


class WorkshopReceipt(BaseModel):
    rid: str
    project_id: str = Field(alias="projectId")
    action: str
    revision: int
    head_version: int = Field(alias="headVersion")
    published_version: int | None = Field(alias="publishedVersion")
    target_version: int | None = Field(alias="targetVersion")
    updated_at: str = Field(alias="updatedAt")
    auto_publish_enabled: bool = Field(alias="autoPublish")
    should_prompt_description: bool = Field(alias="promptDescription")
