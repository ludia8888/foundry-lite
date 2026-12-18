"""Named-port join options must agree across validation, compilation and preview."""

from __future__ import annotations

import pytest
from foundry_lite.application.services.pipeline_compiler_service import _generated_sql
from foundry_lite.application.services.pipeline_graph_model import validate_pipeline_graph
from foundry_lite.application.services.pipeline_graph_normalizer import normalize_pipeline_graph
from foundry_lite.application.services.pipeline_join_options import MAX_JOIN_FIELDS, MAX_JOIN_KEYS, join_options
from foundry_lite.application.services.pipeline_preview_joins import join_rows
from foundry_lite.domain.errors import ValidationFailed

_CONFIG: dict[str, object] = {
    "leftKey": "account",
    "rightKey": "acct",
    "joinType": "full outer",
    "additionalKeys": [{"leftKey": "country", "rightKey": "location"}],
    "joinColumns": [
        {"side": "left", "source": "line", "name": "line"},
        {"side": "right", "source": "code", "name": "ledger_code"},
    ],
}


def _graph(config: dict[str, object]) -> dict[str, object]:
    def source(name: str, names: list[str]) -> dict[str, object]:
        return {
            "id": name,
            "type": "dataset",
            "data": {"datasetRef": "raw." + name, "schema": [{"name": key, "type": "string"} for key in names]},
        }

    return {
        "nodes": [
            source("a", ["account", "country", "line"]),
            source("b", ["acct", "location", "code"]),
            {"id": "j", "type": "join", "data": {"outputDatasetRef": "work.paired", **config}},
            {"id": "out", "type": "output_dataset", "data": {"outputDatasetRef": "clean.paired"}},
        ],
        "edges": [{"source": "a", "target": "j"}, {"source": "b", "target": "j"}, {"source": "j", "target": "out"}],
    }


def test_two_equality_keys_and_projected_outer_columns_keep_stronger_security() -> None:
    graph = _graph(_CONFIG)
    assert validate_pipeline_graph(graph)["valid"] is True
    assert validate_pipeline_graph(normalize_pipeline_graph(graph))["valid"] is True
    sql = _generated_sql("join", _CONFIG, {"a": "raw.a", "b": "raw.b"})
    assert 'left_input."account" = right_input."acct" AND left_input."country" = right_input."location"' in sql
    assert 'right_input."code" AS "ledger_code"' in sql
    restricted = {"classification": "restricted"}
    internal = {"classification": "internal"}
    rows = join_rows(
        [
            {"account": "X", "country": "KR", "line": 1, "securityEnvelope": restricted},
            {"account": "X", "country": None, "line": 2},
            {"account": "X", "country": "NL", "line": 3},
        ],
        [
            {"acct": "X", "location": "KR", "code": "AP", "securityEnvelope": internal},
            {"acct": "X", "location": None, "code": "ZZ"},
        ],
        join_options(_CONFIG),
        "full outer",
    )
    assert rows == [
        {"line": 1, "ledger_code": "AP", "securityEnvelope": restricted},
        {"line": 2, "ledger_code": None},
        {"line": 3, "ledger_code": None},
        {"line": None, "ledger_code": "ZZ"},
    ]


@pytest.mark.parametrize(
    "patch",
    [
        {"additionalKeys": "x"},
        {"additionalKeys": [{"leftKey": "account", "rightKey": "acct"}]},
        {"additionalKeys": [{"leftKey": "country", "rightKey": "location", "operator": "or"}]},
        {"additionalKeys": [{"leftKey": "country", "rightKey": "a + b"}]},
        {"additionalKeys": [{}] * MAX_JOIN_KEYS},
        {"joinColumns": None},
        {"joinColumns": []},
        {"joinColumns": [{}] * (MAX_JOIN_FIELDS + 1)},
        {"joinColumns": [1]},
        {"joinColumns": [{"side": "other", "source": "line", "name": "x"}]},
        {"joinColumns": [{"side": "left", "source": "line", "name": "securityEnvelope"}]},
        {"joinColumns": [{"side": "right", "source": "securityEnvelope", "name": "x"}]},
        {"joinColumns": [{"side": "left", "source": "line", "name": "a.b"}]},
        {
            "joinColumns": [
                {"side": "left", "source": "line", "name": "X"},
                {"side": "right", "source": "code", "name": "x"},
            ]
        },
    ],
)
def test_invalid_join_options_are_rejected_before_execution(patch: dict[str, object]) -> None:
    config = {**_CONFIG, **patch}
    graph = _graph(config)
    for candidate in [graph, normalize_pipeline_graph(graph)]:
        assert validate_pipeline_graph(candidate)["valid"] is False
    with pytest.raises(ValidationFailed):
        _generated_sql("join", config, {"a": "raw.a", "b": "raw.b"})
    with pytest.raises(ValidationFailed):
        join_options(config)


def test_additional_match_and_selected_columns_must_exist_on_the_exact_side() -> None:
    graph = _graph(
        {
            **_CONFIG,
            "additionalKeys": [{"leftKey": "location", "rightKey": "country"}],
            "joinColumns": [{"side": "left", "source": "code", "name": "x"}],
        }
    )
    for candidate in [graph, normalize_pipeline_graph(graph)]:
        result = validate_pipeline_graph(candidate)
        assert result["valid"] is False
        assert {e["column"] for e in result["errors"] if e["code"] == "join_key_missing"} == {
            "country",
            "location",
            "code",
        }


def test_null_safety_is_explicitly_selectable_for_each_key() -> None:
    config = {**_CONFIG, "additionalKeys": [{"leftKey": "country", "rightKey": "location", "nullSafe": True}]}
    options = join_options(config)
    assert "IS NOT DISTINCT FROM" in options.predicate_sql()
    assert join_rows(
        [{"account": "Y", "country": None, "line": "ok"}, {"account": None}],
        [{"acct": "Y", "location": None, "code": "yy"}, {"acct": None}],
        options,
        "inner",
    ) == [{"line": "ok", "ledger_code": "yy"}]
    for invalid in ["true", None, 1]:
        with pytest.raises(ValidationFailed, match="boolean"):
            join_options({**config, "nullSafe": invalid})


def test_join_validation_redacts_embedded_credentials(monkeypatch: pytest.MonkeyPatch) -> None:
    def invalid(_config: object) -> None:
        raise ValidationFailed("invalid option password=redaction-fixture")

    monkeypatch.setattr("foundry_lite.application.services.pipeline_join_options.join_options", invalid)
    for graph in [_graph(_CONFIG), normalize_pipeline_graph(_graph(_CONFIG))]:
        validation = validate_pipeline_graph(graph)
        [issue] = [entry for entry in validation["errors"] if entry["code"] == "join_config_invalid"]
        assert issue["message"] == "***MASKED***"
        assert "redaction-fixture" not in issue["message"]
