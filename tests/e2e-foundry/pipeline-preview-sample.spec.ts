import { expect, test } from "@playwright/test";
import {
  readCell,
  sampleFields,
  sampleSummary,
  sampleType,
  visibleSample,
} from "../../apps/foundry/src/features/pipelines/preview-table-model";

test("preview sample retains all authorized fields and handles sparse or repeated rows", () => {
  const items = [
    {
      id: "same",
      amount: 0,
      embedding: [0.5],
      units: [],
      securityEnvelope: { role: "internal" },
    },
    {
      id: "same",
      amount: null,
      ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => ["c" + i, i])),
    },
    { id: "last", constructor: "own" },
  ];
  const keys = sampleFields(items);
  expect(keys).toHaveLength(23);
  expect(keys).toContain("c19");
  expect(readCell(items[0], "constructor")).toBeUndefined();
  expect(readCell(items[2], "constructor")).toBe("own");
  expect(
    sampleSummary(visibleSample(items, null, null), "amount"),
  ).toMatchObject({
    count: 3,
    nulls: 1,
    missing: 1,
    distinct: 1,
    numeric: { bins: [{ label: "0", count: 1 }] },
  });
  const blank = visibleSample(
    items,
    { field: "amount", mode: "empty", text: "" },
    null,
  );
  expect(blank.map((r) => r.source)).toEqual([2, 3]);
});

test("preview distributions track the filtered sample, stable sorting and explicit time zones", () => {
  const items = [
    { x: 4, state: "AB", t: "2026-05-01T09:30:00+09:00" },
    { x: 2, state: "AB", t: "2026-05-01T01:00:00Z" },
    { x: 2, state: " acc ", t: "2026-05-01T01:00:00Z" },
    { x: null, state: "", t: "2026-05-01T00:30:00Z" },
  ];
  const rows = visibleSample(items, null, {
    field: "x",
    direction: "descending",
  });
  expect(rows.map((r) => r.source)).toEqual([1, 2, 3, 4]);
  expect(sampleType(items, "t")).toBe("timestamp");
  expect(sampleType([{ t: "2026-05-01T01:00:00" }], "t")).toBe("string");
  expect(
    visibleSample(items, null, { field: "t", direction: "ascending" }).map(
      (r) => r.source,
    ),
  ).toEqual([1, 4, 2, 3]);
  const numeric = sampleSummary(rows, "x").numeric!;
  expect(numeric.bins.map((b) => b.count)).toEqual([2, 1]);
  expect(numeric.metrics[2][1]).toBeCloseTo(8 / 3);
  expect(numeric.metrics[3][1]).toBeCloseTo(Math.sqrt(8 / 9));
  expect(
    sampleSummary(rows, "state").strings?.metrics.map((m) => m[1]),
  ).toEqual([1, 1, 2, 1]);
  const match = visibleSample(
    items,
    { field: "state", mode: "contains", text: "ab" },
    null,
  );
  expect(sampleSummary(match, "x").numeric?.metrics[2][1]).toBe(3);
  expect(sampleSummary([], "state").strings).toBeNull();
});
