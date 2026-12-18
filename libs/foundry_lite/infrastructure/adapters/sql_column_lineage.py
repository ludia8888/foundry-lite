"""Explain stored DuckDB SQL expressions without resolving or executing a query."""

from __future__ import annotations

from collections.abc import Mapping

from sqlglot import exp, parse
from sqlglot.errors import SqlglotError
from sqlglot.expressions.dml import DML
from sqlglot.lineage import Node, lineage

from foundry_lite.application.ports.compute_adapter import (
    SqlColumnExplanation,
    SqlColumnOrigin,
    SqlExplanation,
    SqlLineagePlan,
)
from foundry_lite.application.primitives import INPUT_PATTERN

MAX_SOURCE_CHARS = 65_536
MAX_PROJECTIONS = 500


def explain_projection(plan: SqlLineagePlan) -> SqlExplanation | None:
    """Return a normalized, literal-redacted read-only view only for supported projections."""
    if not _is_bounded(plan):
        return None
    try:
        names = {ref: f"lineage_input_{index}" for index, ref in enumerate(plan.inputs)}
        projection = _parse_projection(plan, names)
        if projection is None:
            return None
        schema = {names[ref]: {column: "UNKNOWN" for column in fields} for ref, fields in plan.inputs.items()}
        nodes = lineage(None, projection, schema=schema, dialect="duckdb", validate_qualify_columns=True)
        table_map = {alias: ref for ref, alias in names.items()}
        columns = _explanations(nodes, table_map, plan)
        if not columns:
            return None
        return SqlExplanation(sql=_display_sql(projection, table_map), columns=columns)
    except (SqlglotError, ValueError, KeyError, TypeError, RecursionError, IndexError):
        return None


def _is_bounded(plan: SqlLineagePlan) -> bool:
    return bool(plan.inputs) and len(plan.template) <= MAX_SOURCE_CHARS and len(plan.outputs) <= MAX_PROJECTIONS


def _parse_projection(plan: SqlLineagePlan, names: Mapping[str, str]) -> exp.Query | None:
    bound = INPUT_PATTERN.sub(lambda match: names[match.group(1)], plan.template)
    statements = parse(bound, read="duckdb")
    if len(statements) != 1 or not isinstance(statements[0], exp.Query):
        return None
    projection = statements[0]
    if not _is_known_projection(projection, plan, names):
        return None
    for literal in tuple(projection.find_all(exp.Literal)):
        if literal.is_string:
            literal.replace(exp.Literal.string("[redacted]"))
    return projection


def _is_known_projection(query: exp.Query, plan: SqlLineagePlan, names: Mapping[str, str]) -> bool:
    ctes = {cte.alias for cte in query.find_all(exp.CTE)}
    tables = set(names.values())
    if tables & ctes or any(token in plan.template.casefold() for token in tables):
        return False
    if any(_is_unknown_table(table, ctes | tables) for table in query.find_all(exp.Table)):
        return False
    if _uses_masked_fields(query, plan):
        return False
    return (
        query.find(
            exp.Into,
            exp.Command,
            DML,
            exp.DDL,
            exp.Anonymous,
            exp.RawString,
            exp.Heredoc,
            exp.ByteString,
            exp.BitString,
            exp.HexString,
            exp.UnicodeString,
        )
        is None
    )


def _uses_masked_fields(query: exp.Query, plan: SqlLineagePlan) -> bool:
    masked = {word.casefold() for word in plan.masked}
    if any(ident.name.casefold() in masked for ident in query.find_all(exp.Identifier)):
        return True
    return query.find(exp.Star) is not None and any(
        column.casefold() in masked for fields in plan.inputs.values() for column in fields
    )


def _is_unknown_table(table: exp.Table, allowed: set[str]) -> bool:
    return not isinstance(table.this, exp.Identifier) or bool(table.db or table.catalog) or table.name not in allowed


def _explanations(
    nodes: Mapping[str, Node], table_map: Mapping[str, str], plan: SqlLineagePlan
) -> list[SqlColumnExplanation]:
    result: list[SqlColumnExplanation] = []
    by_name = {name.casefold(): node for name, node in nodes.items()}
    for column in plan.outputs:
        node = by_name.get(column.casefold())
        if not node:
            return []
        origins = _column_origins(node, table_map, plan)
        if origins is None:
            return []
        result.append(
            SqlColumnExplanation(
                column=column,
                expression=_display_expression(node.expression, table_map),
                inputs=origins,
            )
        )
    return result


def _column_origins(node: Node, table_map: Mapping[str, str], plan: SqlLineagePlan) -> list[SqlColumnOrigin] | None:
    origins: set[tuple[str, str]] = set()
    for part in node.walk():
        if isinstance(part.expression, exp.Placeholder):
            return None
        if not isinstance(part.expression, exp.Table):
            continue
        ref = table_map[part.expression.name]
        requested = part.name.rsplit(".", 1)[-1].strip('"').casefold()
        fields = {field.casefold(): field for field in plan.inputs[ref]}
        if requested not in fields:
            return None
        origins.add((ref, fields[requested]))
    return [SqlColumnOrigin(datasetRef=ref, column=field) for ref, field in sorted(origins)]


def _display_expression(expression: exp.Expr, table_map: Mapping[str, str]) -> str:
    display = expression.copy()
    for col in display.find_all(exp.Column):
        if col.table in table_map:
            col.set("table", exp.to_identifier(table_map[col.table], quoted=True))
    return display.sql(dialect="duckdb", comments=False)


def _display_sql(projection: exp.Query, table_map: Mapping[str, str]) -> str:
    display = projection.copy()
    for table in display.find_all(exp.Table):
        if table.name in table_map:
            table.set("this", exp.to_identifier(table_map[table.name], quoted=True))
    return display.sql(dialect="duckdb", pretty=True, comments=False)
