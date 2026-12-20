"""Resolve SQL Studio dataset identifiers before any query can access a data sample."""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass

import sqlglot
from sqlglot import exp
from sqlglot.errors import ErrorLevel, SqlglotError
from sqlglot.optimizer.scope import traverse_scope

from foundry_lite.application.primitives import INPUT_PATTERN, OBJECT_SQL_NAMESPACE, SQL_IDENTIFIER_PATTERN
from foundry_lite.domain.errors import ValidationFailed

_DATASET = re.compile(r"[\w-]{1,160}\.[\w-]{1,160}")
_OBJECT = re.compile(r"(?:ri\.ontology\.main\.(?:object-type|relation)\.[\w-]{1,160}|[A-Za-z_][A-Za-z_0-9]{0,159})")
_INTERNAL = re.compile(r"input_[0-9]+", re.IGNORECASE)


@dataclass(frozen=True)
class _Dataset:
    start: int
    end: int
    ref: str
    alias: str

    def placeholder(self) -> str:
        return "{{ input('" + self.ref + "') }}" + self.alias


def _reference(table: exp.Table) -> str:
    parts = table.parts
    if table.catalog or not parts or not all(isinstance(item, exp.Identifier) for item in parts):
        raise ValidationFailed("a table must be a dataset name, such as clean.orders")
    ref = ".".join(item.name for item in parts)
    if not _DATASET.fullmatch(ref):
        raise ValidationFailed("use a namespace and dataset name, such as clean.orders")
    return ref


def _object_reference(table: exp.Table) -> str:
    # Only a known ontology namespace qualifies an API name. A dotted
    # dataset, another tenant or a qualified RID cannot become a table here.
    if len(table.parts) == 2 and table.db == OBJECT_SQL_NAMESPACE:
        if (
            all(isinstance(part, exp.Identifier) for part in table.parts)
            and SQL_IDENTIFIER_PATTERN.fullmatch(table.name)
            and len(table.name) <= 160
        ):
            return table.name
    if len(table.parts) != 1 or not isinstance(table.this, exp.Identifier) or not _OBJECT.fullmatch(table.name):
        raise ValidationFailed("object mode requires an ontology resource identifier or an object API name")
    return table.name


def _dataset(table: exp.Table, reference: Callable[[exp.Table], str]) -> _Dataset:
    ref = reference(table)
    parts = table.parts
    start, end = parts[0].meta.get("start"), parts[-1].meta.get("end")
    if not isinstance(start, int) or not isinstance(end, int) or start < 0 or start > end:
        raise ValidationFailed("could not locate the referenced dataset")
    alias = "" if table.alias else ' AS "' + table.name + '"'
    return _Dataset(start, end + 1, ref, alias)


def _statement(sql: str) -> exp.Select | exp.Union:
    statements = [s for s in sqlglot.parse(sql, read="duckdb") if s and not isinstance(s, exp.Semicolon)]
    if len(statements) != 1 or not isinstance(statements[0], (exp.Select, exp.Union)):
        raise ValidationFailed("SQL Studio runs one SELECT statement at a time")
    return statements[0]


def _sources(sql: str, reference: Callable[[exp.Table], str]) -> list[_Dataset]:
    statement = _statement(sql)
    if any(_INTERNAL.fullmatch(node.name) for node in statement.find_all(exp.Identifier)):
        raise ValidationFailed("choose a different table or column alias")
    sources: list[_Dataset] = []
    for scope in traverse_scope(statement):
        for _, value in scope.selected_sources.values():
            if isinstance(value, exp.Table):
                sources.append(_dataset(value, reference))
    return sources


def prepare_dataset_query(sql: str) -> str:
    """Replace physical table tokens only. The bounded preview independently validates the result."""
    return _prepare_query(sql, _reference)


def prepare_object_query(sql: str) -> str:
    """Translate Spark-quoted object identifiers without resolving them to backing datasets."""
    if not 0 < len(sql) <= 50_000 or INPUT_PATTERN.search(sql):
        raise ValidationFailed("use ontology names in a query of up to 50,000 characters")
    try:
        trees = [node for node in sqlglot.parse(sql, read="spark") if node and not isinstance(node, exp.Semicolon)]
        if len(trees) != 1 or not isinstance(trees[0], (exp.Select, exp.Union)):
            raise ValidationFailed("object mode requires one SELECT")
        normalized = trees[0].sql("duckdb", unsupported_level=ErrorLevel.RAISE, comments=False)
    except (SqlglotError, RecursionError, ValueError, TypeError) as exc:
        raise ValidationFailed("check object SQL syntax", details={"stage": "parse"}) from exc
    return _prepare_query(normalized, _object_reference)


def _prepare_query(sql: str, reference: Callable[[exp.Table], str]) -> str:
    if not 0 < len(sql) <= 50_000 or INPUT_PATTERN.search(sql):
        raise ValidationFailed("use dataset names in a query of up to 50,000 characters")
    try:
        sources = _sources(sql, reference)
    except (SqlglotError, RecursionError, ValueError, TypeError) as exc:
        raise ValidationFailed("check the SQL syntax", details={"stage": "parse"}) from exc
    if len({item.ref for item in sources}) > 12:
        raise ValidationFailed("SQL Studio supports up to 12 input tables")
    pieces = []
    offset = 0
    for source in sorted(sources, key=lambda item: item.start):
        if source.start < offset or source.end > len(sql):
            raise ValidationFailed("ambiguous table reference")
        pieces.extend([sql[offset : source.start], source.placeholder()])
        offset = source.end
    pieces.append(sql[offset:])
    return "".join(pieces)
