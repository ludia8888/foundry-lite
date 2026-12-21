"""Interpreter for compiled Logic. Evaluation is bounded and never applies an Ontology edit."""

from __future__ import annotations

import json
import time
from dataclasses import dataclass, field
from typing import Protocol

from foundry_lite.application.services.aip.logic import operations
from foundry_lite.application.services.aip.logic.block_types import EDITS
from foundry_lite.application.services.aip.logic.program import Block, Path, Program
from foundry_lite.application.services.aip.logic.values import MAX_ITEMS
from foundry_lite.application.services.aip.studio_validation import Payload, Values, bounded, records
from foundry_lite.domain.error_redaction import scrub_error_text
from foundry_lite.domain.errors import FoundryLiteError, ValidationFailed

MAX_STEPS = 160
MAX_MODEL_CALLS = 6
MAX_FNS = 16
MAX_EDITS = 20
MAX_DETAILS = 95_000


@dataclass(frozen=True)
class Invocation:
    """Resolved, typed values passed to one external capability."""

    block: Block
    path: str
    args: tuple[object, ...]
    named: Payload


@dataclass(frozen=True)
class Returned:
    """A result plus optional private debugging information."""

    value: object
    details: Payload = field(default_factory=dict)


class Capabilities(Protocol):
    """A Logic run may read permitted data, run models/functions or stage a proposal."""

    def invoke(self, call: Invocation) -> Returned: ...


@dataclass
class Budget:
    """Shared with called functions and nested branches; never reset per iteration."""

    deadline: float = field(default_factory=lambda: time.monotonic() + 360)
    steps: int = 0
    models: int = 0
    functions: int = 0
    edits: int = 0
    details: int = 0

    def enter(self, kind: str) -> None:
        self.steps += 1
        self.models += int(kind == "llm")
        self.functions += int(kind in {"function", "logic"})
        self.edits += int(kind == "action")
        if self.steps > MAX_STEPS or time.monotonic() >= self.deadline:
            raise ValidationFailed("Execution budget exhausted")
        if self.models > MAX_MODEL_CALLS:
            raise ValidationFailed("Too many model calls")
        if self.functions > MAX_FNS or self.edits > MAX_EDITS:
            raise ValidationFailed("Too many function calls or proposed edits")

    def debug(self, row: Payload, detail: Values) -> None:
        data = json.dumps(detail, ensure_ascii=False, separators=(",", ":"))
        size = len(data.encode("utf8"))
        if size + self.details > MAX_DETAILS or size > 24000:
            row["truncated"] = True
            return
        self.details += size
        row.update(detail)


def test_passes(result: object, check: Values) -> bool:
    """Evaluate a user-authored unit test against the actual return value."""
    op = check.get("kind", "succeeds")
    expected = check.get("value")
    if op == "equals":
        return result == expected
    if op == "contains":
        return isinstance(result, str) and str(expected) in result
    if op == "between":
        return isinstance(result, (float, int)) and float(str(expected)) <= result <= float(str(check["upper"]))
    return op == "succeeds"


