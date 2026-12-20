import {
  nodeGroup,
  type LineageColorMode,
  type LineageGraphModel,
  type LineageGraphNode,
} from "./lineage-model";
export type Direction = "upstream" | "downstream";
export type Layout = "flow" | "group" | "rows";
export type Position = { x: number; y: number };
export type Positions = Record<string, Position>;
export type ViewState = {
  ids: string[];
  selected: string[];
  positions: Positions;
  mode: LineageColorMode;
  layout: Layout;
  colors: Record<string, string>;
};
export const unique = (entries: readonly string[]) =>
  Array.from(new Set(entries));
export const emptyView = (): ViewState => ({
  ids: [],
  selected: [],
  positions: {},
  mode: "resource",
  layout: "flow",
  colors: {},
});
export const canShow = (model: LineageGraphModel, ids: readonly string[]) =>
  unique(ids.filter((id) => model.nodesById.has(id)));
export function subset(
  model: LineageGraphModel,
  ids: readonly string[],
): LineageGraphModel {
  const set = new Set(ids);
  const nodes = model.nodes.filter((node) => set.has(node.id));
  return {
    nodes,
    edges: model.edges.filter(
      (e) => set.has(e.fromNodeId) && set.has(e.toNodeId),
    ),
    nodesById: new Map(nodes.map((node) => [node.id, node])),
  };
}
function indexLinks(model: LineageGraphModel, direction: Direction) {
  const index = new Map<string, Set<string>>();
  for (const edge of model.edges) {
    const [from, to] =
      direction === "downstream"
        ? [edge.fromNodeId, edge.toNodeId]
        : [edge.toNodeId, edge.fromNodeId];
    if (!index.has(from)) index.set(from, new Set());
    index.get(from)!.add(to);
  }
  return index;
}
export function neighbors(
  model: LineageGraphModel,
  ids: readonly string[],
  direction: Direction,
  levels = 1,
) {
  return traverse(indexLinks(model, direction), ids, levels);
}
function traverse(
  index: Map<string, Set<string>>,
  ids: readonly string[],
  levels: number,
) {
  const seen = new Set(ids);
  let frontier = [...seen];
  for (let depth = 0; depth < levels && frontier.length; depth++) {
    const next: string[] = [];
    for (const id of frontier)
      for (const target of index.get(id) ?? []) {
        if (!seen.has(target)) {
          seen.add(target);
          next.push(target);
        }
      }
    frontier = next;
  }
  ids.forEach((id) => seen.delete(id));
  return [...seen];
}
export function sharedNeighbors(
  model: LineageGraphModel,
  ids: readonly string[],
  direction: Direction,
) {
  if (ids.length < 2) return [];
  const index = indexLinks(model, direction);
  let matching = traverse(index, [ids[0]], Infinity);
  for (const id of ids.slice(1)) {
    const reaches = new Set(traverse(index, [id], Infinity));
    matching = matching.filter((m) => reaches.has(m));
    if (!matching.length) break;
  }
  return matching.filter((id) => !ids.includes(id));
}
export function between(model: LineageGraphModel, ids: readonly string[]) {
  if (ids.length < 2) return [];
  const up = new Set(neighbors(model, ids, "upstream", Infinity));
  return neighbors(model, ids, "downstream", Infinity).filter((id) =>
    up.has(id),
  );
}

export function initialView(
  model: LineageGraphModel,
  focus: string | null,
): ViewState {
  const view = emptyView();
  if (!focus)
    return { ...view, ids: model.nodes.slice(0, 60).map((n) => n.id) };
  if (!model.nodesById.has(focus)) return view;
  const roots = [focus];
  return {
    ...view,
    selected: roots,
    ids: unique([
      focus,
      ...neighbors(model, roots, "upstream"),
      ...neighbors(model, roots, "downstream"),
    ]),
  };
}

function graphColumns(model: LineageGraphModel) {
  const forward = indexLinks(model, "downstream");
  const back = indexLinks(model, "upstream");
  const ranks = new Map(model.nodes.map((n) => [n.id, 0]));
  const waiting = new Set(model.nodes.map((n) => n.id));
  const queue = model.nodes
    .filter((n) => !back.get(n.id)?.size)
    .map((n) => n.id);
  // A dependency cycle can exist across historical transactions. Break it once for layout only.
  while (waiting.size) {
    if (!queue.length) queue.push(waiting.values().next().value!);
    const id = queue.shift()!;
    if (!waiting.delete(id)) continue;
    for (const next of forward.get(id) ?? []) {
      if (!waiting.has(next)) continue;
      ranks.set(next, Math.max(ranks.get(next) ?? 0, (ranks.get(id) ?? 0) + 1));
      const remaining = back.get(next);
      remaining?.delete(id);
      if (!remaining?.size) queue.push(next);
    }
  }
  return ranks;
}

/** Columns follow the visible dependency structure. No hidden node is included in a layout. */
export function computeLineageLayout(
  model: LineageGraphModel,
  layout: Layout = "flow",
  mode: LineageColorMode = "resource",
) {
  const rank = graphColumns(model);
  const byColumn = new Map<number, LineageGraphNode[]>();
  const colors = unique(model.nodes.map((n) => nodeGroup(n, mode)[0])).sort();
  model.nodes.forEach((node, i) => {
    const key =
      layout === "group"
        ? colors.indexOf(nodeGroup(node, mode)[0])
        : layout === "rows"
          ? i % Math.max(1, Math.ceil(Math.sqrt(model.nodes.length)))
          : (rank.get(node.id) ?? 0);
    byColumn.set(key, [...(byColumn.get(key) ?? []), node]);
  });
  const height = Math.max(...[...byColumn.values()].map((c) => c.length), 1);
  const positions = new Map<string, Position>();
  for (const [column, nodes] of byColumn)
    nodes.forEach((node, row) => {
      positions.set(node.id, {
        x: column * 282 + 40,
        y:
          (row + (height - nodes.length) / 2) * 88 +
          60 +
          (node.kind === "dataset" ? 16 : 0),
      });
    });
  return positions;
}
export function layoutPositions(model: LineageGraphModel, view: ViewState) {
  const placed = computeLineageLayout(model, view.layout, view.mode);
  for (const node of model.nodes) {
    const point = view.positions[node.id];
    if (point) placed.set(node.id, point);
  }
  return placed;
}

export function alignSelected(
  model: LineageGraphModel,
  view: ViewState,
  axis: "x" | "y",
): Positions {
  const current = layoutPositions(model, view);
  const chosen = view.selected
    .filter((id) => current.has(id))
    .sort((a, b) => current.get(a)![axis] - current.get(b)![axis]);
  const startX = Math.min(...chosen.map((id) => current.get(id)!.x));
  const startY = Math.min(...chosen.map((id) => current.get(id)!.y));
  const next = { ...view.positions };
  chosen.forEach((id, i) => {
    next[id] = {
      x: startX + (axis === "x" ? i * 248 : 0),
      y: startY + (axis === "y" ? i * 85 : 0),
    };
  });
  return next;
}
