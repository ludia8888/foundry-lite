"""SQL-visible, version-scoped table identifiers and safe join suggestions for published ontology types."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal, TypedDict

from foundry_lite.application.ports import LinkTypeRow, ObjectTypeRow, PropertyTypeRow
from foundry_lite.application.primitives import OBJECT_SQL_NAMESPACE
from foundry_lite.domain.errors import NotFound


class SqlObjectTable(TypedDict):
    rid: str
    apiName: str
    kind: Literal["object", "relation"]
    displayName: str
    primaryKey: str | None
    columns: dict[str, str]


class SqlObjectJoin(TypedDict):
    linkName: str
    leftRid: str
    leftKey: str
    rightRid: str
    rightKey: str


class SqlObjectCatalog(TypedDict):
    ontologyApiName: str
    ontologyVersionId: str
    tables: list[SqlObjectTable]
    joins: list[SqlObjectJoin]


@dataclass(frozen=True)
class ObjectDefinition:
    row: ObjectTypeRow
    properties: Sequence[PropertyTypeRow]
    masked: set[str]

    @property
    def columns(self) -> dict[str, str]:
        # Link aggregates can depend on target rows that this actor cannot see.
        return {
            prop["api_name"]: prop["data_type"]
            for prop in self.properties
            if prop["api_name"] not in self.masked and not (prop["derivation"] or {}).get("link")
        }

    @property
    def rid(self) -> str:
        return "ri.ontology.main.object-type." + self.row["id"]

    def key(self, name: str | None) -> str | None:
        if not name:
            return None
        available = self.columns
        matches = [
            col["api_name"]
            for col in self.properties
            if name in (col["column_name"], col["api_name"]) and col["api_name"] in available
        ]
        return matches[0] if len(matches) == 1 else None

    def table(self) -> SqlObjectTable:
        primary = self.row["primary_key_property"]
        return SqlObjectTable(
            rid=self.rid,
            apiName=self.row["api_name"],
            kind="object",
            displayName=self.row["display_name"],
            primaryKey=primary if primary in self.columns else None,
            columns=self.columns,
        )


@dataclass(frozen=True)
class Relation:
    row: LinkTypeRow
    source: ObjectDefinition
    target: ObjectDefinition

    @property
    def rid(self) -> str:
        return "ri.ontology.main.relation." + self.row["id"]

    @property
    def keys(self) -> tuple[str, str]:
        left, right = self.row["from_api_name"], self.row["to_api_name"]
        name = self.row["api_name"]
        if left == right:
            return f"{left}_{name}_from", f"{right}_{name}_to"
        return f"{left}_{name}", f"{right}_{name}"

    def table(self) -> SqlObjectTable:
        left, right = self.keys
        return SqlObjectTable(
            rid=self.rid,
            apiName=self.row["api_name"],
            kind="relation",
            displayName=self.row["display_name"],
            primaryKey=None,
            columns={
                left: self.source.columns[self.source.row["primary_key_property"]],
                right: self.target.columns[self.target.row["primary_key_property"]],
            },
        )

    def joins(self) -> list[SqlObjectJoin]:
        if self.row["cardinality"] == "many_to_many":
            left, right = self.keys
            return [
                self._join(self.source.rid, self.source.row["primary_key_property"], self.rid, left),
                self._join(self.rid, right, self.target.rid, self.target.row["primary_key_property"]),
            ]
        backing = self.row["backing"]
        id_column = backing.get("toKey") if self.row["cardinality"] == "many_to_one" else backing.get("fromKey")
        a = self.source.key(id_column)
        b = self.target.key(id_column)
        if a and b and (a == self.source.row["primary_key_property"] or b == self.target.row["primary_key_property"]):
            return [self._join(self.source.rid, a, self.target.rid, b)]
        return []

    def _join(self, left: str, a: str, right: str, b: str) -> SqlObjectJoin:
        return SqlObjectJoin(linkName=self.row["api_name"], leftRid=left, leftKey=a, rightRid=right, rightKey=b)


@dataclass(frozen=True)
class SqlOntology:
    version: str
    objects: dict[str, ObjectDefinition]
    links: Sequence[LinkTypeRow]

    def relations(self) -> list[Relation]:
        result = []
        for link in self.links:
            left = self.objects.get(link["from_api_name"])
            right = self.objects.get(link["to_api_name"])
            if not left or not right:
                continue
            if (
                left.row["primary_key_property"] not in left.columns
                or right.row["primary_key_property"] not in right.columns
            ):
                continue
            result.append(Relation(link, left, right))
        return result

    def table(self, reference: str) -> ObjectDefinition | Relation:
        for obj in self.objects.values():
            if reference in (obj.rid, obj.row["api_name"]) and obj.columns:
                return obj
        for relation in self.relations():
            if relation.row["cardinality"] == "many_to_many" and relation.rid == reference:
                return relation
        raise NotFound("object SQL table is unavailable in the active ontology")

    def catalog(self) -> SqlObjectCatalog:
        tables = [obj.table() for obj in self.objects.values() if obj.columns]
        links = self.relations()
        tables.extend(link.table() for link in links if link.row["cardinality"] == "many_to_many")
        return SqlObjectCatalog(
            ontologyApiName=OBJECT_SQL_NAMESPACE,
            ontologyVersionId=self.version,
            tables=tables,
            joins=[item for link in links for item in link.joins()],
        )
