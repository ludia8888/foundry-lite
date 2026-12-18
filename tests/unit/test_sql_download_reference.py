"""The request identity protects exactly one actor and contains no raw request key."""

import pytest
from foundry_lite.application.services.sql_studio_results import download_reference
from foundry_lite.domain.errors import ValidationFailed


def test_export_reference_is_stable_per_actor_and_rejects_invalid_keys() -> None:
    key = "private-export-key"
    first = download_reference("reader", key)
    assert first == download_reference("reader", key)
    assert first != download_reference("another", key)
    assert first != download_reference("reader", key + "2")
    assert key not in first and "reader" not in first
    assert download_reference("reader", "x" * 200)
    for invalid in (" ", "", "x" * 201):
        with pytest.raises(ValidationFailed):
            download_reference("reader", invalid)
