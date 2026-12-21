"""Immutable plan shape shared by the Logic editor's compiler and interpreter."""

from __future__ import annotations

from dataclasses import dataclass, field

from foundry_lite.application.services.aip.logic.expressions import Expression
from foundry_lite.application.services.aip.logic.values import Input, Shape
from foundry_lite.application.services.aip.studio_validation import Values


@dataclass(frozen=True)
class Block:
    """Declared output and checked instructions, with separate paths for conditionals and loops."""

    key: str
    kind: str
    shape: Shape
    settings: Values
    args: tuple[Expression, ...] = ()
    named: tuple[tuple[str, Expression], ...] = ()
    paths: tuple[Path, ...] = ()


@dataclass(frozen=True)
class Path:
    """A path produces a typed value or an explicit empty proposal set."""

    steps: tuple[Block, ...]
    value: Expression


@dataclass(frozen=True)
class Program:
    """A single publication or draft supports multiple owned executions."""

    fields: tuple[Input, ...]
    steps: tuple[Block, ...]
    output: str
    shape: Shape
    tests: tuple[Values, ...] = field(default_factory=tuple)
