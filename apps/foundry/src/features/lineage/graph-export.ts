import { layoutPositions, type ViewState } from "./graph-tools";
import { nodeColorway, type LineageGraphModel } from "./lineage-model";

const ns = "http://www.w3.org/2000/svg";

function element(
  tag: string,
  attrs: Record<string, string | number>,
  label?: string,
) {
  const node = document.createElementNS(ns, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (label !== undefined) node.textContent = label;
  return node;
}

/** Create a data-only vector export using DOM text nodes so resource names cannot produce markup. */
export function exportLineageSvg(model: LineageGraphModel, state: ViewState) {
  if (!model.nodes.length) return;
  const pos = layoutPositions(model, state);
  const x = [...pos.values()].map((p) => p.x),
    y = [...pos.values()].map((p) => p.y);
  const x0 = Math.min(...x) - 28,
    y0 = Math.min(...y) - 28;
  const width = Math.max(...x) - x0 + 260,
    height = Math.max(...y) - y0 + 92;
  const root = element("svg", {
    width,
    height,
    viewBox: [x0, y0, width, height].join(" "),
  });
  const marker = element("marker", {
    id: "tip",
    markerWidth: 7,
    markerHeight: 7,
    refX: 6,
    refY: 3,
    orient: "auto",
  });
  marker.append(element("path", { d: "M0 0 L6 3 L0 6 Z", fill: "#708399" }));
  const defs = element("defs", {});
  defs.append(marker);
  root.append(
    defs,
    element("rect", { x: x0, y: y0, width, height, fill: "#f6f8fb" }),
  );
  for (const edge of model.edges) {
    const a = pos.get(edge.fromNodeId),
      b = pos.get(edge.toNodeId);
    if (!a || !b) continue;
    const mid = (a.x + b.x + 208) / 2;
    root.append(
      element("path", {
        d: `M ${a.x + 208} ${a.y + 16} C ${mid} ${a.y + 16}, ${mid} ${b.y + 16}, ${b.x - 2} ${b.y + 16}`,
        fill: "none",
        stroke: "#708399",
        "stroke-width": 1.4,
        "marker-end": "url(#tip)",
      }),
    );
  }
  for (const node of model.nodes) {
    const point = pos.get(node.id)!;
    const colors = nodeColorway(node, state.mode);
    const group = element("g", {
      transform: `translate(${point.x},${point.y})`,
    });
    group.append(element("title", {}, node.label));
    group.append(
      element("rect", {
        rx: 3,
        width: 208,
        height: 32,
        fill: state.colors[node.id] ?? colors.background,
        stroke: state.selected.includes(node.id) ? "#df771a" : colors.border,
        "stroke-width": state.selected.includes(node.id) ? 2 : 1,
      }),
    );
    group.append(
      element(
        "text",
        {
          x: 104,
          y: 20,
          "text-anchor": "middle",
          "font-size": 11,
          "font-family": "monospace",
          fill: state.colors[node.id] ? "#182026" : colors.text,
        },
        node.label.length > 28 ? node.label.slice(0, 27) + "…" : node.label,
      ),
    );
    root.append(group);
  }
  const url = URL.createObjectURL(
    new Blob([new XMLSerializer().serializeToString(root)], {
      type: "image/svg+xml;charset=utf-8",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "data-lineage.svg";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
