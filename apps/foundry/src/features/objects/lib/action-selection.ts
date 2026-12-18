import type {
  FoundryLiteGeneratedClient,
  GenericObject,
  ObjectFilter,
  ActionBatchSelection,
} from "@foundry-lite/sdk";
import type {
  FoundryLiteOntologyObjectView as View,
  FoundryLiteOntologyActionView as Action,
} from "@foundry-lite/sdk/react";
import { combineFilters, idFilter } from "./exploration-filters";

export const MAX_ACTION_TARGETS = 1000;
const QUERY_PAGE_SIZE = 500;

export type ResultSelection = {
  where?: ObjectFilter;
  ids: ReadonlySet<string>;
  count: number;
};

export function groupActionReason(action: Action): string | null {
  const { mutations, writebacks, parameters, rules, rulesV2, sideEffects } =
    action.action.definition;
  if (!action.isEnabled) return "현재 사용할 수 없는 작업입니다.";
  if (Array.isArray(writebacks) && writebacks.length)
    return "외부 시스템에 쓰는 작업은 한 건씩 실행하세요.";
  if (
    (Array.isArray(sideEffects) && sideEffects.length) ||
    (Array.isArray(rules) && rules.length) ||
    (Array.isArray(rulesV2) && rulesV2.length) ||
    ["function", "effects", "actionLog", "revert"].some((key) => {
      const field = action.action.definition[key];
      return Array.isArray(field) ? field.length > 0 : !!field;
    }) ||
    !Array.isArray(mutations) ||
    !mutations.length ||
    mutations.some((item) => item?.type !== "setProperty")
  )
    return "이 작업의 규칙은 한 건씩 적용할 수 있습니다.";
  if (
    Array.isArray(parameters) &&
    parameters.some(
      (p) =>
        p?.default != null ||
        p?.overrides?.length ||
        ![
          "string",
          "integer",
          "long",
          "float",
          "double",
          "decimal",
          "boolean",
          "date",
          "timestamp",
        ].includes(p?.type),
    )
  ) {
    return "개별 기본값이나 복합 입력이 필요한 작업입니다.";
  }
  return null;
}

export function describeAction(action: Action) {
  const definition = action.action.definition;
  const description = definition.description;
  if (typeof description === "string" && description.trim()) return description;
  const columns = Array.isArray(definition.mutations)
    ? definition.mutations
        .map((m) => m?.property)
        .filter((name) => typeof name === "string")
    : [];
  return columns.length
    ? columns.join(", ") + " 변경"
    : action.targetObjectApiName + " · 입력 " + action.parameterCount + "개";
}

export async function resolveSelection(
  client: FoundryLiteGeneratedClient,
  view: View,
  scope: ResultSelection,
): Promise<GenericObject[]> {
  const { count, ids, where } = scope;
  if (
    !Number.isSafeInteger(count) ||
    count < 1 ||
    count > MAX_ACTION_TARGETS ||
    (ids.size && ids.size !== count)
  )
    throw new Error("1~1,000개 항목을 선택하세요.");
  const filter = ids.size
    ? combineFilters(where, idFilter(view, Array.from(ids)))
    : where;
  const result = new Map<string, GenericObject>();
  const seen = new Set<string>();
  let cursor: string | undefined;
  const invalid = () =>
    new Error(
      "결과나 열람 권한이 달라졌습니다. 새로고침한 뒤 대상을 다시 확인하세요.",
    );
  do {
    const page = await client.objects.generic.query(view.apiName, {
      filter,
      cursor,
      limit: Math.min(count + 1, QUERY_PAGE_SIZE),
    });
    for (const item of page.items) {
      if (
        item.objectType !== view.apiName ||
        !item.objectId ||
        !Number.isSafeInteger(item.objectVersion) ||
        item.objectVersion < 1 ||
        result.has(item.objectId) ||
        (ids.size && !ids.has(item.objectId))
      )
        throw invalid();
      result.set(item.objectId, item);
    }
    cursor = page.nextCursor ?? undefined;
    if (
      result.size > count ||
      (cursor &&
        (seen.has(cursor) || result.size === count || !page.items.length))
    )
      throw invalid();
    if (cursor) seen.add(cursor);
  } while (cursor);
  if (result.size !== count) throw invalid();
  return Array.from(result.values());
}

export function batchSelection(
  view: View,
  rows: GenericObject[],
  params: Record<string, unknown>,
): ActionBatchSelection {
  return {
    objectType: view.apiName,
    targets: rows.map(({ objectId, objectVersion }) => ({
      objectId,
      expectedObjectVersion: objectVersion,
    })),
    params: { ...params },
  };
}

export function resultLabel(count: number, isChecked: boolean) {
  return (
    (isChecked ? "선택한 " : "검색 결과 전체 ") +
    count.toLocaleString("ko-KR") +
    "개"
  );
}
