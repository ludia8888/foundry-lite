import type {
  SavedExploration,
  SavedExplorationLayout,
  SavedExplorationPill,
} from "@foundry-lite/sdk";
import type { FoundryLiteOntologyObjectView as View } from "@foundry-lite/sdk/react";
import {
  createExploration,
  createPillId,
  type Exploration,
  type FilterPill,
} from "./explorer-model";
import type { SortSpec } from "../components/ResultsRail";
import type { ExploreViewTab } from "../components/ActionBar";

function savePill(pill: FilterPill): SavedExplorationPill {
  return { property: pill.property, op: pill.op, value: pill.value };
}

export function captureLayout(
  current: Exploration,
  view: ExploreViewTab,
  sort: SortSpec | null,
): SavedExplorationLayout | null {
  const { comparison, charts } = current;
  // A saved query must never lose a linked source, a fixed set or a comparison scope.
  if (
    current.linkOrigin ||
    current.savedScope ||
    current.file?.kind === "list" ||
    comparison?.target.kind === "saved"
  )
    return null;
  return {
    view,
    sort,
    pills: current.pills.map(savePill),
    search: current.search,
    hiddenProperties: current.hiddenProperties ?? [],
    charts:
      charts?.map((c) => ({
        property: c.property,
        kind: c.kind,
        wide: c.wide,
        link: c.link ?? null,
        target: c.target ?? null,
        metric: c.metric ?? "count",
        stackBy: c.stackBy ?? null,
      })) ?? null,
    comparison: comparison
      ? {
          basePills: comparison.base.pills.map(savePill),
          baseSearch: comparison.base.search,
          condition:
            comparison.target.kind === "condition"
              ? savePill(comparison.target.pill)
              : null,
          color: comparison.color,
          side: comparison.side,
        }
      : null,
  };
}

export function fromSavedView(view: View, file: SavedExploration): Exploration {
  const info = file.exploration;
  if (info.objectType !== view.apiName)
    throw new Error("객체 유형이 바뀌었습니다.");
  const current = createExploration(info.objectType);
  current.file = {
    id: info.id,
    name: info.name,
    kind: info.kind,
    version: file.version,
  };
  const { layout, objectIds } = file.document;
  if (info.kind === "list" && objectIds && !layout) return current;
  if (!layout || objectIds || info.kind !== "exploration")
    throw new Error("저장된 범위를 확인할 수 없습니다.");
  function readPill(pill: SavedExplorationPill): FilterPill {
    const field = view.properties.find((p) => p.apiName === pill.property);
    if (!field) throw new Error("이제 사용할 수 없는 속성이 있습니다.");
    return { ...pill, id: createPillId(), dataType: field.dataType };
  }
  const pills = layout.pills.map(readPill);
  const comparison = layout.comparison;
  return {
    ...current,
    search: layout.search,
    pills,
    history: [{ pills, search: layout.search }],
    hiddenProperties: layout.hiddenProperties,
    charts: layout.charts?.map((c) => ({
      id: createPillId(),
      property: c.property,
      kind: c.kind,
      wide: c.wide,
      stackBy: c.stackBy ?? undefined,
      link: c.link ?? undefined,
      target: c.target ?? undefined,
      metric: c.metric,
    })),
    comparison: comparison
      ? {
          base: {
            pills: comparison.basePills.map(readPill),
            search: comparison.baseSearch,
          },
          target: comparison.condition
            ? { kind: "condition", pill: readPill(comparison.condition) }
            : { kind: "all" },
          color: comparison.color,
          side: comparison.side,
        }
      : undefined,
  };
}

export function fileUrl(id: string, version?: number) {
  const params = new URLSearchParams({ exploration: id });
  if (version !== undefined) params.set("version", String(version));
  return "/objects?" + params.toString();
}
