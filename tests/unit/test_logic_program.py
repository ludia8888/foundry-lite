"""Logic's typed graph, nested execution and safety limits run without a database or a model."""

import pytest
from foundry_lite.application.services.aip.logic import compiler, execution, expressions, operations, values
from foundry_lite.application.services.aip.model_catalog import ModelChoice
from foundry_lite.domain.errors import ValidationFailed
from hypothesis import given
from hypothesis import strategies as st

MODEL = ModelChoice(
    "default-completion",
    "fixture",
    "test-model",
    "v1",
    "test",
    "local",
    4096,
    512,
    {},
    ("internal",),
    "none",
    "none",
    True,
)


class NoCalls:
    def invoke(self, call: execution.Invocation) -> execution.Returned:
        raise AssertionError(f"Unexpected {call.block.kind} call")


def ref(key):
    return {"ref": key}


def literal(value):
    return {"literal": value}


def variable(key, value, kind="string"):
    return {"kind": "variable", "name": key, "type": kind, "value": literal(value)}


def program(steps, fields=None, **kw):
    return {"modelAlias": MODEL.alias, "inputs": fields or [], "blocks": steps, "output": steps[-1]["name"], **kw}


def activity():
    condition = {
        "name": "label",
        "kind": "condition",
        "op": "greaterOrEqual",
        "left": ref("amount"),
        "right": literal(1000),
        "yes": {"value": literal("HIGH")},
        "no": {"value": literal("STANDARD")},
    }
    defined = {
        "name": "band",
        "kind": "condition",
        "op": "isEmpty",
        "left": ref("amount"),
        "yes": {"value": literal("UNKNOWN")},
        "no": {"blocks": [condition]},
    }
    return program([defined], [{"type": "double", "required": False, "name": "amount"}])


def run(definition, inputs=None):
    compiled = compiler.compile_program(definition, MODEL)
    machine = execution.Machine(NoCalls())
    result = machine.run(compiled, values.bind(compiled.fields, inputs or {}))
    return result, machine


@pytest.mark.parametrize(
    ("amount", "band"), [(None, "UNKNOWN"), (0, "STANDARD"), (999.9, "STANDARD"), (1000, "HIGH"), (1200, "HIGH")]
)
def test_order_value_band_does_not_execute_the_non_selected_path(amount, band):
    result, machine = run(activity(), {"amount": amount})
    assert result == band
    assert machine.trace[0]["selected"] == ("then" if amount is None else "else")
    assert len(machine.trace) == (1 if amount is None else 2)


@given(st.lists(st.integers(-999, 999), max_size=24))
def test_loop_indexed_values_source_unchanged_and_combined(data):
    steps = [
        {
            "kind": "loop",
            "name": "rows",
            "element": "row",
            "index": "i",
            "source": ref("amounts"),
            "body": {
                "blocks": [{"kind": "transform", "name": "addIndex", "op": "add", "args": [ref("row"), ref("i")]}]
            },
        },
        {"kind": "transform", "name": "total", "op": "sum", "args": [ref("rows")]},
    ]
    definition = program(steps, [{"type": "integer", "name": "amounts", "collection": "array"}])
    total, machine = run(definition, {"amounts": data})
    assert total == sum(i + v for i, v in enumerate(data))
    assert machine.trace[0]["iterations"] == len(data)
    assert "row" not in machine.trace[-1]


@pytest.mark.parametrize("kind", ["constructor", "__proto__", "invalid.name", "later"])
def test_reference_never_reads_unavailable_names(kind):
    with pytest.raises(ValidationFailed):
        expressions.Expression.parse({"ref": kind}, {"known": values.Shape("string")})


def test_type_and_structure_errors_cannot_be_published():
    d = activity()
    d["blocks"][0]["yes"] = {"value": literal(False)}
    assert compiler.check_definition(d, MODEL, is_publishing=False)
    with pytest.raises(ValidationFailed, match="same type"):
        compiler.check_definition(d, MODEL, is_publishing=True)
    for block in [
        variable("amount", 0, "integer"),
        {**variable("first", 0, "integer"), "unexpected": "value"},
        {"name": "run", "kind": "evalCode"},
    ]:
        with pytest.raises(ValidationFailed):
            compiler.compile_program(program([block], d["inputs"]), MODEL)


def test_values_cannot_supply_an_object_or_data_that_is_not_part_of_its_projection():
    shape = values.Shape("object", object_type="Order")
    with pytest.raises(ValidationFailed):
        shape.checked({"objectId": "O-1001"}, "order", is_input=True)
    read = expressions.Expression.parse({"ref": "order", "property": "amount", "type": "double"}, {"order": shape})
    with pytest.raises(ValidationFailed):
        read.read({"order": {"objectId": "O-1001", "properties": {"orderId": "O-1001"}}})
    assert read.read({"order": {"properties": {"amount": 1200}}}) == 1200
    assert (
        expressions.render(
            "cost {{order.amount}}", {"order": {"properties": {"amount": "{{other}}"}}, "other": "private"}
        )
        == "cost {{other}}"
    )


