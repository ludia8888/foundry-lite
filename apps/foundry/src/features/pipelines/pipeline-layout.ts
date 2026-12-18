import type {
  PipelineCanvasGraph,
  PipelineCanvasNode,
  PositionsByNodeId,
} from "./pipeline-model";

const inputGap = 176;
const stepGap = 318;

function centerOffset(node: PipelineCanvasNode) {
  if (node.kind === "output") return 15;
  return node.type === "join" ? 62 : 40;
}

export function inputPosition(positions: PositionsByNodeId) {
  const occupied = Object.values(positions);
  const x = Math.min(60, ...occupied.map((point) => point.x));
  let y = 60;
  while (
    occupied.some(
      (point) => Math.abs(point.x - x) < 235 && Math.abs(point.y - y) < 140,
    )
  )
    y += inputGap;
  return { x, y };
}

// Align the new step with the center of its inputs. Do not move any user-positioned card.
export function stepPosition(
  positions: PositionsByNodeId,
  inputs: PipelineCanvasNode[],
  added: PipelineCanvasNode,
) {
  const anchors = inputs.map((node) => positions[node.id] ?? { x: 60, y: 60 });
  const x = Math.max(...anchors.map((point) => point.x)) + stepGap;
  const center =
    anchors.reduce(
      (sum, point, i) => sum + point.y + centerOffset(inputs[i]),
      0,
    ) / anchors.length;
  let y = center - centerOffset(added);
  const occupied = Object.values(positions);
  while (
    occupied.some(
      (point) => Math.abs(point.x - x) < 235 && Math.abs(point.y - y) < 140,
    )
  )
    y += inputGap;
  return { x, y };
}

export function arrangeColumns(
  graph: PipelineCanvasGraph,
  depths: Record<string, number>,
): PositionsByNodeId {
  const positions: PositionsByNodeId = {};
  const layers = new Map<number, PipelineCanvasNode[]>();
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  for (const node of graph.nodes) {
    const depth = depths[node.id] ?? 0;
    const layer = layers.get(depth) ?? [];
    layer.push(node);
    layers.set(depth, layer);
  }
  for (const depth of [...layers.keys()].sort((a, b) => a - b)) {
    const wants = layers.get(depth)!.map((node, i) => {
      const incoming = graph.edges.filter(
        (e) =>
          e.target === node.id && positions[e.source] && nodeMap.has(e.source),
      );
      const centers = incoming.map(
        (edge) =>
          positions[edge.source].y + centerOffset(nodeMap.get(edge.source)!),
      );
      const target = centers.length
        ? centers.reduce((sum, y) => sum + y, 0) / centers.length -
          centerOffset(node)
        : 60 + i * inputGap;
      return { node, target };
    });
    let floor = 0;
    for (const { node, target } of wants.sort((a, b) => a.target - b.target)) {
      const y = Math.max(floor, target);
      positions[node.id] = { x: 60 + depth * stepGap, y };
      floor = y + inputGap;
    }
  }
  return positions;
}
