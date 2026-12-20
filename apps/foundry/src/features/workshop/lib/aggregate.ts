import type { GenericObject } from "@foundry-lite/sdk";

import type { AggregationMetric } from "./app-model";

const METRIC_LABELS: Record<AggregationMetric, string> = {
  count: "개수",
  sum: "합계",
  avg: "평균",
  min: "최소",
  max: "최대",
};

export function metricLabel(metric: AggregationMetric): string {
  return METRIC_LABELS[metric] ?? metric;
}

function numericValues(
  objects: readonly GenericObject[],
  property: string,
): number[] {
  const values: number[] = [];
  for (const object of objects) {
    const value = object.properties[property];
    if (typeof value === "number" && Number.isFinite(value)) values.push(value);
  }
  return values;
}

/** 객체 집합에 대한 단일 집계 값. count는 property 불필요. */
export function computeMetric(
  objects: readonly GenericObject[],
  metric: AggregationMetric,
  property?: string | null,
): number {
  if (metric === "count") return objects.length;
  if (!property) return 0;
  const values = numericValues(objects, property);
  if (values.length === 0) return 0;
  switch (metric) {
    case "sum":
      return values.reduce((total, value) => total + value, 0);
    case "avg":
      return values.reduce((total, value) => total + value, 0) / values.length;
    case "min":
      return Math.min(...values);
    case "max":
      return Math.max(...values);
    default:
      return 0;
  }
}

export type AggregateBucket = { label: string; value: number };

/** group-by 속성별 집계 버킷. 차트 축 데이터. */
export function groupAggregate(
  objects: readonly GenericObject[],
  groupByProperty: string,
  metric: AggregationMetric,
  property?: string | null,
): AggregateBucket[] {
  const buckets = new Map<string, GenericObject[]>();
  for (const object of objects) {
    const key = String(object.properties[groupByProperty] ?? "—");
    const list = buckets.get(key);
    if (list) list.push(object);
    else buckets.set(key, [object]);
  }
  return Array.from(buckets.entries())
    .map(([label, group]) => ({
      label,
      value: computeMetric(group, metric, property),
    }))
    .sort((a, b) => b.value - a.value);
}

export function formatMetricValue(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (Number.isInteger(value)) return value.toLocaleString("en-US");
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

/** Retain the raw property types across formatting, sorting and localization. */
export function chartValueKey(value: unknown): string {
  return JSON.stringify([typeof value, value]);
}

export type ChartFilter = {
  sourceId: string;
  objectApiName: string;
  groupBy: string;
  series: string | null;
  targets: readonly string[];
  keys: ReadonlySet<string>;
};

export function chartMatches(
  object: GenericObject,
  filter: ChartFilter,
): boolean {
  const category = chartValueKey(object.properties[filter.groupBy]);
  const series = chartValueKey(
    filter.series ? object.properties[filter.series] : null,
  );
  return filter.keys.has(chartCellKey(category, series));
}

export function chartCellKey(categoryKey: string, seriesKey: string): string {
  return JSON.stringify([categoryKey, seriesKey]);
}

export type CrossAggregate = {
  categories: string[];
  series: string[];
  categoryKeys: string[];
  seriesKeys: string[];
  matrix: number[][];
  present: boolean[][];
  categoryTotals: number[];
  segmented: boolean;
};

function displayKeys(values: Map<string, unknown>) {
  const labels = Array.from(values.values(), (value) =>
    value == null ? "—" : value === "" ? "(빈 문자열)" : String(value),
  );
  const counts = new Map<string, number>();
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
  return Array.from(values.values(), (value, i) => {
    const label = labels[i];
    if (counts.get(label) === 1) return label;
    const hint =
      value === null
        ? "null"
        : typeof value === "object"
          ? JSON.stringify(value)
          : typeof value;
    return label + " (" + hint + ")";
  });
}

export function crossAggregate(
  objects: readonly GenericObject[],
  groupByProperty: string,
  seriesProperty: string | null | undefined,
  metric: AggregationMetric,
  property?: string | null,
): CrossAggregate {
  const categories = new Map<string, unknown>();
  const series = new Map<string, unknown>();
  const groups = new Map<string, Map<string, GenericObject[]>>();
  for (const object of objects) {
    const category = object.properties[groupByProperty];
    const segment = seriesProperty ? object.properties[seriesProperty] : null;
    const ck = chartValueKey(category);
    const sk = chartValueKey(segment);
    categories.set(ck, category);
    series.set(sk, segment);
    if (!groups.has(ck)) groups.set(ck, new Map());
    const bucket = groups.get(ck)!;
    if (!bucket.has(sk)) bucket.set(sk, []);
    bucket.get(sk)!.push(object);
  }
  const categoryLabels = displayKeys(categories);
  const seriesKeys = Array.from(series.keys());
  const rows = Array.from(groups, ([key, bucket], index) => {
    const cells = seriesKeys.map((sk) => bucket.get(sk));
    return {
      label: categoryLabels[index],
      key,
      matrix: cells.map((list) =>
        list ? computeMetric(list, metric, property) : 0,
      ),
      present: cells.map(
        (list) =>
          !!list &&
          (metric === "count" ||
            (!!property && numericValues(list, property).length > 0)),
      ),
      // A row average is the average of its objects, never a sum of averages.
      total: computeMetric(
        Array.from(bucket.values()).flat(),
        metric,
        property,
      ),
    };
  }).sort((a, b) => b.total - a.total);

  return {
    categories: rows.map((row) => row.label),
    series: seriesProperty ? displayKeys(series) : ["전체"],
    categoryKeys: rows.map((row) => row.key),
    seriesKeys,
    matrix: rows.map((row) => row.matrix),
    present: rows.map((row) => row.present),
    categoryTotals: rows.map((row) => row.total),
    segmented: !!seriesProperty,
  };
}
