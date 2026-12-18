"""Validation boundaries for private scratch content, durable worksheet versions and version pins."""

import pytest
from foundry_lite.application.ports.sql_worksheet_repository import WorksheetDocument
from foundry_lite.application.services.sql_worksheet_documents import (
    WorksheetChange,
    WorksheetTarget,
    validate_document,
)
from foundry_lite.domain.errors import ValidationFailed


def document(sql: str = "SELECT 1") -> WorksheetDocument:
    return WorksheetDocument(sql=sql, sampleRows=1000, limit=1000, versions={"clean.orders": "version_1"})


def test_blank_personal_draft_can_survive_a_session_but_cannot_become_a_saved_version() -> None:
    validate_document(document("  "), is_draft=True)
    with pytest.raises(ValidationFailed):
        validate_document(document("  "), is_draft=False)
    validate_document(document("x" * 50_000), is_draft=False)
    for sql in ("x" * 50_001, "select\x001"):
        with pytest.raises(ValidationFailed):
            validate_document(document(sql), is_draft=True)


def test_worksheet_pin_count_and_identifier_validation() -> None:
    doc = document()
    doc["versions"] = {f"sales.table_{index}": f"v-{index}" for index in range(12)}
    validate_document(doc, is_draft=False)
    doc["versions"]["extra.table"] = "v1"
    with pytest.raises(ValidationFailed):
        validate_document(doc, is_draft=True)
    for ref, version in (("missing_namespace", "v1"), ("clean.orders", "../v1"), ("clean.orders", ""), ("a.b.c", "v1")):
        with pytest.raises(ValidationFailed):
            validate_document({**doc, "versions": {ref: version}}, is_draft=False)


def test_project_folder_requires_project_and_manual_save_has_one_content_source() -> None:
    assert WorksheetTarget("  Summary  ").request()["name"] == "Summary"
    with pytest.raises(ValidationFailed):
        WorksheetTarget("Orders", folder_id="folder").request()
    with pytest.raises(ValidationFailed):
        WorksheetChange("id", 2, None, document(), 1).request(is_draft=False)
    with pytest.raises(ValidationFailed):
        WorksheetChange("id", 2, None, None, 1).request(is_draft=True)
    with pytest.raises(ValidationFailed):
        WorksheetChange("id", 2, None, None).request(is_draft=False)
