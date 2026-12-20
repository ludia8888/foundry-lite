import type { PipelineSchemaColumn } from "@foundry-lite/sdk";
import type { PipelineCanvasNode } from "./pipeline-model";

export type MatchKeys = {
  leftKey: string;
  rightKey: string;
  nullSafe?: boolean;
};
export type Side = "left" | "right";
export type JoinField = { side: Side; source: string; name: string };
export type StepLink = MatchKeys & {
  secondId: string;
  joinType: string;
  swapped: boolean;
  additionalKeys: MatchKeys[];
  prefix: string;
  excluded: string[];
  renamed: Record<string, string>;
  unionOthers: string[];
};
export const emptyLink = (): StepLink => ({
  secondId: "",
  leftKey: "",
  rightKey: "",
  joinType: "inner",
  swapped: false,
  additionalKeys: [],
  prefix: "",
  excluded: [],
  renamed: {},
  unionOthers: [],
});
export const fieldId = (side: Side, name: string) => side + "." + name;

export function linkedSources(
  source: PipelineCanvasNode,
  second: PipelineCanvasNode | undefined,
  link: StepLink,
) {
  return link.swapped
    ? { left: second, right: source }
    : { left: source, right: second };
}

export function swapSides(link: StepLink): StepLink {
  const swap = ({ leftKey, rightKey, nullSafe }: MatchKeys) => ({
    nullSafe,
    leftKey: rightKey,
    rightKey: leftKey,
  });
  const reverse = (id: string) =>
    id.startsWith("left.") ? "right." + id.slice(5) : "left." + id.slice(6);
  const renamed = Object.fromEntries(
    Object.entries(link.renamed).map(([id, name]) => [reverse(id), name]),
  );
  return {
    ...link,
    ...swap(link),
    swapped: !link.swapped,
    additionalKeys: link.additionalKeys.map(swap),
    excluded: link.excluded.map(reverse),
    renamed,
  };
}

function unique(name: string, used: Set<string>) {
  let next = name,
    index = 0;
  while (used.has(next.toLowerCase())) next = name + "_" + ++index;
  used.add(next.toLowerCase());
  return next;
}

const identifier = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const usable = (name: string) =>
  identifier.test(name) && name.toLowerCase() !== "securityenvelope";
export const sides = ["left", "right"] as const;
export function fieldProjection(
  link: StepLink,
  inputs: Partial<Record<Side, PipelineCanvasNode | undefined>>,
) {
  const used = new Set<string>();
  const fields: JoinField[] = [];
  for (const side of sides) {
    for (const column of inputs[side]?.schema ?? []) {
      const id = fieldId(side, column.name);
      if (link.excluded.includes(id)) continue;
      const generated = (side === "right" ? link.prefix : "") + column.name;
      const name = link.renamed[id] ?? generated;
      fields.push({ side, source: column.name, name: unique(name, used) });
    }
  }
  return fields;
}
function matchError(
  pair: MatchKeys,
  left: PipelineCanvasNode,
  right: PipelineCanvasNode,
) {
  if (
    !left.schema?.some((c) => c.name === pair.leftKey) ||
    !right.schema?.some((c) => c.name === pair.rightKey)
  ) {
    return "양쪽 입력에서 기준 열을 하나씩 선택하세요.";
  }
  return usable(pair.leftKey) && usable(pair.rightKey)
    ? null
    : "기준 열 이름을 확인하세요.";
}

export function joinIssue(
  link: StepLink,
  left: PipelineCanvasNode,
  right: PipelineCanvasNode,
) {
  const pairs = [link, ...link.additionalKeys];
  for (const pair of pairs) {
    const issue = matchError(pair, left, right);
    if (issue) return issue;
  }
  if (
    new Set(pairs.map((pair) => pair.leftKey + "." + pair.rightKey)).size !==
    pairs.length
  )
    return "이미 추가한 결합 조건입니다.";
  if (link.prefix && !identifier.test(link.prefix))
    return "접두사는 영문이나 밑줄로 시작하고 영문, 숫자와 밑줄만 사용할 수 있습니다.";
  const fields = fieldProjection(link, { left, right });
  if (!fields.length) return "출력에 포함할 열을 하나 이상 고르세요.";
  if (fields.some((field) => !usable(field.source) || !usable(field.name)))
    return "출력 열 이름을 확인하세요.";
  return null;
}

export function joinConfig(
  link: StepLink,
  left: PipelineCanvasNode,
  right: PipelineCanvasNode,
) {
  const { leftKey, rightKey, joinType, additionalKeys } = link;
  const project = Boolean(
    link.prefix || link.excluded.length || Object.keys(link.renamed).length,
  );
  return {
    leftKey,
    rightKey,
    joinType,
    nullSafe: link.nullSafe || undefined,
    additionalKeys: additionalKeys.length ? additionalKeys : undefined,
    joinColumns: project ? fieldProjection(link, { left, right }) : undefined,
    rightPrefix: link.prefix || undefined,
  };
}

export function joinedColumns(
  schemas: readonly PipelineSchemaColumn[][],
  config: Record<string, unknown>,
) {
  const { joinType, joinColumns } = config;
  const used = new Set<string>();
  const nullable = (side: number) =>
    joinType === "full outer" || joinType === (side === 0 ? "right" : "left");
  if (Array.isArray(joinColumns)) {
    return joinColumns.flatMap((value: unknown) => {
      if (!value || typeof value !== "object") return [];
      const field = value as Partial<JoinField>;
      const index = field.side === "left" ? 0 : 1;
      const source = schemas[index]?.find((c) => c.name === field.source);
      if (!source || typeof field.name !== "string") return [];
      return [
        {
          ...source,
          name: field.name,
          nullable: nullable(index) ? true : source.nullable,
        },
      ];
    });
  }
  return schemas.flatMap((columns, side) =>
    columns.map((column) => ({
      ...column,
      name: unique(column.name, used),
      nullable: nullable(side) ? true : column.nullable,
    })),
  );
}
