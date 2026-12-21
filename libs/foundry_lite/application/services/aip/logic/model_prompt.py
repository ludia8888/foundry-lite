"""Derive the governed model request from one compiled block and pinned source revision."""

from __future__ import annotations

from dataclasses import replace

from foundry_lite.application.ports.aip_studio_repository import StudioVersion
from foundry_lite.application.services.aip import studio_run
from foundry_lite.application.services.aip.logic import block_types
from foundry_lite.application.services.aip.logic.execution import Invocation
from foundry_lite.application.services.aip.logic.run_plan import Selected
from foundry_lite.application.services.aip.studio_validation import Payload, text
from foundry_lite.application.services.resource_catalog_payloads import stable_request_hash


def model_turn(
    choice: Selected, call: Invocation, session: str, model_id: str, sources: list[Payload]
) -> studio_run.PendingTurn:
    """Never elevate the task or object text to a system instruction."""
    config = block_types.model_definition(call.block.settings)
    model_pin = choice.pin.snapshot
    snapshot: StudioVersion = {
        **model_pin,
        "definition": config,
        "content_hash": stable_request_hash(
            {
                "version": model_pin["content_hash"],
                "block": call.path,
                "model": choice.model.alias,
                "definition": config,
            }
        ),
    }
    pin = replace(choice.pin, snapshot=snapshot)
    state: Payload = {"inputs": {}, "variables": {}, "sources": sources}
    if choice.is_preview:
        state["preview"] = True
    task = text(call.args[0], "task prompt", maximum=8000)
    return studio_run.PendingTurn(session, model_id, pin, choice.model, state, task, ())
