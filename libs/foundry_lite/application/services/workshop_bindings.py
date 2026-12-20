"""Validate widget outputs in Workshop definitions without resolving any live object data."""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterator

from foundry_lite.domain.errors import ValidationFailed

type Row = dict[str, object]


def _items(value: object) -> list[Row]:
    # Old layouts may omit optional header slots and overlays entirely.
    return [row for row in value if isinstance(row, dict)] if isinstance(value, list) else []


def _identifier(value: object) -> str:
    if not isinstance(value, str) or not value.strip() or value != value.strip() or len(value) > 200:
        raise ValidationFailed("invalid Workshop selection identifier")
    return value


def _sections(layout: Row) -> Iterator[tuple[int, Row]]:
    for index, page in enumerate(_items(layout.get("pages"))):
        for section in _items(page.get("sections")):
            yield index, section
    for overlay in _items(layout.get("overlays")):
        for section in _items(overlay.get("sections")):
            yield -1, section
    header = layout.get("header")
    slots = header.get("slots") if isinstance(header, dict) else None
    if isinstance(slots, dict):
        for section in slots.values():
            if isinstance(section, dict):
                yield -1, section


def layout_widgets(layout: Row) -> Iterator[tuple[int, Row]]:
    for index, section in _sections(layout):
        for widget in _items(section.get("widgets")):
            yield index, widget


def _check_options(kind: object, config: Row) -> None:
    for flag in ("enableMultiSelect", "autoSelectFirst"):
        if flag in config and (kind != "objectTable" or type(config[flag]) is not bool):
            raise ValidationFailed("invalid Workshop table option")
    for field, options in (
        ("actionLayout", ("inline", "split", "menu")),
        ("invalidActionDisplay", ("disabled", "hidden")),
    ):
        if field in config and (kind != "buttonGroup" or config[field] not in options):
            raise ValidationFailed("invalid Workshop button option")


def _check_inline_input(kind: object, config: Row) -> None:
    options = config.get("inlineInput")
    if options is None:
        return
    if kind != "actionForm" or not isinstance(options, dict) or set(options) != {"layout", "canSwitch", "allowCsv"}:
        raise ValidationFailed("invalid Workshop inline input options")
    if options["layout"] not in ("form", "table") or any(
        type(options[k]) is not bool for k in ("canSwitch", "allowCsv")
    ):
        raise ValidationFailed("invalid Workshop input layout")
    source = config.get("actionSource")
    if not isinstance(source, dict) or source.get("output") != "selected":
        raise ValidationFailed("Workshop action tables require checked objects")


def _check_chart_display(options: Row) -> None:
    if type(options["showLabels"]) is not bool or options["segmentMode"] not in ("stacked", "percentage", "grouped"):
        raise ValidationFailed("invalid Workshop chart display")
    if options.get("legendPosition", "bottom") not in ("bottom", "top", "right", "hidden"):
        raise ValidationFailed("invalid Workshop chart legend")


def _chart_targets(kind: object, config: Row) -> list[str]:
    if "chartOptions" not in config:
        return []
    options = config["chartOptions"]
    if (
        kind != "barChart"
        or not isinstance(options, dict)
        or set(options) - {"legendPosition"} != {"showLabels", "segmentMode", "filterWidgetIds"}
    ):
        raise ValidationFailed("invalid Workshop chart options")
    _check_chart_display(options)
    if not isinstance(options["filterWidgetIds"], list):
        raise ValidationFailed("invalid Workshop chart filter targets")
    targets = [_identifier(value) for value in options["filterWidgetIds"]]
    if len(set(targets)) != len(targets):
        raise ValidationFailed("duplicate Workshop chart filter target")
    return targets


def _chart_consumers(widgets: list[tuple[int, Row]]) -> dict[tuple[int, str], object]:
    return {
        (index, str(item.get("id"))): target_config.get("objectApiName")
        for index, item in widgets
        if item.get("kind") in ("objectTable", "objectList", "metricCard", "pieChart", "pivotTable")
        and isinstance(target_config := item.get("config"), dict)
    }


def _bind_charts(widgets: list[tuple[int, Row]], counts: Counter[str]) -> None:
    consumers = _chart_consumers(widgets)
    for index, item in widgets:
        config = item.get("config")
        if not isinstance(config, dict):
            continue
        targets = _chart_targets(item.get("kind"), config)
        if not targets:
            continue
        if index < 0 or counts[_identifier(item.get("id"))] != 1:
            raise ValidationFailed("Workshop chart filters require a unique chart on a page")
        _identifier(config.get("groupByProperty"))
        if config.get("seriesProperty") is not None:
            _identifier(config["seriesProperty"])
        source = _identifier(config.get("objectApiName"))
        for target in targets:
            if counts[target] != 1 or consumers.get((index, target)) != source:
                raise ValidationFailed(
                    "Workshop chart filters require a unique target on the same page and object type"
                )


