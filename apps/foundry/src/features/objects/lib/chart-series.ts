import type {
  ObjectAggregateRequest,
  ObjectAggregationGroup,
} from "@foundry-lite/sdk";
import type { FoundryLiteOntologyObjectView as View } from "@foundry-lite/sdk/react";
import {
  createPillId,
  formatPropertyValue,
  groupableProperties,
  type ChartSpec,
  type FilterPill,
} from "./explorer-model";
import { linkTypesOf } from "../hooks/use-object-links";

export type ChartSlice = {
  value: number;
  raw: unknown;
  split: unknown;
  key: string;
  label: string;
  name: string;
};
export type Series = {
  key: string;
  label: string;
  raw: unknown;
  values: [ChartSlice[], ChartSlice[]];
};

export function makeChart(
  property: string,
  kind: ChartSpec["kind"] = "distribution",
): ChartSpec {
  return { id: createPillId(), property, kind, wide: kind === "bar" };
}

export function availableLinks(view: View, views: Record<string, View>) {
  return linkTypesOf(view).flatMap((link) => {
    const target =
      views[
        link.fromObjectType === view.apiName
          ? link.toObjectType
          : link.fromObjectType
      ];
    return target ? [{ link: link.apiName, target }] : [];
  });
}

export function categories(view: View) {
  const candidates = groupableProperties(view);
  return candidates.length
    ? candidates
    : view.properties.filter((p) => p.isPrimaryKey);
}

export function defaultCharts(view: View, views: Record<string, View>) {
  const properties = categories(view);
  if (!properties.length) return [];
  const preferred =
    properties.find((p) => p.apiName === "status" || p.apiName === "region") ??
    properties[0];
  const rest = properties.filter((p) => p.apiName !== preferred.apiName);
  const charts: ChartSpec[] = [
    { ...makeChart(preferred.apiName, "bar"), stackBy: rest.at(-1)?.apiName },
  ];
  const connected = availableLinks(view, views)[0];
  if (connected) {
    const groups = categories(connected.target);
    const group =
      groups.find((p) => p.apiName === "status" || p.apiName === "region") ??
      groups[0];
    if (group)
      charts.push({
        ...makeChart(group.apiName, "linked"),
        link: connected.link,
        target: connected.target.apiName,
      });
  }
  if (rest[0]) charts.push(makeChart(rest[0].apiName));
  return charts;
}

export function metricRequest(
  metric = "count",
): ObjectAggregateRequest["select"] {
  const [fn, property] = metric.split(":");
  if (
    !property ||
    (fn !== "sum" && fn !== "avg" && fn !== "min" && fn !== "max")
  )
    return [{ function: "count" }];
  return [{ function: "count" }, { function: fn, property, name: "metric" }];
}

export function seriesFor(
  chart: ChartSpec,
  primary: ObjectAggregationGroup[],
  secondary: ObjectAggregationGroup[],
): Series[] {
  const groups = new Map<string, Series>();
  [primary, secondary].forEach((items, side) => {
    for (const item of items) {
      const raw = item.key[chart.property];
      const key = JSON.stringify(raw);
      const label = formatPropertyValue(raw);
      const split = chart.stackBy ? item.key[chart.stackBy] : undefined;
      const value =
        item.metrics[
          chart.metric && chart.metric !== "count" ? "metric" : "count"
        ];
      const row = groups.get(key) ?? {
        key,
        label,
        raw,
        values: [[], []] as Series["values"],
      };
      if (value != null && Number.isFinite(value))
        row.values[side].push({
          value,
          raw,
          split,
          key: JSON.stringify([raw, split]),
          label,
          name: chart.stackBy ? formatPropertyValue(split) : "",
        });
      groups.set(key, row);
    }
  });
  return [...groups.values()].sort(
    (a, b) => magnitude(b) - magnitude(a) || a.label.localeCompare(b.label),
  );
}

function magnitude(series: Series) {
  return Math.max(
    ...series.values.map((parts) =>
      parts.reduce((sum, part) => sum + Math.abs(part.value), 0),
    ),
  );
}

export function chartPill(
  view: View,
  property: string,
  value: unknown,
): FilterPill | null {
  const prop = view.properties.find((p) => p.apiName === property);
  if (
    !prop ||
    (typeof value !== "string" &&
      typeof value !== "number" &&
      typeof value !== "boolean")
  )
    return null;
  return {
    id: createPillId(),
    property,
    op: "eq",
    value: String(value),
    dataType: prop.dataType,
  };
}

export function scaleFor(series: Series[]) {
  let high = 0,
    low = 0;
  for (const group of series) {
    for (const side of group.values) {
      high = Math.max(
        high,
        side.reduce((n, s) => n + Math.max(0, s.value), 0),
      );
      low = Math.min(
        low,
        side.reduce((n, s) => n + Math.min(0, s.value), 0),
      );
    }
  }
  return { high, low, range: high - low || 1 };
}
