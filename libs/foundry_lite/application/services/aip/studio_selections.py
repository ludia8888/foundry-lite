"""By-ID application object sets. Browsers can submit primary keys, never rows or properties."""

from __future__ import annotations

from foundry_lite.application.services.aip.studio_validation import (
    Payload,
    Values,
    bounded,
    json_record,
    number,
    records,
    text,
)
from foundry_lite.domain.errors import ValidationFailed


def declared(definition: Values) -> list[Payload]:
    """Return only the public shape of external application-state slots."""
    return [
        {"name": item["name"], "objectType": item["objectType"], "limit": item.get("limit", 5)}
        for item in records(definition, "variables")
        if item.get("kind") == "selection"
    ]


def _keys(value: object, limit: int) -> tuple[str, ...]:
    """Require distinct, non-blank primary keys and reject client-supplied object contents."""
    if not isinstance(value, list) or len(value) > limit:
        raise ValidationFailed("Choose no more than the configured number of objects", details={"limit": limit})
    keys = tuple(text(k, "objectId", maximum=500) for k in value)
    if len(keys) != len(set(keys)) or any(k.strip() != k for k in keys):
        raise ValidationFailed("Use distinct, unpadded object identifiers")
    return keys


def bind_selections(definition: Values, raw: Payload | None) -> dict[str, tuple[str, ...]]:
    """An omitted object set is empty, never an unfiltered query against the Ontology."""
    slots = {str(slot["name"]): number(slot["limit"], "limit", 1, 20) for slot in declared(definition)}
    bounded(raw, 32768)
    selected = json_record({} if raw is None else raw, "selections", fields=set(slots))
    groups = {k: _keys(selected.get(k, []), lim) for k, lim in slots.items()}
    if sum(map(len, groups.values())) > 20:
        raise ValidationFailed("Choose at most twenty application objects across all sets")
    return groups
