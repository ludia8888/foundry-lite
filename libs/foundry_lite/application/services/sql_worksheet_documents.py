"""Validated worksheet commands and response projections. No query results are persisted."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import TypedDict

from foundry_lite.application.ports.resource_catalog_repository import ResourceRow
from foundry_lite.application.ports.sql_worksheet_repository import (
    WorksheetDocument,
    WorksheetDraftRow,
    WorksheetRevision,
    WorksheetRow,
)
from foundry_lite.domain.errors import ConflictDetected, ValidationFailed

WORKSHEET_TYPE = "sql_worksheet"
_TABLE = re.compile(r"[\w-]{1,160}\.[\w-]{1,160}")
_VERSION = re.compile(r"[\w-]{1,160}")


class WorksheetSummary(TypedDict):
    id: str
    name: str
    projectId: str | None
    folderId: str | None
    rid: str | None
    head: int
    updatedAt: str
    canEdit: bool


class WorksheetList(TypedDict):
    items: list[WorksheetSummary]
    hasMore: bool
    canCreate: bool


class WorksheetHistoryEntry(TypedDict):
    version: int
    authorUserId: str
    restoredFrom: int | None
    createdAt: str


class PersonalDraft(TypedDict):
    revision: str
    baseVersion: int
    updatedAt: str
    document: WorksheetDocument


class OpenWorksheet(TypedDict):
    worksheet: WorksheetSummary
    version: int
    document: WorksheetDocument
    draft: PersonalDraft | None
    history: list[WorksheetHistoryEntry]
    hasMoreHistory: bool


class WorksheetReceipt(TypedDict):
    worksheetId: str
    version: int
    draftRevision: str | None
    updatedAt: str


@dataclass(frozen=True)
class WorksheetTarget:
    name: str
    project_id: str | None = None
    folder_id: str | None = None

    def request(self) -> dict[str, object]:
        name = self.name.strip()
        if not 1 <= len(name) <= 200 or any(ord(c) < 32 for c in name):
            raise ValidationFailed("choose a worksheet name of up to 200 characters")
        if self.project_id is None and self.folder_id is not None:
            raise ValidationFailed("a private worksheet cannot specify a project folder")
        return {"name": name, "projectId": self.project_id, "folderId": self.folder_id}


@dataclass(frozen=True)
class WorksheetChange:
    worksheet_id: str
    expected_version: int
    expected_draft: str | None
    document: WorksheetDocument | None
    restore: int | None = None

    def request(self, *, is_draft: bool) -> dict[str, object]:
        if is_draft and self.restore is not None:
            raise ValidationFailed("restoring a version requires a manual save")
        if not is_draft and (self.restore is None) == (self.document is None):
            raise ValidationFailed("supply one worksheet document or one earlier version")
        if self.document is not None:
            validate_document(self.document, is_draft=is_draft)
        return {
            "worksheetId": self.worksheet_id,
            "expectedVersion": self.expected_version,
            "expectedDraftRevision": self.expected_draft,
            "document": self.document,
            "restoreVersion": self.restore,
        }

    def require_current(self, row: WorksheetRow, pending: WorksheetDraftRow | None, *, is_discard: bool) -> None:
        if self.expected_version != row["head"]:
            raise ConflictDetected("worksheet has a newer version")
        if self.expected_draft != (pending["revision"] if pending else None):
            raise ConflictDetected("personal draft has changed")
        if pending and pending["base_version"] != row["head"] and not is_discard:
            raise ConflictDetected("preserve a copy or discard the old draft before updating")


@dataclass(frozen=True)
class AccessibleSheet:
    row: WorksheetRow
    resource: ResourceRow | None
    editable: bool

    def summary(self) -> WorksheetSummary:
        row, item = self.row, self.resource
        return WorksheetSummary(
            id=row["id"],
            name=item["display_name"] if item else row["display_name"],
            projectId=item["project_id"] if item else None,
            folderId=item["folder_id"] if item else None,
            rid=row["resource_rid"],
            head=row["head"],
            updatedAt=row["updated_at"],
            canEdit=self.editable,
        )


def validate_document(document: WorksheetDocument, *, is_draft: bool) -> None:
    if set(document) - {"mode"} != {"sql", "versions", "sampleRows", "limit"}:
        raise ValidationFailed("unexpected worksheet fields")
    sql = document["sql"]
    if (not is_draft and not sql.strip()) or len(sql) > 50000 or "\x00" in sql:
        raise ValidationFailed("a worksheet requires up to 50,000 characters of SQL")
    if "mode" in document:
        _validate_object_document(document)
    _validate_ranges(document["limit"], document["sampleRows"])
    _validate_pins(document["versions"])


def _validate_object_document(doc: WorksheetDocument) -> None:
    if doc.get("mode") != "object" or doc["sampleRows"] is not None or doc["versions"] or doc["limit"] > 1000:
        raise ValidationFailed("object worksheets require live ontology input and a maximum of 1000 rows")


def _validate_ranges(limit: int, sample: int | None) -> None:
    if isinstance(limit, bool) or not 1 <= limit <= 10_000:
        raise ValidationFailed("invalid worksheet result limit")
    if sample is not None and (isinstance(sample, bool) or not 1 <= sample <= 1000):
        raise ValidationFailed("invalid worksheet sample size")


def _validate_pins(versions: dict[str, str]) -> None:
    if len(versions) > 12 or not all(_TABLE.fullmatch(k) and _VERSION.fullmatch(v) for k, v in versions.items()):
        raise ValidationFailed("invalid worksheet version pins")


def history_entry(row: WorksheetRevision) -> WorksheetHistoryEntry:
    return WorksheetHistoryEntry(
        version=row["version"],
        authorUserId=row["author_user_id"],
        restoredFrom=row["restored_from"],
        createdAt=row["created_at"],
    )


def personal_draft(row: WorksheetDraftRow | None) -> PersonalDraft | None:
    if row is None:
        return None
    return PersonalDraft(
        revision=row["revision"], baseVersion=row["base_version"], updatedAt=row["updated_at"], document=row["document"]
    )
