"""Shared contract for named equality keys and selected output fields in tabular joins."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass

from foundry_lite.application.primitives import SQL_IDENTIFIER_PATTERN, _sql_identifier
from foundry_lite.domain.error_redaction import scrub_error_text
from foundry_lite.domain.errors import ValidationFailed

MAX_JOIN_KEYS = 16
MAX_JOIN_FIELDS = 1024


@dataclass(frozen=True)
class JoinField:
    side: str
    source: str
    name: str


@dataclass(frozen=True)
class JoinOptions:
    keys: tuple[tuple[str, str, bool], ...]
    columns: tuple[JoinField, ...]

    def source_names(self, side: str) -> tuple[str, ...]:
        fields = [lhs if side == "left" else rhs for lhs, rhs, _ in self.keys]
        fields.extend(field.source for field in self.columns if field.side == side)
        return tuple(dict.fromkeys(fields))

    def projection_sql(self) -> str:
        if not self.columns:
            return "*"
        return ", ".join(
            f"{field.side}_input.{_sql_identifier(field.source)} AS {_sql_identifier(field.name)}"
            for field in self.columns
        )

    def predicate_sql(self) -> str:
        return " AND ".join(
            f"left_input.{_sql_identifier(lhs)} {'IS NOT DISTINCT FROM' if null_safe else '='} "
            f"right_input.{_sql_identifier(rhs)}"
            for lhs, rhs, null_safe in self.keys
        )


def _identifier(value: object) -> str:
    if not isinstance(value, str) or not SQL_IDENTIFIER_PATTERN.fullmatch(value):
        raise ValidationFailed("unsafe pipeline column identifier")
    if value.lower() == "securityenvelope":
        raise ValidationFailed("the internal security envelope cannot be selected as a join column")
    return value


def _null_safe(pair: Mapping[str, object]) -> bool:
    value = pair.get("nullSafe", False)
    if not isinstance(value, bool):
        raise ValidationFailed("nullSafe must be boolean")
    return value


def _key_pair(pair: object) -> tuple[str, str, bool]:
    if not isinstance(pair, Mapping) or set(pair) - {"nullSafe"} != {"leftKey", "rightKey"}:
        raise ValidationFailed("each additional join key requires a leftKey and rightKey")
    return _identifier(pair.get("leftKey")), _identifier(pair.get("rightKey")), _null_safe(pair)


def _join_field(field: object) -> JoinField:
    if not isinstance(field, Mapping) or set(field) != {"side", "source", "name"}:
        raise ValidationFailed("each join column requires side, source and name")
    side = field.get("side")
    if not isinstance(side, str) or side not in {"left", "right"}:
        raise ValidationFailed("join column side must be left or right")
    return JoinField(side, _identifier(field.get("source")), _identifier(field.get("name")))


def _selected_columns(config: Mapping[str, object]) -> tuple[JoinField, ...]:
    if "joinColumns" not in config:
        return ()
    raw = config["joinColumns"]
    if not isinstance(raw, list) or not 1 <= len(raw) <= MAX_JOIN_FIELDS:
        raise ValidationFailed("joinColumns needs at least one field and cannot exceed the join field limit")
    columns = tuple(_join_field(item) for item in raw)
    if len({field.name.lower() for field in columns}) != len(columns):
        raise ValidationFailed("output columns must have distinct names")
    return columns


def join_options(config: Mapping[str, object]) -> JoinOptions:
    """Single-key graphs without an explicit projection retain their existing behavior."""
    first = (
        _identifier(config.get("leftKey") or config.get("key")),
        _identifier(config.get("rightKey") or config.get("key")),
        _null_safe(config),
    )
    pairs = config.get("additionalKeys", [])
    if not isinstance(pairs, list) or len(pairs) >= MAX_JOIN_KEYS:
        raise ValidationFailed("additionalKeys must be a list within the join condition limit")
    keys = (first, *(_key_pair(pair) for pair in pairs))
    if len({(lhs, rhs) for lhs, rhs, _ in keys}) != len(keys):
        raise ValidationFailed("duplicate join match condition")
    return JoinOptions(keys, _selected_columns(config))


def checked_join_options(
    config: Mapping[str, object], node_id: str, errors: list[dict[str, object]]
) -> JoinOptions | None:
    try:
        return join_options(config)
    except ValidationFailed as exc:
        errors.append({"code": "join_config_invalid", "nodeId": node_id, "message": scrub_error_text(str(exc))})
        return None