def _check_config(kind: object, config: Row) -> None:
    _chart_targets(kind, config)
    _check_options(kind, config)
    _check_inline_input(kind, config)
    for field, owners in (
        ("selectionOverlayId", ("objectTable",)),
        ("successOverlayId", ("buttonGroup", "actionForm")),
    ):
        if config.get(field) is not None:
            if kind not in owners:
                raise ValidationFailed("invalid Workshop event owner")
            _identifier(config[field])
    source = config.get("actionSource")
    if source is None:
        return
    if (
        kind not in ("buttonGroup", "actionForm")
        or not isinstance(source, dict)
        or set(source) != {"output", "tableId"}
    ):
        raise ValidationFailed("invalid Workshop action source")
    if source["output"] not in ("selected", "active"):
        raise ValidationFailed("invalid Workshop table output")
    _identifier(source["tableId"])
    _identifier(config.get("objectApiName"))


def _bind_table(
    index: int, config: Row, tables: dict[tuple[int, str], Row], counts: Counter[str], widget_id: object
) -> None:
    source = config.get("actionSource")
    if not isinstance(source, dict):
        return
    table_id = _identifier(source["tableId"])
    if index < 0 or counts[table_id] != 1 or counts[_identifier(widget_id)] != 1:
        raise ValidationFailed("Workshop actions require an unambiguous table on the same page")
    table = tables.get((index, table_id))
    if table is None or table.get("objectApiName") != config.get("objectApiName"):
        raise ValidationFailed("Workshop action and table must use the same page and object type")
    if source["output"] == "selected" and table.get("enableMultiSelect") is False:
        raise ValidationFailed("checked targets require multi-select on the bound table")


def _index_tables(widgets: list[tuple[int, Row]]) -> dict[tuple[int, str], Row]:
    tables: dict[tuple[int, str], Row] = {}
    for index, item in widgets:
        config = item.get("config")
        if isinstance(config, dict):
            _check_config(item.get("kind"), config)
            if item.get("kind") == "objectTable" and isinstance(item.get("id"), str):
                tables[(index, str(item["id"]))] = config
    return tables


def _id_counts(rows: Iterator[Row]) -> Counter[str]:
    return Counter(str(row["id"]) for row in rows if isinstance(row.get("id"), str))


def _check_header_size(value: object, minimum: int, maximum: int) -> None:
    if type(value) is not int or not minimum <= value <= maximum:
        raise ValidationFailed("invalid Workshop module header size")


def _check_module_header(layout: Row) -> None:
    header = layout.get("header")
    if not isinstance(header, dict) or "module" not in header:
        return
    _check_header_options(header["module"])
    shell = layout.get("shell")
    if not isinstance(shell, dict) or shell.get("navigation") not in ("sidebar", "topbar"):
        raise ValidationFailed("invalid Workshop module navigation")
    if not isinstance(header.get("title"), str) or type(header.get("visible")) is not bool:
        raise ValidationFailed("invalid Workshop module header title or visibility")


def _check_header_options(options: object) -> None:
    names = {"heightPx", "widthPx", "collapsible", "collapsedByDefault", "tone"}
    if not isinstance(options, dict) or set(options) != names:
        raise ValidationFailed("invalid Workshop module header options")
    _check_header_size(options["heightPx"], 40, 144)
    _check_header_size(options["widthPx"], 160, 420)
    if options["tone"] not in ("white", "mist", "navy") or any(
        type(options[k]) is not bool for k in ("collapsible", "collapsedByDefault")
    ):
        raise ValidationFailed("invalid Workshop module header appearance")
    if options["collapsedByDefault"] and not options["collapsible"]:
        raise ValidationFailed("Workshop module header cannot start collapsed")


def require_bindings(layout: Row, *, is_publication: bool) -> None:
    """Allow a draft to reference a temporarily missing widget, but never publish such a reference."""
    _check_module_header(layout)
    widgets = list(layout_widgets(layout))
    tables = _index_tables(widgets)
    if not is_publication:
        return
    counts = _id_counts(item for _, item in widgets)
    _bind_charts(widgets, counts)
    overlays = _id_counts(iter(_items(layout.get("overlays"))))
    for index, item in widgets:
        config = item.get("config")
        if isinstance(config, dict):
            if item.get("kind") == "actionForm" and config.get("actionSource") is not None:
                _identifier(config.get("actionApiName"))
            _bind_table(index, config, tables, counts, item.get("id"))
            for field in ("selectionOverlayId", "successOverlayId"):
                ref = config.get(field)
                if ref is not None and overlays[_identifier(ref)] != 1:
                    raise ValidationFailed("Workshop event must reference a unique overlay")
