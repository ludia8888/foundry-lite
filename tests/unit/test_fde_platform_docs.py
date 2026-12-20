"""Regression tests for document budgets after the MCP tool adds its metadata."""

from __future__ import annotations

import json

import pytest
from foundry_lite.application.services.aip.fde_platform_docs import fit_document_response, load_official_tool_document
from foundry_lite.application.services.aip.fde_tool_result import tool_output_size


def _size(payload: dict[str, object]) -> int:
    return len(json.dumps(payload, ensure_ascii=True, sort_keys=True, separators=(",", ":")).encode())


@pytest.mark.parametrize(
    "tool_id,topic", [("get_ml_documentation", "models"), ("get_spark_profile_documentation", "profiles")]
)
def test_status_document_fits_mcp_budget_with_tool_metadata(tool_id: str, topic: str) -> None:
    payload = load_official_tool_document(tool_id, topic)
    result = fit_document_response(payload, 65_536)
    assert 0 < _size(result) == tool_output_size(result) <= 65_536
    assert result["topic"] == topic
    assert result["toolId"] == tool_id
    assert result["id"] == "implementation-status"
    assert result["content"]
    assert result["contentCharacters"] == len(str(result["content"]))
    assert str(payload["content"]).startswith(str(result["content"]))


@pytest.mark.parametrize("cutoff", [1, 9, 10, 99, 100])
def test_multibyte_and_escaped_content_preserves_the_longest_whole_prefix(cutoff: int) -> None:
    text = '가😀"\n\\' * 40
    original: dict[str, object] = {
        "topic": "운영 모델",
        "content": text,
        "contentCharacters": len(text),
        "isTruncated": False,
    }
    expected = {**original, "content": text[:cutoff], "contentCharacters": cutoff, "isTruncated": True}
    assert fit_document_response(original, _size(expected)) == expected
    assert fit_document_response(original, _size(original)) == original
    assert original["content"] == text and original["isTruncated"] is False


def test_metadata_overflow_and_non_document_results_remain_subject_to_broker_rejection() -> None:
    samples: tuple[dict[str, object], ...] = (
        {"content": "한", "contentCharacters": 1, "isTruncated": False, "topic": "x" * 1000},
        {"items": ["x" * 1000]},
    )
    for payload in samples:
        assert fit_document_response(payload, 100) is payload
        assert tool_output_size(payload) > 100
