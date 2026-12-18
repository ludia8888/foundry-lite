"""Object set query and creation routes."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Header, Query, Request
from foundry_lite.application.ports import ObjectSetPayload, ObjectSetQueryResult, ObjectSetSummaries
from foundry_lite.domain.errors import FoundryLiteError
from pydantic import BaseModel, ConfigDict, Field

from foundry_lite_api import runtime
from foundry_lite_api.errors import _handle_error
from foundry_lite_api.request_context import _ctx
from foundry_lite_api.schemas import JsonObject, ObjectSetCreateRequest

router = APIRouter()


class SearchAroundRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source_type: str = Field(alias="fromObjectType", min_length=1)
    links: list[str] = Field(alias="linkTypes", min_length=1, max_length=3)
    filter_ast: JsonObject | None = Field(alias="filter", default=None)


class LinkedObjectSet(BaseModel):
    objectType: str
    fromObjectType: str
    linkTypes: list[str]
    objectIds: list[str]
    count: int


@router.post("/api/object-sets/search-around")
def search_around(request: Request, payload: SearchAroundRequest) -> LinkedObjectSet:
    try:
        result = runtime.foundry.objects.search_around(
            payload.source_type, payload.links, ctx=_ctx(request), filter_ast=payload.filter_ast, include_items=False
        )
        return LinkedObjectSet.model_validate(result)
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/object-sets")
def query_object_sets(
    request: Request,
    object_type: str | None = Query(default=None, alias="objectType"),
    view: Literal["summary", "members"] = "members",
) -> ObjectSetQueryResult | ObjectSetSummaries:
    try:
        if view == "summary":
            return runtime.foundry.objects.query_set_summaries(ctx=_ctx(request), object_type_api_name=object_type)
        return runtime.foundry.objects.query_sets(ctx=_ctx(request), object_type_api_name=object_type)
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.post("/api/object-sets")
def create_object_set(
    request: Request,
    payload: ObjectSetCreateRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> ObjectSetPayload:
    try:
        return runtime.foundry.objects.create_set(
            payload.name,
            payload.object_type,
            set_type=payload.set_type,
            definition=payload.definition,
            object_ids=payload.ids,
            filter_ast=payload.filter_ast,
            visibility=payload.visibility,
            access_scope=payload.access_scope,
            lifecycle=payload.lifecycle,
            ttl_seconds=payload.ttl_seconds,
            idempotency_key=idempotency_key,
            ctx=_ctx(request),
        )
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc


@router.get("/api/object-sets/{set_id}")
def get_object_set(request: Request, set_id: str) -> ObjectSetPayload:
    try:
        return runtime.foundry.objects.get_set(set_id, ctx=_ctx(request))
    except FoundryLiteError as exc:
        raise _handle_error(exc, request) from exc
