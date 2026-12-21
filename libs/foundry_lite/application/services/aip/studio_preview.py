"""Pin an editor's unsaved changes only inside an encrypted preview, never in a release."""

from __future__ import annotations

from dataclasses import replace

from foundry_lite.application.services.aip.model_catalog import ModelChoice, select_model
from foundry_lite.application.services.aip.studio_access import Binding
from foundry_lite.application.services.aip.studio_validation import Payload, json_record, text
from foundry_lite.application.services.aip.thread_settings import THREADS, customize
from foundry_lite.application.services.resource_catalog_payloads import stable_request_hash
from foundry_lite.domain.errors import PermissionDenied


def pin_preview(
    binding: Binding, definition: Payload | None, models: tuple[ModelChoice, ...]
) -> tuple[Binding, Payload]:
    if definition is None:
        return binding, {}
    model = select_model(models, text(definition.get("modelAlias"), "modelAlias"))
    change = {"definition": definition, "model": model.pin()}
    return _temporary(binding, change), {"preview": change}


def restore_preview(binding: Binding, history: list[Payload], *, is_client_view: bool = False) -> Binding:
    state = json_record(history[0]["data"], "session")
    if binding.row["source_ref"] == THREADS:
        return thread_pin(binding, json_record(state.get("thread", {}), "thread"))
    change = state.pop("preview", None)
    if change is None:
        return binding
    if is_client_view:
        history[0] = {**history[0], "data": {**state, "isPreviewOfChanges": True}}
    return _temporary(binding, json_record(change, "encrypted preview"))


def _temporary(binding: Binding, change: Payload) -> Binding:
    if binding.release is not None or binding.kind not in {"agent", "chatbot"}:
        raise PermissionDenied("Only an agent or chatbot draft can preview unsaved changes")
    snapshot = binding.snapshot.copy()
    snapshot["definition"] = json_record(change["definition"], "draft")
    snapshot["model_pin"] = json_record(change["model"], "model")
    snapshot["content_hash"] = stable_request_hash({"base": snapshot["content_hash"], "preview": change})
    return replace(binding, snapshot=snapshot)


def thread_pin(binding: Binding, options: Payload) -> Binding:
    """A private model-mode prompt exists only in the encrypted first event."""
    if binding.row["source_surface"] != "builtin" or binding.row["source_ref"] != THREADS:
        return binding
    snapshot = binding.snapshot.copy()
    definition = customize(snapshot["definition"], options)
    snapshot["definition"] = definition
    snapshot["content_hash"] = stable_request_hash({"base": snapshot["content_hash"], "settings": definition})
    return replace(binding, snapshot=snapshot)
