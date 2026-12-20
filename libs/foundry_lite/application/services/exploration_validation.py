"""Validate each referenced layout property against the current ontology and reader."""

from __future__ import annotations

import math
import re
from collections.abc import Sequence
from dataclasses import dataclass

from foundry_lite.application.ports import ObjectTypeRow, PropertyTypeRow, TransactionContext
from foundry_lite.application.ports.exploration_repository import ExplorationChart, ExplorationLayout, ExplorationPill
from foundry_lite.application.query_filters import validate_filter_ast
from foundry_lite.application.services.object_store.aggregation import property_data_types
from foundry_lite.application.services.object_store.query_validation import validate_query_properties
from foundry_lite.application.services.object_store.set_members import search_around_next_object_type
from foundry_lite.application.services.object_store.set_protocols import SetOntologyLookup
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ValidationFailed
from foundry_lite.security.policy import PolicyService

_NUMERIC = {"integer", "int", "long", "float", "double", "number", "decimal"}


@dataclass(frozen=True)
class ViewType:
    row: ObjectTypeRow
    properties: Sequence[PropertyTypeRow]
    masked: set[str]

    def readable(self, name: str) -> str:
        types = property_data_types(self.properties)
        if name not in types or name in self.masked:
            raise ValidationFailed("the exploration references an unavailable property")
        return types[name].lower()

    def validate_filter(self, ast: dict[str, object] | None) -> None:
        if ast is None:
            return
        types = property_data_types(self.properties)
        validate_filter_ast(ast)
        validate_query_properties(ast, [], set(types), self.masked, property_data_types=types)

    def check_pills(self, pills: Sequence[ExplorationPill]) -> None:
        if len(pills) > 64:
            raise ValidationFailed("at most 64 filters can be saved")
        for pill in pills:
            name = pill["property"]
            dtype = self.readable(name)
            value = _typed_value(pill["value"], dtype)
            self.validate_filter({"property": name, "op": pill["op"], "value": value})

    def check_metric(self, chart: ExplorationChart) -> None:
        self.readable(chart["property"])
        stack = chart["stackBy"]
        if stack is not None:
            self.readable(stack)
            if stack == chart["property"]:
                raise ValidationFailed("use two different properties for grouped charts")
        metric = chart["metric"]
        if metric == "count":
            return
        fn, _, prop = metric.partition(":")
        if fn not in {"sum", "avg", "min", "max"} or self.readable(prop) not in _NUMERIC:
            raise ValidationFailed("a chart metric needs a numeric property")
        if stack is not None and fn != "sum":
            raise ValidationFailed("stacked charts require count or sum")


def _typed_value(raw: str, dtype: str) -> object:
    if not raw.strip() or len(raw) > 2048 or "\x00" in raw:
        raise ValidationFailed("invalid filter text")
    if dtype == "boolean":
        if raw not in {"true", "false"}:
            raise ValidationFailed("choose true or false for this filter")
        return raw == "true"
    if dtype not in _NUMERIC:
        return raw
    return _numeric_value(raw)


def _numeric_value(raw: str) -> int | float:
    try:
        number = float(raw)
    except ValueError as exc:
        raise ValidationFailed("a numeric filter needs a number") from exc
    if not math.isfinite(number) or (number.is_integer() and abs(number) > 9_007_199_254_740_991):
        raise ValidationFailed("use a finite number within the browser's precision")
    return int(number) if number.is_integer() else number


@dataclass(frozen=True)
class LayoutReader:
    ontology: SetOntologyLookup
    policy: PolicyService
    conn: TransactionContext
    ctx: RequestContext

    def view(self, object_type: str) -> ViewType:
        row = self.ontology._active_object_type(self.conn, self.ctx, object_type)
        props = self.ontology._properties_for_object_type(self.conn, row["id"])
        return ViewType(row, props, self.policy.masked_property_names(self.ctx, object_type))

    def check_saved_layout(self, view: ViewType, layout: ExplorationLayout) -> None:
        view.check_pills(layout["pills"])
        _validate_search(layout["search"])
        sort = layout["sort"]
        if sort is not None:
            view.readable(sort["property"])
        columns = layout["hiddenProperties"]
        if len(set(columns)) != len(columns) or not set(columns) <= set(property_data_types(view.properties)):
            raise ValidationFailed("choose existing columns once")
        comparison = layout["comparison"]
        if comparison:
            _validate_search(comparison["baseSearch"])
            view.check_pills(comparison["basePills"])
            if comparison["condition"] is not None:
                view.check_pills([comparison["condition"]])
            if not re.fullmatch("#[0-9A-Fa-f]{6}", comparison["color"]):
                raise ValidationFailed("choose a comparison color")
        charts = layout["charts"] or []
        if len(charts) > 24:
            raise ValidationFailed("at most 24 charts can be saved")
        for chart in charts:
            self._chart_owner(view, chart).check_metric(chart)

    def _chart_owner(self, view: ViewType, chart: ExplorationChart) -> ViewType:
        if chart["kind"] != "linked":
            if chart["target"] is not None or chart["link"] is not None:
                raise ValidationFailed("remove the link from this chart")
            return view
        links = self.ontology._link_types_for_version(self.conn, self.ctx, view.row["ontology_version_id"])
        link = next((entry for entry in links if entry["api_name"] == chart["link"]), None)
        if link is None:
            raise ValidationFailed("the chart's link is unavailable")
        target = search_around_next_object_type(link, view.row["api_name"])
        if target != chart["target"]:
            raise ValidationFailed("check the target of the linked chart")
        return self.view(target)


def _validate_search(value: str) -> None:
    if len(value) > 1024 or "\x00" in value:
        raise ValidationFailed("search text cannot exceed 1024 characters")
