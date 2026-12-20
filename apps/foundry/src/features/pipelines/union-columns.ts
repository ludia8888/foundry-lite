import type { PipelineSchemaColumn } from "@foundry-lite/sdk";

type Column = { position: number; type: string; name: string };
export type UnionColumn = {
  name: string;
  expectedPosition: number | null;
  actualPosition: number | null;
  expectedType: string | null;
  actualType: string | null;
};

function indexColumns(schema: readonly PipelineSchemaColumn[]) {
  const seen = new Map<string, number>();
  const result = new Map<string, Column>();
  schema.forEach(({ name, type }, index) => {
    const occurrence = (seen.get(name) ?? 0) + 1;
    seen.set(name, occurrence);
    result.set(JSON.stringify([name, occurrence]), {
      name,
      position: index + 1,
      type: type.toLowerCase(),
    });
  });
  return result;
}

export function unionColumns(
  first: readonly PipelineSchemaColumn[] = [],
  other: readonly PipelineSchemaColumn[] = [],
): UnionColumn[] {
  const left = indexColumns(first);
  const right = indexColumns(other);
  const keys = new Set([...left.keys(), ...right.keys()]);
  return Array.from(keys, (key) => {
    const expected = left.get(key);
    const actual = right.get(key);
    return {
      name: expected?.name ?? actual?.name ?? "",
      expectedPosition: expected?.position ?? null,
      actualPosition: actual?.position ?? null,
      expectedType: expected?.type ?? null,
      actualType: actual?.type ?? null,
    };
  });
}

export function unionDifference(column: UnionColumn) {
  if (column.actualPosition == null) return "누락";
  if (column.expectedPosition == null) return "추가";
  const wrongType = column.expectedType !== column.actualType;
  const moved = column.expectedPosition !== column.actualPosition;
  if (wrongType && moved) return "유형·순서";
  if (wrongType) return "유형";
  return moved ? "순서" : "";
}

export function isUnionColumn(value: unknown): value is UnionColumn {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.name === "string" &&
    [item.expectedType, item.actualType].every(
      (t) => t === null || typeof t === "string",
    ) &&
    [item.expectedPosition, item.actualPosition].every(
      (p) => p === null || typeof p === "number",
    )
  );
}
