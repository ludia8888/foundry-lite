"""Prepare immutable turns and validate session transitions before a model call is reserved."""

from __future__ import annotations

from dataclasses import dataclass

from foundry_lite.application.services.aip import studio_access as access
from foundry_lite.application.services.aip.agent_runtime_ledger import new_ai_run_id
from foundry_lite.application.services.aip.model_catalog import ModelChoice, select_model
from foundry_lite.application.services.aip.studio_agent_definition import check_definition
from foundry_lite.application.services.aip.studio_context import ContextReader
from foundry_lite.application.services.aip.studio_events import (
    MAX_EVENTS,
    EncryptedWrites,
    SessionCommand,
    StartSession,
    StudioSession,
    session_row,
)
from foundry_lite.application.services.aip.studio_journal import Step
from foundry_lite.application.services.aip.studio_preview import pin_preview, thread_pin
from foundry_lite.application.services.aip.studio_run import PendingTurn, previous_messages, prompt_message
from foundry_lite.application.services.aip.studio_validation import Payload, json_record
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, ValidationFailed


@dataclass
class Intent:
    """A command reservation whose pending turn exists only for the first accepted delivery."""

    command: StartSession | SessionCommand
    writes: EncryptedWrites
    models: tuple[ModelChoice, ...]
    pending: PendingTurn | None = None


def _model(intent: Intent, pin: access.Binding) -> ModelChoice:
    """Check the pinned alias and revision against the current authorized model choices."""
    model = pin.snapshot["model_pin"]
    return select_model(intent.models, str(model["alias"]), expected=model)


def control_step(cmd: SessionCommand, row: StudioSession, history: list[Payload]) -> Step:
    """Validate cancellation or feedback against the actual event history."""
    if cmd.operation == "cancel":
        if row["status"] in {"completed", "cancelled"}:
            raise ConflictDetected("Session is already closed")
        return Step("sessionCancelled", "cancelled", row["active_run_id"], {}, {})
    if row["status"] in {"running", "cancelled"}:
        raise ConflictDetected("Cannot leave feedback now")
    if not any(e["sequence"] == cmd.target and e["type"] == "assistantMessage" for e in history):
        raise ValidationFailed("Select an assistant response")
    return Step(
        "feedback",
        row["status"],
        None,
        {"target": cmd.target, "rating": cmd.rating, "message": cmd.message},
        {"target": cmd.target, "rating": cmd.rating},
    )


def new_message(cmd: SessionCommand, row: StudioSession, history: list[Payload], pin: access.Binding) -> str:
    """Distinguish user input from an initial prompt or a retry of stored text."""
    if row["status"] not in {"open", "failed"}:
        raise ConflictDetected("The session is closed or already processing a message")
    initial = str(pin.snapshot["definition"].get("initialMessage", "")).strip()
    if cmd.operation == "initial":
        if not initial or row["revision"] != 1:
            raise ConflictDetected("Initial message is not available")
        return prompt_message(initial, json_record(history[0]["data"], "state"))
    if initial and row["revision"] == 1:
        raise ConflictDetected("Run the configured initial message first")
    if cmd.operation == "message":
        return cmd.message
    return _retry_message(row, history)


def _retry_message(row: StudioSession, history: list[Payload]) -> str:
    """Reuse the stored user turn rather than accepting a replacement message."""
    if row["status"] != "failed":
        raise ConflictDetected("Only failed turns may be retried")
    prior = next(event for event in reversed(history) if event["type"] == "userMessage")
    return str(json_record(prior["data"], "message")["message"])


def start(
    ctx: RequestContext, reader: ContextReader, intent: Intent, pin: access.Binding, cmd: StartSession, now: str
) -> tuple[StudioSession, Payload, str, access.Binding]:
    """Check runnable settings and bind the caller's current data under the selected revision."""
    if pin.kind not in {"agent", "chatbot"}:
        raise ValidationFailed("Choose a conversational agent")
    pin, preview = pin_preview(pin, cmd.preview_definition, intent.models)
    pin = thread_pin(pin, cmd.thread or {})
    config = pin.snapshot["definition"]
    check_definition(config, _model(intent, pin), is_publishing=True)
    row = session_row(ctx, pin, cmd, now)
    context = reader.build(ctx, config, cmd.inputs, cmd.selections)
    model = _model(intent, pin)
    available = min(12000, model.context_limit - int(str(config.get("maxOutputTokens", 512)))) - sum(
        item.token_estimate for item in context.evidence.values()
    )
    docs = reader.pdfs.initialize(ctx, config, len(context.evidence), available)
    state = {**context.payload(), **preview, **docs}
    if cmd.origin == "threads":
        state["thread"] = {"retention": "24h", **(cmd.thread or {})}
    initial = str(config.get("initialMessage", "")).strip()
    message = prompt_message(initial, state) if initial and not cmd.is_initial_deferred else ""
    return row, state, message, pin


def reserve_turn(
    row: StudioSession, intent: Intent, pin: access.Binding, history: list[Payload], message: str
) -> PendingTurn:
    """Reserve space for both the user event and the corresponding outcome."""
    if row["revision"] > MAX_EVENTS - 2:
        raise ValidationFailed("Start a new session to continue")
    state = json_record(history[0]["data"], "initial state")
    return PendingTurn(row["id"], new_ai_run_id(), pin, _model(intent, pin), state, message, previous_messages(history))
