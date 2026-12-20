import {
  emptyLink,
  fieldId,
  fieldProjection,
  sides,
  type JoinField,
  type StepLink,
} from "./join-columns";
import {
  nodeDataOf,
  normalizeJoinType,
  type PipelineCanvasGraph,
  type PipelineCanvasNode,
} from "./pipeline-model";

export function stepInputs(graph: PipelineCanvasGraph, targetId: string) {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const edges = graph.edges.filter((edge) => edge.target === targetId);
  const index = (port?: string | null) => (port === "right" ? 1 : 0);
  return edges
    .sort((a, b) => index(a.targetHandle) - index(b.targetHandle))
    .flatMap((edge) => {
      const node = nodes.get(edge.source);
      return node ? [node] : [];
    });
}

export function restoreLink(
  node: PipelineCanvasNode,
  inputs: PipelineCanvasNode[],
): StepLink {
  const data = nodeDataOf(node);
  const [left, right, ...remaining] = inputs;
  if (!left || !right) return emptyLink();
  const link = {
    ...emptyLink(),
    secondId: right.id,
    unionOthers: remaining.map((item) => item.id),
    leftKey: String(data.leftKey ?? ""),
    rightKey: String(data.rightKey ?? ""),
    joinType: normalizeJoinType(data.joinType),
    nullSafe: data.nullSafe === true || undefined,
    prefix: String(data.rightPrefix ?? ""),
  };
  if (Array.isArray(data.additionalKeys)) {
    link.additionalKeys = data.additionalKeys.map((pair) => ({
      leftKey: String(pair?.leftKey ?? ""),
      rightKey: String(pair?.rightKey ?? ""),
      nullSafe: pair?.nullSafe === true || undefined,
    }));
  }
  if (!Array.isArray(data.joinColumns)) return link;
  const selected = new Map<string, string>();
  for (const field of data.joinColumns as JoinField[]) {
    if (field?.side && field.source && field.name)
      selected.set(fieldId(field.side, field.source), field.name);
  }
  const sources = { left, right };
  link.excluded = sides.flatMap((side) =>
    (sources[side].schema ?? [])
      .map((column) => fieldId(side, column.name))
      .filter((id) => !selected.has(id)),
  );
  for (const item of fieldProjection(link, sources)) {
    const key = fieldId(item.side, item.source);
    const actual = selected.get(key);
    if (actual && item.name !== actual) link.renamed[key] = actual;
  }
  return link;
}
