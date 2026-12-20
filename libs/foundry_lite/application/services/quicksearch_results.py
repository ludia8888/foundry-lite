"""Typed search response and ranking shared by the platform's visible catalogs."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Literal, NotRequired, TypedDict, cast

from foundry_lite.application.ports.dataset_repository import DatasetSearchRow
from foundry_lite.application.ports.object_read_repository import ObjectQueryItem
from foundry_lite.application.ports.ontology_definitions import OntologyCatalogObject
from foundry_lite.application.ports.resource_catalog_repository import ProjectRole
from foundry_lite.application.services.resource_catalog_policy import can_read
from foundry_lite.domain.errors import ValidationFailed

SearchCategory = Literal["apps", "objects", "datasets", "files"]
SearchMode = Literal["jump", "full"]


@dataclass(frozen=True)
class SearchOptions:
    query: str
    mode: SearchMode = "jump"
    limit: int = 16
    project_id: str | None = None
    is_favorites_only: bool = False
    is_trash_only: bool = False
    object_types: tuple[str, ...] | None = None

    @property
    def requires_catalog_item(self) -> bool:
        return self.is_favorites_only or self.is_trash_only or bool(self.project_id)


def checked_object_scope(options: SearchOptions) -> frozenset[str] | None:
    """Explicit scopes search object rows only. An empty scope must never broaden to every resource."""
    if options.object_types is None:
        return None
    if options.requires_catalog_item or not options.query.strip() or options.mode != "full":
        raise ValidationFailed("objectTypes requires a full object query without file filters")
    requested = frozenset(options.object_types)
    if not 1 <= len(requested) <= 250 or len(requested) != len(options.object_types):
        raise ValidationFailed("choose between one and 250 distinct object types")
    if any(not name.strip() or len(name) > 160 for name in requested):
        raise ValidationFailed("invalid object type name")
    return requested


class SearchHit(TypedDict):
    id: str
    category: SearchCategory
    title: str
    kind: str
    ref: str
    rid: NotRequired[str]
    description: NotRequired[str]
    projectId: NotRequired[str]
    projectName: NotRequired[str]
    creator: NotRequired[str]
    folderId: NotRequired[str]
    updatedAt: NotRequired[str]
    tags: NotRequired[list[str]]
    isFavorite: NotRequired[bool]
    isTrashed: NotRequired[bool]
    objectId: NotRequired[str]
    matchedColumns: NotRequired[list[str]]
    operationsPath: NotRequired[str]


class QuicksearchResult(TypedDict):
    items: list[SearchHit]
    isLimited: bool
    counts: dict[str, int]


@dataclass(frozen=True)
class RankedHit:
    score: int
    item: SearchHit


@dataclass
class SearchResults:
    options: SearchOptions
    is_limited: bool = False
    _matches: list[RankedHit] = field(default_factory=list, init=False)

    def add(self, hit: SearchHit, columns: Sequence[str] = (), *, is_object_match: bool = False) -> None:
        if self.options.project_id and hit.get("projectId") != self.options.project_id:
            return
        if self.options.is_favorites_only and not hit.get("isFavorite"):
            return
        needle = self.options.query.casefold()
        score = match_score(hit, needle, self.options.mode, columns)
        if not score and not is_object_match:
            return
        boost = 8 if hit.get("isFavorite") else 0
        self._matches.append(RankedHit((score or 10) + boost, hit))

    def payload(self) -> QuicksearchResult:
        matches = sorted(self._matches, key=lambda hit: (-hit.score, hit.item["title"].casefold(), hit.item["id"]))
        counts = {"datasets": 0, "objects": 0, "files": 0, "apps": 0}
        for match in matches:
            counts[match.item["category"]] += 1
        return {
            "items": [match.item for match in matches[: self.options.limit]],
            "isLimited": self.is_limited or len(matches) > self.options.limit,
            "counts": counts,
        }


def match_score(hit: SearchHit, needle: str, mode: SearchMode, columns: Sequence[str]) -> int:
    title = hit["title"].casefold()
    if not needle:
        return 1
    if mode == "full":
        found = [c for c in columns if needle in c.casefold()]
        if found:
            hit["matchedColumns"] = found[:10]
    if title == needle:
        return 100
    if title.startswith(needle):
        return 65
    if needle in title:
        return 45
    if mode == "jump":
        return 0
    return metadata_score(hit, needle)


def metadata_score(hit: SearchHit, needle: str) -> int:
    if hit.get("matchedColumns"):
        return 35
    values = [
        hit["ref"],
        hit["kind"],
        hit.get("description", ""),
        hit.get("projectName", ""),
        hit.get("creator", ""),
        hit.get("rid", ""),
        *hit.get("tags", []),
    ]
    return 20 if any(needle in value.casefold() for value in values) else 0


def visible_projects(data: Mapping[str, object]) -> dict[str, Mapping[str, object]]:
    projects = cast(Sequence[Mapping[str, object]], data["projects"])
    return {str(p["id"]): p for p in projects if can_read(cast(ProjectRole | None, p.get("role")))}


def project_hit(project: Mapping[str, object]) -> SearchHit:
    return SearchHit(
        id=str(project["rid"]),
        category="files",
        title=str(project["displayName"]),
        kind="project",
        ref=str(project["id"]),
        projectId=str(project["id"]),
        projectName=str(project["displayName"]),
        creator=str(project["createdByUserId"]),
        updatedAt=str(project["updatedAt"]),
        description=str(project.get("description") or "")[:512],
    )


def resource_category(kind: str) -> SearchCategory:
    if kind == "dataset":
        return "datasets"
    if kind in {"workshop", "workshop_module", "workshop_app", "app", "application", "dashboard"}:
        return "apps"
    return "files"


def file_hit(row: Mapping[str, object], project: Mapping[str, object]) -> SearchHit:
    metadata = cast(Mapping[str, object], row.get("metadata", {}))
    tags = metadata.get("tags")
    kind = str(row["resourceType"])
    return SearchHit(
        id=str(row["rid"]),
        rid=str(row["rid"]),
        category=resource_category(kind),
        title=str(row["displayName"]),
        ref=str(row["sourceRef"]),
        kind=kind,
        projectId=str(row["projectId"]),
        projectName=str(project["displayName"]),
        folderId=str(row.get("folderId") or ""),
        updatedAt=str(row["updatedAt"]),
        operationsPath=str(row.get("operationsPath") or ""),
        isFavorite=bool(row["isFavorite"]),
        isTrashed=row["status"] == "trashed",
        tags=[t[:100] for t in tags if isinstance(t, str)][:20] if isinstance(tags, list) else [],
        description=_metadata_text(metadata, "description"),
        creator=_metadata_text(metadata, "createdByUserId"),
    )


def _metadata_text(metadata: Mapping[str, object], key: str) -> str:
    value = metadata.get(key)
    return value[:512] if isinstance(value, str) else ""


def dataset_hit(dataset: DatasetSearchRow, ref: str, file: SearchHit | None) -> SearchHit:
    item = file or SearchHit(id="dataset:" + dataset["id"], category="datasets", title=ref, kind="dataset", ref=ref)
    item["ref"] = ref
    item["description"] = (dataset["description"] or item.get("description", ""))[:512]
    item["updatedAt"] = dataset["updated_at"]
    return item


def object_type_hit(item: OntologyCatalogObject) -> SearchHit:
    return SearchHit(
        id="type:" + item["apiName"],
        category="objects",
        title=item["displayName"],
        kind="object_type",
        ref=item["apiName"],
        description=(item["description"] or "")[:512],
    )


def object_hit(item: OntologyCatalogObject, obj: ObjectQueryItem, masked: set[str]) -> SearchHit:
    key = item["titleProperty"] or item["primaryKeyProperty"]
    title = obj["properties"].get(key) if key not in masked else None
    return SearchHit(
        id="object:" + item["apiName"] + ":" + obj["objectId"],
        category="objects",
        title=str(title or obj["objectId"]),
        kind="object",
        ref=item["apiName"],
        objectId=obj["objectId"],
    )


def object_predicate(item: OntologyCatalogObject, options: SearchOptions, masked: set[str]) -> dict[str, object] | None:
    title = item["titleProperty"] or item["primaryKeyProperty"]
    keys = {title}
    if options.mode == "full":
        keys.add(item["primaryKeyProperty"])
        keys.update(p["apiName"] for p in item["properties"] if p["searchable"])
    fields = [p["apiName"] for p in item["properties"] if p["apiName"] in keys - masked and p["dataType"] == "string"]
    terms = [{"property": field, "op": "contains", "value": options.query} for field in fields]
    return {"or": terms} if terms else None
