"""Resolve SQL Studio dataset identifiers before any query can access a data sample."""

from __future__ import annotations

import re
from dataclasses import dataclass

import sqlglot
from sqlglot import exp
from sqlglot.errors import SqlglotError
from sqlglot.optimizer.scope import traverse_scope

from foundry_lite.application.primitives import INPUT_PATTERN
from foundry_lite.domain.errors import ValidationFailed

_DATASET = re.compile(r"[\w-]{1,160}\.[\w-]{1,160}")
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


def _dataset(table: exp.Table) -> _Dataset:
    ref = _reference(table)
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


def _sources(sql: str) -> list[_Dataset]:
    statement = _statement(sql)
    if any(_INTERNAL.fullmatch(node.name) for node in statement.find_all(exp.Identifier)):
        raise ValidationFailed("choose a different table or column alias")
    sources: list[_Dataset] = []
    for scope in traverse_scope(statement):
        for _, value in scope.selected_sources.values():
            if isinstance(value, exp.Table):
                sources.append(_dataset(value))
    return sources


def prepare_dataset_query(sql: str) -> str:
    """Replace physical table tokens only. The bounded preview independently validates the result."""
    if not 0 < len(sql) <= 50_000 or INPUT_PATTERN.search(sql):
        raise ValidationFailed("use dataset names in a query of up to 50,000 characters")
    try:
        sources = _sources(sql)
    except (SqlglotError, RecursionError, ValueError, TypeError) as exc:
        raise ValidationFailed("check the SQL syntax", details={"stage": "parse"}) from exc
    if len({item.ref for item in sources}) > 12:
        raise ValidationFailed("SQL Studio supports up to 12 input datasets")
    pieces = []
    offset = 0
    for source in sorted(sources, key=lambda item: item.start):
        if source.start < offset or source.end > len(sql):
            raise ValidationFailed("ambiguous table reference")
        pieces.extend([sql[offset : source.start], source.placeholder()])
        offset = source.end
    pieces.append(sql[offset:])
    return "".join(pieces)
