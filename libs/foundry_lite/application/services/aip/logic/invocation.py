"""One bounded graph of Logic calls. No database lock is held during inference or function execution."""

from __future__ import annotations

import time
from dataclasses import dataclass, field

from foundry_lite.application.ports import TransactionManager
from foundry_lite.application.services.aip.logic import execution, run_plan, values
from foundry_lite.application.services.aip.logic.access import Guard
from foundry_lite.application.services.aip.logic.function_reads import FunctionReads
from foundry_lite.application.services.aip.logic.model_block import Runtime
from foundry_lite.application.services.aip.model_catalog import ModelChoice
from foundry_lite.application.services.aip.studio_validation import Payload, Values, bounded, number, records
from foundry_lite.domain.errors import ConflictDetected, FoundryLiteError, ValidationFailed


@dataclass(frozen=True)
class Frame:
    """The current function sees only its own object inputs."""

    choice: run_plan.Selected
    sources: list[Payload]
    previous_model: str | None = None


@dataclass
class Calls:
    """Per-run capability dispatcher with a shared deadline, stack and dependency list."""

    guard: Guard
    engine: TransactionManager
    model: Runtime
    models: tuple[ModelChoice, ...]
    session: str
    ticket: str
    machine: execution.Machine = field(init=False)
    frames: list[Frame] = field(default_factory=list)
    run_ids: list[str] = field(default_factory=list)
    evidence: list[Payload] = field(default_factory=list)
    dependencies: list[Payload] = field(default_factory=list)

    def __post_init__(self) -> None:
        self.machine = execution.Machine(self)

    def _sources(self) -> list[Payload]:
        """Deduplicate by exact projection, retaining each distinct version."""
        by_id = {str(item["contextId"]): item for item in self.evidence}
        if len(by_id) > 32:
            raise ValidationFailed("Too many distinct sources")
        return list(by_id.values())

    def _check_active(self) -> None:
        """Stop before another external call after cancellation, revocation or source drift."""
        with self.engine.begin() as conn:
            current = self.guard.read_execution(conn, self.session)
            if current.row["active_run_id"] != self.ticket:
                raise ConflictDetected("Run no longer active")
            self.guard.check(conn, current.pin, {"dependencies": self.dependencies})
            self.guard.journal.reader.verify_session_sources(self.guard.ctx, {"sources": self._sources()})

    def invoke(self, call: execution.Invocation) -> execution.Returned:
        self._check_active()
        ctx = self.guard.ctx
        frame = self.frames[-1]
        if call.block.kind == "llm":
            result = self.model.run(ctx, call, frame.choice, self.session, frame.sources, self.evidence, self.run_ids)
            self.frames[-1] = Frame(frame.choice, frame.sources, self.run_ids[-1])
            return result
        if call.block.kind == "logic":
            return self._nested(call)
        if call.block.kind == "function":
            config = call.block.settings
            dep = self.guard.ontology.version(ctx, str(config["function"]), str(config["version"]))
            self.dependencies.append(dep)
            sources: list[Payload] = []
            reads = FunctionReads(self.guard.journal.reader, call.named, sources)
            returned = self.guard.ontology.function(ctx, call, dep, reads)
            self.evidence.extend(sources)
            frame.sources.extend(sources)
            return returned
        if call.block.kind == "action" and len(self.frames) == 1:
            return self.guard.ontology.action(ctx, call, frame.previous_model)
        raise ValidationFailed("A called function cannot stage actions")

    def _pin(self, config: Values) -> run_plan.Selected:
        with self.engine.begin() as conn:
            pin = self.guard.publication(conn, str(config["ref"]), number(config["version"], "version"))
        if len(self.frames) >= 5 or any(f.choice.pin.row["id"] == pin.row["id"] for f in self.frames):
            raise ValidationFailed("Recursive or excessively nested Logic call")
        selected = run_plan.selected(pin, self.models)
        self.dependencies.append(selected.receipt())
        return selected

    def _nested(self, call: execution.Invocation) -> execution.Returned:
        choice = self._pin(call.block.settings)
        if choice.program.shape != call.block.shape:
            raise ValidationFailed("The return type of the called function does not match")
        args = values.bind(choice.program.fields, call.named)
        inputs, header = run_plan.hydrate(self.guard.journal.reader, self.guard.ctx, choice.program, args)
        sources = list(records(header, "sources"))
        self.evidence.extend(sources)
        self.frames.append(Frame(choice, sources))
        try:
            result = self.machine.run(choice.program, inputs, prefix=call.path + ".")
            return execution.Returned(result, {"callee": choice.receipt()})
        finally:
            self.frames.pop()

    def _edits(self, output: object) -> list[Payload]:
        """Only a returned, executed proposal may be reviewed. Ignore intermediate and unselected plans."""
        items = records({"edits": output}, "edits", limit=execution.MAX_EDITS)
        seen: set[str] = set()
        for item in items:
            key = str(item.get("path"))
            if item not in self.machine.proposals or key in seen:
                raise ValidationFailed("Choose a unique, validated Apply action result")
            seen.add(key)
        return list(items)

    def evaluate(self, plan: run_plan.Prepared) -> Payload:
        """Keep prior successful step results for the debugger even on a failed step."""
        started = time.monotonic()
        self.frames = [Frame(plan.selected, list(records(plan.first, "sources")))]
        result: Payload = {}
        try:
            value = self.machine.run(plan.selected.program, plan.inputs)
            edits = self._edits(value) if plan.selected.program.shape.kind == "edits" else []
            result.update(output=value, edits=edits)
            if plan.expectation is not None:
                result["passed"] = execution.test_passes(value, plan.expectation)
        except FoundryLiteError as exc:
            result = {"reason": execution.diagnostic(exc)}
        result.update(
            trace=self.machine.trace,
            dependencies=self.dependencies,
            sources=self._sources(),
            elapsedMs=round((time.monotonic() - started) * 1000, 2),
            modelRuns=self.run_ids,
            blockCount=self.machine.budget.steps,
        )
        return _fit(result)


def _fit(result: Payload) -> Payload:
    """Reserve space for verified ledger metadata. Never drop provenance or silently clip the final value."""
    try:
        bounded(result, 208000)
        return result
    except ValidationFailed:
        result.update(trace=[], truncated=True)
    try:
        bounded(result, 208000)
        return result
    except ValidationFailed:
        return {"reason": "result_too_large"}
