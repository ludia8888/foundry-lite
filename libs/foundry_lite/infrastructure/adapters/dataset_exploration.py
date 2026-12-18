"""DuckDB interactive preview. User values are always constants, never parsed as SQL."""

from __future__ import annotations

import math
from collections.abc import Sequence
from pathlib import Path

import duckdb

from foundry_lite.application.ports.compute_adapter import (
    DatasetExplorationPlan,
    PreviewFilter,
    PreviewPage,
    PreviewProfile,
    PreviewSort,
    TabularRow,
)
from foundry_lite.application.primitives import _json_ready, _required_row
from foundry_lite.domain.errors import ValidationFailed

TOP_VALUES = 30


def explore_parquet_files(paths: Sequence[Path], plan: DatasetExplorationPlan) -> PreviewPage:
    query = plan.query
    if not paths:
        return {"rows": [], "rowCount": 0, "filteredRowCount": 0, "profile": _empty_profile(query.profile)}
    with duckdb.connect(config={"threads": 1, "preserve_insertion_order": True}) as connection:
        try:
            source = connection.from_parquet([str(path) for path in paths], union_by_name=True, hive_partitioning=False)
            names = source.columns
            total = _count(source)
            # Position aliases keep names from the schema out of the SQL order clause and
            # isolate the stable tie breaker from similarly named source columns.
            filtered = source.project(*[_column(name).alias(f"field_{i}") for i, name in enumerate(names)])
            for condition in query.filters:
                filtered = filtered.filter(_expression(condition, names))
            matched = _count(filtered) if query.filters else total
            profile = _profile(filtered, names, plan)
            page = _ordered(filtered, names, query.sort).limit(query.limit, query.offset)
            rows = [_row(names, record) for record in page.fetchall()]
            return {"rows": rows, "rowCount": total, "filteredRowCount": matched, "profile": profile}
        except (duckdb.Error, OverflowError, ValueError) as exc:
            raise ValidationFailed("cannot explore this dataset version with the selected columns and values") from exc


def _column(name: str) -> duckdb.Expression:
    return duckdb.ColumnExpression('"' + name.replace('"', '""') + '"')


def _count(relation: duckdb.DuckDBPyRelation) -> int:
    return _integer(_required_row(relation.aggregate("count(*)").fetchone(), "dataset row count")[0])


def _integer(value: object) -> int:
    if not isinstance(value, int):
        raise ValidationFailed("dataset count must be an integer")
    return value


def _expression(condition: PreviewFilter, names: list[str]) -> duckdb.Expression:
    field = duckdb.ColumnExpression(f"field_{names.index(condition.column)}")
    if condition.operator == "isNull":
        return field.isnull()
    if condition.operator == "isNotNull":
        return field.isnotnull()
    value = duckdb.ConstantExpression(condition.value)
    if condition.operator == "contains":
        return duckdb.FunctionExpression("contains", field, value)
    if condition.operator == "neq":
        return (field != value) | field.isnull()
    if condition.operator == "eq":
        return field == value
    if condition.operator == "lt":
        return field < value
    if condition.operator == "lte":
        return field <= value
    if condition.operator == "gt":
        return field > value
    if condition.operator == "gte":
        return field >= value
    raise ValidationFailed("unknown dataset predicate")


def _ordered(relation: duckdb.DuckDBPyRelation, names: list[str], sort: PreviewSort | None) -> duckdb.DuckDBPyRelation:
    if sort is None:
        return relation
    key = f"field_{names.index(sort.column)}"
    direction = "DESC" if sort.direction == "desc" else "ASC"
    return relation.project("*, row_number() over () as position_in_scan").order(
        f"{key} {direction} NULLS LAST, position_in_scan"
    )


def _row(names: list[str], values: tuple[object, ...]) -> TabularRow:
    return {name: _preview_value(values[index]) for index, name in enumerate(names)}


def _preview_value(value: object) -> object:
    """Represent non-finite floats explicitly, preserving the distinction from missing values."""
    if isinstance(value, float) and not math.isfinite(value):
        return str(value)
    if isinstance(value, list | tuple):
        return [_preview_value(item) for item in value]
    if isinstance(value, dict):
        return {key: _preview_value(item) for key, item in value.items()}
    return _json_ready(value)


def _empty_profile(column: str | None) -> PreviewProfile | None:
    if column is None:
        return None
    return {"column": column, "nullCount": 0, "distinctCount": 0, "min": None, "max": None, "mean": None, "values": []}


def _profile(
    relation: duckdb.DuckDBPyRelation, names: list[str], plan: DatasetExplorationPlan
) -> PreviewProfile | None:
    column = plan.query.profile
    if column is None:
        return None
    values = relation.project(duckdb.ColumnExpression(f"field_{names.index(column)}").alias("item"))
    metrics = "count(*) - count(item), count(distinct item), min(item), max(item)"
    metrics += ", avg(item)" if plan.is_numeric_profile else ", NULL"
    stats = _required_row(values.aggregate(metrics).fetchone(), "dataset column summary")
    counts = values.filter("item IS NOT NULL").aggregate("item, count(*) as frequency")
    top = counts.order("frequency DESC, item ASC").limit(TOP_VALUES).fetchall()
    mean = stats[4]
    profile: PreviewProfile = {
        "column": column,
        "nullCount": _integer(stats[0]),
        "distinctCount": _integer(stats[1]),
        "min": _preview_value(stats[2]),
        "max": _preview_value(stats[3]),
        "mean": float(mean) if isinstance(mean, (int, float)) and math.isfinite(mean) else None,
        "values": [{"value": _preview_value(value), "count": _integer(count)} for value, count in top],
    }
    return profile
