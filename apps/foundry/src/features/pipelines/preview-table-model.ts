import type { PreviewRecord } from "./pipeline-preview-model";

export interface SampleOrder {
  field: string;
  direction: "ascending" | "descending";
}

export interface SampleFilter {
  field: string;
  mode: "contains" | "equals" | "empty" | "present";
  text: string;
}

export type SampleRow = { source: number; data: PreviewRecord };
export type Bucket = { label: string; count: number };

const internalFields = new Set(["securityEnvelope", "embedding", "units"]);
const preferred = [
  "id",
  "order_id",
  "name",
  "text",
  "pageNumber",
  "processorId",
];
const order = (field: string) => {
  const position = preferred.indexOf(field);
  return position < 0 ? preferred.length : position;
};

export function sampleFields(items: readonly PreviewRecord[]): string[] {
  const fields = new Set(items.flatMap((item) => Object.keys(item)));
  return [...fields]
    .filter((key) => !internalFields.has(key))
    .sort((a, b) => order(a) - order(b) || a.localeCompare(b));
}

export function readCell(item: PreviewRecord, field: string): unknown {
  return Object.hasOwn(item, field) ? item[field] : undefined;
}

function isTimestamp(value: string) {
  return (
    /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(
      value,
    ) && Number.isFinite(Date.parse(value))
  );
}

export function sampleType(items: readonly PreviewRecord[], field: string) {
  const types = new Set<string>();
  for (const row of items) {
    const value = readCell(row, field);
    if (value == null) continue;
    if (typeof value === "string" && isTimestamp(value)) types.add("timestamp");
    else types.add(Array.isArray(value) ? "array" : typeof value);
    if (types.size > 1) return "mixed";
  }
  return [...types][0] ?? "null";
}

function asText(value: unknown): string {
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

export function matchesFilter(data: PreviewRecord, filter: SampleFilter) {
  const value = readCell(data, filter.field);
  if (filter.mode === "empty") return value == null;
  if (filter.mode === "present") return value != null;
  if (filter.mode === "equals")
    return value != null && asText(value) === filter.text;
  return (
    !filter.text ||
    (value != null &&
      asText(value).toLowerCase().includes(filter.text.toLowerCase()))
  );
}

function compare(
  left: unknown,
  right: unknown,
  direction: SampleOrder["direction"],
) {
  if (left == null || right == null)
    return Number(left == null) - Number(right == null);
  let delta: number;
  if (typeof left === "number" && typeof right === "number")
    delta = left - right;
  else if (
    typeof left === "string" &&
    typeof right === "string" &&
    isTimestamp(left) &&
    isTimestamp(right)
  )
    delta = Date.parse(left) - Date.parse(right);
  else
    delta = asText(left).localeCompare(asText(right), "ko", { numeric: true });
  return direction === "ascending" ? delta : -delta;
}

export function visibleSample(
  items: readonly PreviewRecord[],
  filter: SampleFilter | null,
  sort: SampleOrder | null,
) {
  const rows = items.flatMap((data, index) =>
    !filter || matchesFilter(data, filter) ? [{ data, source: index + 1 }] : [],
  );
  if (!sort) return rows;
  return rows.sort((a, b) =>
    compare(
      readCell(a.data, sort.field),
      readCell(b.data, sort.field),
      sort.direction,
    ),
  );
}

export function sampleNumber(value: number) {
  return Number.isFinite(value)
    ? value.toLocaleString("ko-KR", { maximumSignificantDigits: 8 })
    : "—";
}

function numberDistribution(values: number[]) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const scale = Math.max(Math.abs(min), Math.abs(max)) || 1;
  const normalized = values.map((v) => v / scale);
  const mean =
    normalized.reduce((sum, value) => sum + value, 0) / values.length;
  const variance =
    normalized.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
    values.length;
  const low = min / scale;
  const span = max / scale - low;
  const size = span ? Math.min(8, Math.ceil(Math.sqrt(values.length))) : 1;
  const counts = Array<number>(size).fill(0);
  for (const value of normalized) {
    const bin = span
      ? Math.max(
          0,
          Math.min(size - 1, Math.floor(((value - low) / span) * size)),
        )
      : 0;
    counts[bin] += 1;
  }
  const bound = (index: number) =>
    sampleNumber((low + (span * index) / size) * scale);
  return {
    metrics: [
      ["최솟값", min],
      ["최댓값", max],
      ["평균", mean * scale],
      ["표준편차 (모집단)", Math.sqrt(variance) * scale],
    ] as const,
    bins: counts.map((count, i) => ({
      label:
        size === 1
          ? sampleNumber(min)
          : "[" + bound(i) + ", " + bound(i + 1) + (i + 1 === size ? "]" : ")"),
      count,
    })),
  };
}

function frequent(values: readonly string[]): Bucket[] {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts]
    .map(([label, count]) => ({ label, count }))
    .sort(
      (a, b) =>
        b.count - a.count ||
        a.label.localeCompare(b.label, "ko", { numeric: true }),
    )
    .slice(0, 8);
}

function stringDistribution(values: string[]) {
  const upper = values.filter(
    (v) => v !== v.toLowerCase() && v === v.toUpperCase(),
  ).length;
  const lower = values.filter(
    (v) => v !== v.toUpperCase() && v === v.toLowerCase(),
  ).length;
  return {
    metrics: [
      ["빈 문자열", values.filter((v) => v === "").length],
      ["양끝 공백", values.filter((v) => v.trim() !== v).length],
      ["대문자", upper],
      ["소문자", lower],
    ] as const,
    lengths: frequent(values.map((value) => String([...value].length))),
  };
}

export function sampleSummary(rows: readonly SampleRow[], field: string) {
  const all = rows.map(({ data }) => readCell(data, field));
  const values = all.filter((v) => v != null);
  const numeric =
    values.length &&
    values.every(
      (v): v is number => typeof v === "number" && Number.isFinite(v),
    )
      ? numberDistribution(values)
      : null;
  const strings =
    values.length && values.every((v): v is string => typeof v === "string")
      ? stringDistribution(values)
      : null;
  const serialized = values.map((v) => JSON.stringify(v));
  return {
    count: all.length,
    nulls: all.filter((v) => v === null).length,
    missing: all.filter((v) => v === undefined).length,
    distinct: new Set(serialized).size,
    numeric,
    strings,
    top: numeric ? [] : frequent(serialized),
  };
}
