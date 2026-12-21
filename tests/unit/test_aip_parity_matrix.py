"""Keep public design references traceable to the checkout and a reproducible test."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PREFIX = "https://www.palantir.com/docs/foundry/"


def test_aip_coverage_records_limitations_and_reproducible_evidence() -> None:
    matrix = json.loads((ROOT / "docs/aip-parity-matrix.json").read_text(encoding="utf-8"))
    sources = matrix["officialSources"]
    rows = matrix["capabilities"]
    ids = {row["id"] for row in rows}
    assert {"model-selection", "agent-authoring", "agent-sessions"} <= ids
    assert len(ids) == len(rows)
    for item in rows:
        assert item["status"] == "partial" and item["gaps"] and all(gap.strip() for gap in item["gaps"]), item["id"]
        assert item["behavior"].strip() and item["observed"].strip()
        assert item["sources"] and item["implementation"] and item["evidence"]
        for key in item["sources"]:
            assert sources[key] == PREFIX + key + "/"
        for target in item["implementation"] + item["evidence"]:
            file = (ROOT / target).resolve()
            assert file.is_relative_to(ROOT) and file.is_file(), target
        assert any(test.startswith("tests/") for test in item["evidence"])
        if item.get("route"):
            assert item["route"].startswith("/") and item["visualComparison"].strip()
            assert any("e2e-foundry/" in test for test in item["evidence"])
