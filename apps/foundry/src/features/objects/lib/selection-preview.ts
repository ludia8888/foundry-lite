import type { ObjectRef } from "./explorer-model";
import type { GenericObject, ObjectFilter } from "@foundry-lite/sdk";
import type { FoundryLiteOntologyObjectView as View } from "@foundry-lite/sdk/react";

export const MAX_PREVIEW = 20;
export type PreviewData = {
  view: View;
  where?: ObjectFilter;
  version: string | undefined;
  revision: number;
  onOpen: (row: ObjectRef) => void;
  onReload: () => void;
  onCatalog: () => void;
  onAction: () => void;
};

export type Pair = [string, string | null];

export function previewPair(ids: readonly string[], prior: Pair): Pair {
  const first = ids.includes(prior[0])
    ? prior[0]
    : (ids.find((id) => id !== prior[1]) ?? ids[0]);
  const second =
    prior[1] && prior[1] !== first && ids.includes(prior[1])
      ? prior[1]
      : (ids.find((id) => id !== first) ?? null);
  return [first ?? "", second];
}

export function selectPreview(pair: Pair, side: 0 | 1, id: string): Pair {
  if (side === 0) return [id, id === pair[1] ? pair[0] : pair[1]];
  return [id === pair[0] ? (pair[1] ?? pair[0]) : pair[0], id];
}

// Compare only returned values. A missing property and a redacted value should
// never reveal which one exists in an unfiltered data source.
function normalized(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalized);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, normalized(v)]),
    );
  }
  return value ?? null;
}
export function isUnavailable(value: unknown): boolean {
  if (value === "***MASKED***" || value === "***REDACTED***") return true;
  return (
    value != null &&
    typeof value === "object" &&
    Object.values(value).some(isUnavailable)
  );
}

export function previewValues(rows: GenericObject[], view: View) {
  return view.properties
    .filter((p) => rows.every((r) => Object.hasOwn(r.properties, p.apiName)))
    .map((p) => {
      const values = rows.map((row) => row.properties[p.apiName]);
      return {
        property: p,
        values,
        different:
          rows.length > 1 &&
          !values.some(isUnavailable) &&
          JSON.stringify(normalized(values[0])) !==
            JSON.stringify(normalized(values[1])),
      };
    });
}
