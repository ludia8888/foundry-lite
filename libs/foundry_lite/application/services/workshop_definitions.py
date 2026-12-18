"""Validate untrusted editor input before a draft or a catalog publication can be stored."""

from __future__ import annotations

import json
import re
from collections.abc import Mapping
from dataclasses import asdict, dataclass
from typing import Literal

from foundry_lite.application.services.workshop_bindings import require_bindings
from foundry_lite.domain.errors import ValidationFailed

KIND = "foundry-lite.workshop.app-definition"
SURFACE = "workshop"
TYPE = "workshop_app"
SCHEMA = 5
DEFAULT_SOURCE = "default-workshop-app"
MAX_BYTES = 2 * 1024 * 1024
MAX_NUMBER = 2_147_483_647

type Payload = dict[str, object]


@dataclass(frozen=True)
class SaveLayout:
    definition: Payload
    description: str = ""
    project_id: str | None = None
    should_publish: bool = False


@dataclass(frozen=True)
class VersionTask:
    action: Literal["restore", "publish", "describe"]
    version: int
    description: str = ""


@dataclass(frozen=True)
class SaveSettings:
    auto_publish_enabled: bool
    should_prompt_description: bool


type Command = SaveLayout | VersionTask | SaveSettings


@dataclass(frozen=True)
class WorkshopChange:
    source_ref: str
    expected_revision: int
    command: Command

    @property
    def action(self) -> str:
        if isinstance(self.command, VersionTask):
            return self.command.action
        if isinstance(self.command, SaveSettings):
            return "settings"
        return "save_and_publish" if self.command.should_publish else "save"

    def request(self) -> Payload:
        # These keys form the durable request digest, independent of Python field names.
        body = asdict(self.command)
        if isinstance(self.command, SaveLayout):
            body["publish"] = body.pop("should_publish")
        if isinstance(self.command, SaveSettings):
            body["auto_publish"] = body.pop("auto_publish_enabled")
            body["prompt_description"] = body.pop("should_prompt_description")
        return {
            "sourceRef": self.source_ref,
            "expectedRevision": self.expected_revision,
            "operation": self.action,
            "change": body,
        }


def require_ref(ref: str) -> None:
    if not re.fullmatch(r"[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,159}", ref):
        raise ValidationFailed("invalid Workshop module reference")


def path_for(ref: str) -> str:
    return "/workshop" if ref == DEFAULT_SOURCE else f"/workshop/{ref}"


def require_number(value: int, minimum: int = 1) -> None:
    if type(value) is not int or not minimum <= value < MAX_NUMBER:
        raise ValidationFailed("invalid Workshop revision or version")


def text_field(value: object, limit: int, *, allow_blank: bool = False) -> str:
    if not isinstance(value, str) or len(value) > limit or "\x00" in value or (not allow_blank and not value.strip()):
        raise ValidationFailed("invalid Workshop text field", details={"maximumLength": limit})
    try:
        value.encode()
    except UnicodeEncodeError as exc:
        raise ValidationFailed("invalid Workshop character") from exc
    return value.strip()


def require_change(change: WorkshopChange, key: str) -> None:
    require_ref(change.source_ref)
    require_number(change.expected_revision, 0)
    text_field(key, 200)
    command = change.command
    if isinstance(command, SaveSettings):
        if type(command.auto_publish_enabled) is not bool or type(command.should_prompt_description) is not bool:
            raise ValidationFailed("invalid Workshop version preference")
        return
    text_field(command.description, 1000, allow_blank=True)
    if isinstance(command, VersionTask):
        require_number(command.version)
        if command.action not in {"restore", "publish", "describe"}:
            raise ValidationFailed("invalid Workshop version command")
        if command.action != "describe" and command.description:
            raise ValidationFailed("use the version description command to edit a note")
        return
    if command.project_id is not None:
        text_field(command.project_id, 200)
    if type(command.should_publish) is not bool:
        raise ValidationFailed("invalid Workshop publication option")
    require_definition(command.definition)


def _require_key(key: object) -> None:
    if not isinstance(key, str) or key in {"__proto__", "prototype", "constructor"} or "\x00" in key:
        raise ValidationFailed("invalid Workshop property name")


def _json_tree(value: object, level: int = 0) -> None:
    if level > 32:
        raise ValidationFailed("Workshop definition is too deeply nested")
    if isinstance(value, dict):
        for key, child in value.items():
            _require_key(key)
            _json_tree(child, level + 1)
    elif isinstance(value, list):
        for child in value:
            _json_tree(child, level + 1)
    elif isinstance(value, str) and "\x00" in value:
        raise ValidationFailed("invalid Workshop text")


def _records(value: object, limit: int) -> list[Payload]:
    if not isinstance(value, list) or len(value) > limit:
        raise ValidationFailed("invalid Workshop layout collection")
    result: list[Payload] = []
    seen: set[str] = set()
    for item in value:
        if not isinstance(item, dict):
            raise ValidationFailed("invalid Workshop layout item")
        identifier = text_field(item.get("id"), 200)
        if identifier in seen:
            raise ValidationFailed("duplicate Workshop element id")
        seen.add(identifier)
        result.append(item)
    return result


def require_definition(value: Payload) -> None:
    try:
        size = len(json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode())
    except (TypeError, ValueError, RecursionError, OverflowError) as exc:
        raise ValidationFailed("invalid Workshop JSON") from exc
    if size > MAX_BYTES:
        raise ValidationFailed("Workshop layout exceeds 2 MiB")
    _json_tree(value)
    text_field(value.get("name"), 256)
    pages = _records(value.get("pages"), 100)
    if not pages or value.get("page") not in pages:
        raise ValidationFailed("Workshop must include the active page in its saved pages")
    for page in pages:
        text_field(page.get("name"), 256)
        for section in _records(page.get("sections"), 200):
            for widget in _records(section.get("widgets"), 200):
                text_field(widget.get("kind"), 100)
                if not isinstance(widget.get("config"), dict):
                    raise ValidationFailed("Workshop widget configuration is missing")
    require_bindings(value, is_publication=False)


def publication(
    source_ref: str,
    resource_type: str,
    surface: str,
    project_id: str | None,
    folder_id: str | None,
    path: str | None,
    display_name: str,
    metadata: Mapping[str, object],
    expected_revision: int,
    description: str,
) -> WorkshopChange:
    """Backward-compatible explicit publication uses the existing resource endpoint."""
    if (resource_type, surface, path, folder_id) != (TYPE, SURFACE, path_for(source_ref), None):
        raise ValidationFailed("invalid Workshop resource location")
    definition = metadata.get("definition")
    if metadata.get("kind") != KIND or metadata.get("schemaVersion") != SCHEMA or not isinstance(definition, dict):
        raise ValidationFailed("invalid Workshop app metadata")
    if definition.get("name") != display_name:
        raise ValidationFailed("Workshop resource and app names must match")
    return WorkshopChange(
        source_ref, expected_revision, SaveLayout(definition, description, project_id, should_publish=True)
    )
