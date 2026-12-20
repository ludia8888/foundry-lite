import type {
  CodeBuild,
  CodeBuildOutput,
  CodeImpactNode,
} from "@foundry-lite/sdk";

export type Side = CodeBuildOutput["side"];
export type Pair = { head?: CodeBuildOutput; base?: CodeBuildOutput };
export type ImpactRow = {
  node: CodeImpactNode;
  pair: Pair;
  failed?: Side;
  stale: boolean;
};
export type Kind = "new" | "modified" | "derived";

export function kindOf(node: CodeImpactNode): Kind {
  if (!node.isDirect) return "derived";
  return node.baseDatasetRef ? "modified" : "new";
}

export function includeIntermediates(
  nodes: CodeImpactNode[],
  targets: string[],
) {
  const pending = nodes.filter(
    (n) => n.isDirect || targets.includes(n.apiName),
  );
  const selected = new Set<string>();
  const producers = new Map<string, CodeImpactNode[]>();
  for (const node of nodes) {
    const matches = producers.get(node.datasetRef) ?? [];
    matches.push(node);
    producers.set(node.datasetRef, matches);
  }
  while (pending.length) {
    const current = pending.pop();
    if (!current || selected.has(current.apiName)) continue;
    selected.add(current.apiName);
    for (const ref of current.inputs)
      pending.push(...(producers.get(ref) ?? []));
  }
  return nodes.filter((n) => selected.has(n.apiName));
}

export function toImpactRows(
  nodes: CodeImpactNode[],
  build: CodeBuild | null,
): ImpactRow[] {
  const outputs = new Map<string, Pair>();
  for (const output of build?.outputs ?? []) {
    const pair = outputs.get(output.apiName) ?? {};
    pair[output.side] = output;
    outputs.set(output.apiName, pair);
  }
  return nodes.map((node) => ({
    node,
    pair: outputs.get(node.apiName) ?? {},
    failed:
      build?.failure?.apiName === node.apiName ? build.failure.side : undefined,
    stale:
      node.isStale ||
      !!build?.changedInputs.length ||
      build?.isCurrentCommit === false,
  }));
}
export function needsBuild({ node, pair, stale }: ImpactRow) {
  return stale || !pair.head || (!!node.baseDatasetRef && !pair.base);
}
export function schemaDelta({ node, pair: { head, base } }: ImpactRow) {
  if (!head || (!base && node.baseDatasetRef)) return null;
  const previous = base?.columns ?? {};
  const current = head.columns;
  return Array.from(
    new Set([...Object.keys(current), ...Object.keys(previous)]),
  ).map((name) => {
    const before = Object.hasOwn(previous, name) ? previous[name] : null;
    const after = Object.hasOwn(current, name) ? current[name] : null;
    return {
      name,
      before,
      after,
      kind: !before
        ? "added"
        : !after
          ? "removed"
          : before !== after
            ? "changed"
            : "same",
    };
  });
}

export function sideStatus(row: ImpactRow, side: Side) {
  if (side === "base" && !row.node.baseDatasetRef)
    return { text: "해당 없음", tone: "muted" };
  if (row.failed === side) return { text: "빌드 실패", tone: "bad" };
  if (!row.pair[side]) return { text: "빌드 전", tone: "muted" };
  if (row.stale) return { text: "이전 결과", tone: "warning" };
  return { text: "최신", tone: "good" };
}