def test_temporal_inputs_and_safe_numbers_are_not_loosely_coerced():
    day = values.Shape("date")
    ts = values.Shape("timestamp")
    assert day.checked("2024-02-29", "d") == "2024-02-29"
    assert ts.checked("2025-01-01T03:30:15+09:00", "t") == "2024-12-31T18:30:15.000000Z"
    for item, raw in [
        (day, "2023-02-29"),
        (ts, "2024-02-29T08:00:00"),
        (values.Shape("integer"), True),
        (values.Shape("double"), float("nan")),
    ]:
        with pytest.raises(ValidationFailed):
            item.checked(raw, "value")
    assert operations.matches(
        "less", ts.checked("2025-01-01T00:00:00Z", "t"), ts.checked("2025-01-01T00:00:00.1Z", "t")
    )


def test_only_selected_branch_executes_nested_blocks():
    forbidden = {"kind": "llm", "name": "fallback", "systemPrompt": "Help", "prompt": "Review", "type": "string"}
    test = {
        "kind": "condition",
        "name": "choice",
        "left": literal(1),
        "op": "equals",
        "right": literal(1),
        "yes": {"value": literal("first")},
        "no": {"blocks": [forbidden]},
    }
    value, machine = run(program([test]))
    assert value == "first" and machine.budget.models == 0


def test_published_id_and_strict_limits_guarantee_bounded_loops():
    source = {"name": "numbers", "type": "integer", "collection": "list"}
    block = {
        "kind": "loop",
        "name": "rows",
        "source": ref("numbers"),
        "element": "entry",
        "index": "position",
        "body": {"blocks": [variable("checked", True, "boolean"), variable("tag", "ok")]},
    }
    d = program([block], [source])
    with pytest.raises(ValidationFailed, match="budget"):
        run(d, {"numbers": list(range(90))})
    with pytest.raises(ValidationFailed, match="size"):
        run(d, {"numbers": list(range(101))})
    with pytest.raises(ValidationFailed, match="Duplicate"):
        values.Shape("object", "set", "Order").checked(["one", "one"], "selection", is_input=True)


def test_math_errors_return_safe_messages_and_record_failure_path():
    steps = [{"kind": "transform", "op": "divide", "name": "ratio", "args": [literal(1), literal(0)]}]
    pen = execution.Machine(NoCalls())
    with pytest.raises(ValidationFailed, match="Division"):
        pen.run(compiler.compile_program(program(steps), MODEL), {})
    assert pen.trace[0]["name"] == "ratio" and pen.trace[0]["status"] == "failed"
    assert pen.trace[0]["code"] == "DIVIDE_BY_ZERO"
    with pytest.raises(ValidationFailed, match="finite"):
        operations.calculate("multiply", [1e308, 1e308])


@pytest.mark.parametrize(
    ("expected", "rule", "passes"),
    [
        ("value", {"kind": "equals", "value": "value"}, True),
        ("value", {"kind": "contains", "value": "al"}, True),
        (2, {"kind": "between", "value": 2, "upper": 3}, True),
        (4, {"kind": "between", "value": 1, "upper": 3}, False),
    ],
)
def test_saved_assertions_check_results(expected, rule, passes):
    assert execution.test_passes(expected, rule) == passes


@pytest.mark.parametrize(
    "broken",
    [
        {"blocks": [{"name": "one", "kind": "variable", "type": "string", "value": {"literal": [[1]]}}]},
        {"inputs": [{"name": [], "type": "object"}]},
        {"inputs": [{"name": "obj", "type": "object", "properties": [["x"]]}]},
        {"tests": [{"name": {}, "inputs": {}}]},
        {"tests": [{"name": "one", "inputs": {"data": {"key": 1}}}]},
        {"blocks": [{"name": "x", "kind": "llm", "type": "string", "prompt": "ok", "systemPrompt": []}]},
        {
            "blocks": [
                {"name": "x", "kind": "llm", "type": "string", "prompt": "", "systemPrompt": "", "tools": [False]}
            ]
        },
        {"blocks": [{"kind": "transform", "name": "x", "op": "add", "args": ["1"]}]},
        {
            "blocks": [
                {
                    "kind": "loop",
                    "name": "x",
                    "element": "el",
                    "index": "i",
                    "source": ref("unknown"),
                    "body": {"blocks": [0]},
                }
            ]
        },
        {
            "blocks": [
                {"kind": "condition", "name": "x", "op": "isEmpty", "left": ref("a"), "yes": {"value": []}, "no": {}}
            ]
        },
        {"blocks": [{"kind": "unsupported", "name": "x"}]},
        {"output": ["x"]},
    ],
)
def test_malformed_drafts_rejected_even_after_an_earlier_incomplete_step(broken):
    result = {**activity(), **broken}
    result["blocks"].insert(0, {**variable("not_ready", ""), "value": ref("not_defined")})
    with pytest.raises(ValidationFailed):
        compiler.check_definition(result, MODEL, is_publishing=False)


def test_incomplete_drafts_allow_empty_references_without_running_them():
    draft = program([{**variable("total", ""), "value": ref("")}])
    assert compiler.check_definition(draft, MODEL, is_publishing=False)
    with pytest.raises(ValidationFailed):
        compiler.check_definition(draft, MODEL, is_publishing=True)


def test_draft_diagnostic_redacts_private_error_content(monkeypatch):
    def reject(*_args, **_kwargs):
        raise ValidationFailed("Invalid value. Bearer private-sample-marker")

    monkeypatch.setattr(compiler, "compile_program", reject)
    issues = compiler.check_definition(activity(), MODEL, is_publishing=False)
    assert len(issues) == 1 and "private-sample-marker" not in issues[0]
    assert execution.diagnostic(ValidationFailed("Bearer private-sample-marker")) == "VALIDATION_FAILED"
