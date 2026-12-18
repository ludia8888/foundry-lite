"""Strict wire shapes for Object Explorer. Reject unknown fields before converting commands."""

from __future__ import annotations

from typing import Literal, cast

from foundry_lite.application.ports.exploration_repository import ExplorationKind, ExplorationLayout
from foundry_lite.application.services.exploration_documents import (
    ExplorationChange,
    ExplorationHistoryEntry,
    ExplorationInput,
)
from pydantic import AliasChoices, BaseModel, ConfigDict, Field


class _Request(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class FilterPill(_Request):
    property: str = Field(min_length=1, max_length=256)
    op: Literal["eq", "gte", "lte", "contains"]
    value: str = Field(min_length=1, max_length=2048)


class Chart(_Request):
    kind: Literal["bar", "distribution", "linked"]
    property: str = Field(min_length=1, max_length=256)
    is_wide: bool = Field(default=False, validation_alias=AliasChoices("wide", "isWide"), serialization_alias="wide")
    metric: str = Field(default="count", max_length=280)
    stack_by: str | None = Field(alias="stackBy", default=None, min_length=1, max_length=256)
    link: str | None = Field(default=None, min_length=1, max_length=256)
    target: str | None = Field(default=None, min_length=1, max_length=256)


class Sort(_Request):
    property: str = Field(min_length=1, max_length=256)
    direction: Literal["asc", "desc"]


class Comparison(_Request):
    base_pills: list[FilterPill] = Field(alias="basePills", max_length=64)
    base_search: str = Field(alias="baseSearch", max_length=1024)
    condition: FilterPill | None
    color: str = Field(pattern="^#[a-fA-F0-9]{6}$")
    side: Literal["primary", "secondary"]


class Layout(_Request):
    view: Literal["explore", "results"]
    sort: Sort | None = None
    hidden_properties: list[str] = Field(default_factory=list, alias="hiddenProperties", max_length=512)
    search: str = Field(default="", max_length=1024)
    pills: list[FilterPill] = Field(default_factory=list, max_length=64)
    charts: list[Chart] | None = Field(default=None, max_length=24)
    comparison: Comparison | None = None


class DocumentRequest(_Request):
    description: str = Field(default="", max_length=2000)
    layout: Layout | None = None
    mode: Literal["selected", "matching"] | None = None
    object_ids: list[str] | None = Field(default=None, alias="objectIds", max_length=5000)
    filter_ast: dict[str, object] | None = Field(default=None, alias="filter")

    def document(self) -> ExplorationInput:
        layout = None
        if self.layout:
            data = self.layout.model_dump(by_alias=True)
            for chart in data["charts"] or []:
                chart["isWide"] = chart.pop("wide")
            layout = cast(ExplorationLayout, data)
        return ExplorationInput(self.description, layout, self.mode, self.object_ids, self.filter_ast)


class NewExplorationRequest(_Request):
    name: str = Field(min_length=1, max_length=200)
    kind: ExplorationKind
    object_type: str = Field(alias="objectType", min_length=1, max_length=256)
    project_id: str | None = Field(default=None, alias="projectId", min_length=1, max_length=200)
    folder_id: str | None = Field(default=None, alias="folderId", min_length=1, max_length=200)
    document: DocumentRequest


class ExplorationSave(_Request):
    expected_version: int = Field(alias="expectedVersion", ge=1, le=2_147_483_646)
    document: DocumentRequest | None = None
    restore: int | None = Field(default=None, alias="restoreVersion", ge=1, le=2_147_483_646)

    def change(self, exploration_id: str) -> ExplorationChange:
        doc = self.document.document() if self.document else None
        return ExplorationChange(exploration_id, self.expected_version, doc, self.restore)


class FavoriteRequest(_Request):
    is_active: bool = Field(alias="active")


class FileSummary(_Request):
    id: str
    kind: ExplorationKind
    name: str
    objectType: str
    isCreatedByMe: bool = Field(serialization_alias="createdByMe")
    isFavorite: bool = Field(serialization_alias="favorite")
    projectId: str | None
    folderId: str | None
    rid: str | None
    head: int
    updatedAt: str
    canEdit: bool


class FileList(_Request):
    items: list[FileSummary]
    hasMore: bool
    canCreate: bool


class SavedDocument(_Request):
    description: str
    layout: Layout | None
    objectIds: list[str] | None


class OpenFile(_Request):
    exploration: FileSummary
    version: int
    document: SavedDocument
    history: list[ExplorationHistoryEntry]
    hasMoreHistory: bool
