"""Thread retention, instruction and document choices at the authorization boundary."""

from datetime import UTC, datetime, timedelta

import pytest
from foundry_lite.application.services.aip.thread_settings import (
    DEFAULT_PROMPT,
    THREADS,
    customize,
    require_active,
    retention,
    selection,
    validate_options,
)
from foundry_lite.domain.errors import NotFound, PermissionDenied, ValidationFailed


def test_model_choices_preserve_the_registered_file_and_order_of_selected_versions() -> None:
    source: dict[str, object] = {"systemPrompt": "builtin", "citations": True, "temperature": 0}
    chosen = {"mode": "relevant", "versionIds": ["v2", "v1"]}
    options = {"pdfContext": chosen, "instructions": "  Only answer from the policy.  ", "temperature": 0.4}
    validate_options("threads", THREADS, options)
    assert selection(options).ids == ("v2", "v1")
    assert customize(source, options) == {
        "systemPrompt": "Only answer from the policy.",
        "temperature": 0.4,
        "pdfContext": chosen,
        "citations": True,
    }
    assert customize(source, {"instructions": "   "})["systemPrompt"] == DEFAULT_PROMPT
    assert source == {"systemPrompt": "builtin", "citations": True, "temperature": 0}


@pytest.mark.parametrize(
    "option",
    [
        {"temperature": -0.01},
        {"temperature": 1.01},
        {"temperature": True},
        {"temperature": float("nan")},
        {"instructions": "a" * 12001},
        {"pdfContext": {"versionIds": ["a"] * 2}},
        {"pdfContext": {"versionIds": list("123456789")}},
    ],
)
def test_model_options_reject_overlong_duplicate_or_invalid_inputs(option: dict[str, object]) -> None:
    with pytest.raises(ValidationFailed):
        validate_options("threads", THREADS, option)


def test_published_chatbots_allow_a_retention_choice_only_on_the_threads_channel() -> None:
    validate_options("threads", "published", {"retention": "indefinite"})
    with pytest.raises(ValidationFailed):
        validate_options("threads", "published", {"temperature": 0})
    with pytest.raises(PermissionDenied):
        validate_options("assist", THREADS, None)
    with pytest.raises(PermissionDenied):
        validate_options("preview", "draft", {})
    with pytest.raises(ValidationFailed):
        selection({"searchDocuments": True, "pdfContext": {"versionIds": ["version"]}})


def test_expiry_uses_last_activity_and_enforces_the_default_when_not_specified() -> None:
    cutoff = datetime.now(UTC) - timedelta(days=1)
    assert retention({}) == "24h"
    require_active((cutoff + timedelta(hours=1)).isoformat(), {})
    with pytest.raises(NotFound):
        require_active(cutoff.isoformat(), {})
    require_active((cutoff - timedelta(days=365)).isoformat(), {"retention": "indefinite"})