@dataclass
class Machine:
    """Walk selected paths in order. Nested variables are local, while execution budgets and logs are shared."""

    capabilities: Capabilities
    budget: Budget = field(default_factory=Budget)
    trace: list[Payload] = field(default_factory=list)
    proposals: list[Payload] = field(default_factory=list)

    def run(self, program: Program, inputs: Values, *, prefix: str = "") -> object:
        values = dict(inputs)
        for block in program.steps:
            self._execute(block, values, prefix)
        value = values[program.output]
        if value is None:
            raise ValidationFailed("The selected output has no value")
        bounded(value, 48000)
        return value

    def _execute(self, block: Block, state: Payload, prefix: str) -> None:
        self.budget.enter(block.kind)
        address = prefix + block.key
        step: Payload = {"path": address, "name": block.key, "kind": block.kind, "status": "running"}
        self.trace.append(step)
        started = time.monotonic()
        try:
            args = tuple(item.read(state) for item in block.args)
            params = {key: value.read(state) for key, value in block.named}
            call = Invocation(block, address, args, params)
            returned = self._step(call, state)
            value = block.shape.checked(returned.value, block.key) if returned.value is not None else None
            bounded(value, 48000)
            state[block.key] = value
            step["status"] = "succeeded"
            self.budget.debug(
                step, {"arguments": list(args), "parameters": params, "output": value, **returned.details}
            )
        except FoundryLiteError as exc:
            step.update(status="failed", code=diagnostic(exc))
            raise
        finally:
            step["elapsedMs"] = round((time.monotonic() - started) * 1000, 2)

    def _path(self, path: Path, outer: Values, prefix: str) -> object:
        nested = dict(outer)
        for block in path.steps:
            self._execute(block, nested, prefix)
        return path.value.read(nested)

    def _step(self, call: Invocation, state: Values) -> Returned:
        kind = call.block.kind
        if kind in {"variable", "property"}:
            return Returned(call.args[0])
        if kind == "transform":
            op = str(call.block.settings["op"])
            return Returned(operations.calculate(op, list(call.args)), {"operation": op})
        if kind == "condition":
            return self._condition(call, state)
        if kind == "loop":
            return self._loop(call, state)
        answer = self.capabilities.invoke(call)
        if kind == "action":
            proposals = records({"edits": answer.value}, "edits", limit=1)
            if len(proposals) != 1 or proposals[0].get("applied") is not False:
                raise ValidationFailed("Expected one unapplied edit")
            self.proposals.extend(proposals)
        return answer

    def _condition(self, call: Invocation, state: Values) -> Returned:
        test = str(call.block.settings["op"])
        if not call.args:
            raise ValidationFailed("A condition requires a left operand")
        left = call.args[0]
        right = call.args[1] if len(call.args) > 1 else None
        chosen = operations.matches(test, left, right)
        branch = call.block.paths[0 if chosen else 1]
        path = "then" if chosen else "else"
        result = self._path(branch, state, call.path + "." + path + ".")
        return Returned(result, {"operation": test, "selected": path})

    def _loop(self, call: Invocation, state: Values) -> Returned:
        values = call.args[0]
        if not isinstance(values, list) or len(values) > MAX_ITEMS:
            raise ValidationFailed("Expected a bounded collection")
        element = str(call.block.settings["element"])
        index = str(call.block.settings["index"])
        output: list[object] = []
        for i, item in enumerate(values):
            local = {**state, element: item, index: i}
            value = self._path(call.block.paths[0], local, f"{call.path}[{i}].")
            if call.block.shape == EDITS:
                output.extend(records({"edits": value}, "edits", limit=MAX_EDITS))
            else:
                output.append(value)
            bounded(output, 48000)
        return Returned(output, {"iterations": len(values), "element": element, "index": index})


# Only a closed set of safe error categories may leave a block. Provider messages,
# arguments, missing resources and user-controlled details remain out of the trace.
_ERRORS = {
    "Division by zero": "DIVIDE_BY_ZERO",
    "Execution budget exhausted": "STEP_LIMIT",
    "Too many model calls": "MODEL_LIMIT",
    "Too many function calls or proposed edits": "CALL_LIMIT",
    "The calculated number is not finite": "NUMBER_OVERFLOW",
    "Property unavailable on the permitted object": "PROPERTY_UNAVAILABLE",
    "The model did not return a permitted response": "MODEL_OUTPUT_REJECTED",
    "A transform argument is missing": "MISSING_ARGUMENT",
    "Cannot select a value from an empty list": "EMPTY_COLLECTION",
    "Select an output property from this function": "OUTPUT_FIELD_REQUIRED",
    "The selected output has no value": "EMPTY_RESULT",
    "Action does not meet the current submission criteria": "ACTION_INVALID",
}


def diagnostic(exc: FoundryLiteError) -> str:
    """Bounded machine-readable diagnostics for the source editor."""
    return _ERRORS.get(scrub_error_text(exc.message), exc.code)
