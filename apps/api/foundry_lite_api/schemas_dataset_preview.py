"""Wire format for read-only dataset exploration."""

from typing import Literal

from foundry_lite.application.ports.compute_adapter import (
    DatasetExplorationQuery,
    PreviewFilter,
    PreviewOperator,
    PreviewSort,
    PreviewValue,
)
from pydantic import BaseModel, ConfigDict, Field


class PreviewConditionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)

    column: str = Field(min_length=1)
    operator: PreviewOperator
    value: PreviewValue = None


class PreviewSortRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    column: str = Field(min_length=1)
    direction: Literal["asc", "desc"]


class ExploreDatasetRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    version: str = Field(default="latest", min_length=1)
    filters: list[PreviewConditionRequest] = Field(default_factory=list, max_length=20)
    sort: PreviewSortRequest | None = None
    profile: str | None = None
    limit: int = Field(default=100, ge=1, le=1000)
    offset: int = Field(default=0, ge=0, le=2**63 - 1)

    def as_query(self) -> DatasetExplorationQuery:
        return DatasetExplorationQuery(
            filters=tuple(PreviewFilter(f.column, f.operator, f.value) for f in self.filters),
            sort=PreviewSort(self.sort.column, self.sort.direction) if self.sort else None,
            profile=self.profile,
            limit=self.limit,
            offset=self.offset,
        )
