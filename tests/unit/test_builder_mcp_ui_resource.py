"""Hosted confirmation resources must not reuse a stale asset cache key."""

from __future__ import annotations

import hashlib
from pathlib import Path

import pytest
from foundry_lite.domain.errors import NotFound, ValidationFailed
from foundry_lite_api.builder_mcp_ui import (
    BUILDER_CONFIRMATION_RESOURCE_URI,
    DOMAIN_OS_RESOURCE_URI,
    _snapshot,
    builder_resource_descriptor,
    read_builder_resource,
)


def test_builder_confirmation_uri_matches_asset_hash_and_preserves_old_conversations() -> None:
    result = read_builder_resource({"uri": BUILDER_CONFIRMATION_RESOURCE_URI})
    html = result["contents"][0]["text"]
    digest = hashlib.sha256(html.encode()).hexdigest()[:12]
    assert BUILDER_CONFIRMATION_RESOURCE_URI.endswith(f"-{digest}.html")
    assert builder_resource_descriptor()["uri"] == BUILDER_CONFIRMATION_RESOURCE_URI
    legacy = read_builder_resource({"uri": "ui://foundry-lite/builder-confirmation-v1.html"})
    assert legacy["contents"][0]["text"] == html


@pytest.mark.parametrize(
    ("current", "previous"),
    [
        (BUILDER_CONFIRMATION_RESOURCE_URI, "ui://foundry-lite/builder-confirmation-v2-670562894313.html"),
        (DOMAIN_OS_RESOURCE_URI, "ui://foundry-lite/domain-os-studio-v1-5d004c778e45.html"),
    ],
)
def test_widget_cache_keys_and_known_legacy_conversations(current: str, previous: str) -> None:
    active = read_builder_resource({"uri": current})["contents"][0]
    assert current.endswith("-" + hashlib.sha256(active["text"].encode()).hexdigest()[:12] + ".html")
    assert current != previous
    assert read_builder_resource({"uri": previous})["contents"] == [{**active, "uri": previous}]
    with pytest.raises(NotFound):
        read_builder_resource({"uri": previous.removesuffix(".html") + "extra.html"})


def test_snapshot_hash_covers_injected_runtime_and_serves_the_same_bytes(tmp_path: Path) -> None:
    template = tmp_path / "index.html"
    runtime = tmp_path / "client.js"
    template.write_text("<script>/*__FOUNDRY_LITE_MCP_OSDK__*/</script>", encoding="utf-8")
    absent = _snapshot("sample", template, runtime)
    with pytest.raises(NotFound):
        absent.read(absent.uri)
    runtime.write_text("first()", encoding="utf-8")
    first = _snapshot("sample", template, runtime)
    runtime.write_text("second()", encoding="utf-8")
    second = _snapshot("sample", template, runtime)
    assert first.uri != second.uri
    assert first.read(first.uri) == "<script>first()</script>"
    assert second.read(second.uri) == "<script>second()</script>"
    template.write_text("no runtime marker", encoding="utf-8")
    invalid = _snapshot("sample", template, runtime)
    with pytest.raises(ValidationFailed):
        invalid.read(invalid.uri)
