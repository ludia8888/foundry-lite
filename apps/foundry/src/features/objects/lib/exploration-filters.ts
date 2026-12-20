import type { ObjectFilter } from "@foundry-lite/sdk";
import type { FoundryLiteOntologyObjectView } from "@foundry-lite/sdk/react";

import {
  buildObjectFilter,
  isNumericDataType,
  type ExplorationSnapshot,
} from "./explorer-model";

type View = FoundryLiteOntologyObjectView;

export function combineFilters(
  ...parts: Array<ObjectFilter | undefined>
): ObjectFilter | undefined {
  const filters = parts.filter(
    (item): item is ObjectFilter => item !== undefined,
  );
  if (filters.length < 2) return filters[0];
  return {
    and: filters.flatMap((item) => ("and" in item ? item.and : [item])),
  };
}

export function propertySearch(view: View) {
  return view.properties.filter(
    (p) =>
      (p.isSearchable ||
        p.isPrimaryKey ||
        p.apiName === view.objectType.titleProperty) &&
      ["string", "text", "keyword"].includes(p.dataType.toLowerCase()),
  );
}

export function snapshotFilter(view: View, snapshot?: ExplorationSnapshot) {
  if (!snapshot) return undefined;
  const { pills, search } = snapshot;
  const text: ObjectFilter[] = search
    ? propertySearch(view).map((p) => ({
        property: p.apiName,
        op: "contains",
        value: search,
      }))
    : [];
  // A search that cannot be expressed must never broaden the result.
  const keyword: ObjectFilter | undefined = !search
    ? undefined
    : text.length === 0
      ? idFilter(view, [])
      : text.length === 1
        ? text[0]
        : { or: text };
  return combineFilters(buildObjectFilter(pills), keyword);
}

export function idFilter(view: View, ids: string[]): ObjectFilter {
  const primary = view.properties.find(
    (p) => p.apiName === view.primaryKeyProperty,
  );
  return {
    property: view.primaryKeyProperty,
    op: "in",
    value:
      primary && isNumericDataType(primary.dataType)
        ? ids.map((id) => {
            const value = Number(id);
            if (
              !Number.isFinite(value) ||
              (Number.isInteger(value) && !Number.isSafeInteger(value))
            ) {
              throw new Error("이 객체의 식별자를 정확하게 읽을 수 없습니다.");
            }
            return value;
          })
        : ids,
  };
}
