import {
  MarkerType,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  getViewportForBounds,
  useNodesInitialized,
  SelectionMode,
  useNodesState,
  useReactFlow,
  type Edge,
  type NodeMouseHandler,
} from "@xyflow/react";
import { Crosshair, Maximize, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";

import "@xyflow/react/dist/style.css";

import { Button } from "@/components/ui/button";
import type { LineageFlowNode } from "@/features/lineage/LineageDatasetNode";
import { LineageDatasetNode } from "@/features/lineage/LineageDatasetNode";

import {
  EDGE_GRAY,
  EDGE_ORANGE,
  buildLegendItems,
  nodeGroup,
  nodeColorway,
} from "@/features/lineage/lineage-model";

import { layoutPositions, neighbors, type Direction } from "./graph-tools";
import type { GraphView } from "./graph-session";

const NODE_TYPES = { lineage: LineageDatasetNode };

interface LineageCanvasProps {
  view: GraphView;
  onSelectNodes: (ids: string[]) => void;
  onSelectRun: (id: string | null) => void;
}

function useFlowElements(view: GraphView) {
  const { visible, model, state, highlighted } = view;
  const actions = useRef(view);
  useLayoutEffect(() => {
    actions.current = view;
  }, [view]);
  return useMemo(() => {
    const positions = layoutPositions(visible, state);
    const downstream = new Set(
      neighbors(visible, state.selected, "downstream", Infinity),
    );
    const selected = new Set(state.selected);
    const keys = new Set(state.ids);
    const highlights = new Set(highlighted);
    const synced = new Set<string>();
    const extra = {
      upstream: new Map<string, Set<string>>(),
      downstream: new Map<string, Set<string>>(),
    };
    function count(id: string, target: string, side: Direction) {
      if (!keys.has(id) || keys.has(target)) return;
      const index = extra[side];
      if (!index.has(id)) index.set(id, new Set());
      index.get(id)!.add(target);
    }
    for (const edge of model.edges) {
      if (edge.relation === "sync") synced.add(edge.toNodeId);
      count(edge.fromNodeId, edge.toNodeId, "downstream");
      count(edge.toNodeId, edge.fromNodeId, "upstream");
    }
    const flowNodes: LineageFlowNode[] = visible.nodes.map((node) => {
      const isDimmed = highlights.size > 0 && !highlights.has(node.id);
      const color = state.colors[node.id];
      return {
        id: node.id,
        type: "lineage",
        ariaLabel: node.label,
        position: positions.get(node.id)!,
        selected: selected.has(node.id),
        style: { opacity: isDimmed ? 0.28 : 1 },
        data: {
          model: node,
          colorway: color
            ? { background: color, text: "#19232c", border: "#44576a80" }
            : nodeColorway(node, state.mode),
          isImpactHighlighted: highlights.size
            ? highlights.has(node.id)
            : downstream.has(node.id),
          hasSyncBadge: synced.has(node.id),
          upstream: extra.upstream.get(node.id)?.size ?? 0,
          downstream: extra.downstream.get(node.id)?.size ?? 0,
          expand: (side) => actions.current.expand(node.id, side),
        },
      };
    });
    const flowEdges: Edge[] = visible.edges.map((edge) => {
      const active =
        (selected.has(edge.fromNodeId) || downstream.has(edge.fromNodeId)) &&
        (selected.has(edge.toNodeId) || downstream.has(edge.toNodeId));
      const color = active ? EDGE_ORANGE : EDGE_GRAY;
      const stale =
        edge.fromVersionId &&
        model.nodesById.get(edge.fromNodeId)?.latestVersion?.id !==
          edge.fromVersionId;
      return {
        id: edge.id,
        source: edge.fromNodeId,
        target: edge.toNodeId,
        interactionWidth: 18,
        style: {
          stroke: color,
          strokeWidth: active ? 2 : 1.4,
          strokeDasharray: stale ? "5 3" : undefined,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color,
          width: 14,
          height: 14,
        },
        data: { createdByRunId: edge.createdByRunId },
      };
    });
    return { flowNodes, flowEdges };
  }, [visible, model, state, highlighted]);
}

function useFitting(view: GraphView) {
  const frame = useRef<HTMLDivElement>(null);
  const legend = useRef<HTMLDivElement>(null);
  const { getNodes, getNodesBounds, setViewport } =
    useReactFlow<LineageFlowNode>();
  const ready = useNodesInitialized();
  const keys = JSON.stringify(view.state.ids);
  const fit = (selectionOnly = false) => {
    const box = frame.current;
    const nodes = getNodes().filter((n) => !selectionOnly || n.selected);
    if (!box || !nodes.length || !box.clientWidth || !box.clientHeight) return;
    const bounds = getNodesBounds(nodes);
    const top = (legend.current?.offsetHeight ?? 0) + 18;
    const left = box.clientWidth < 420 ? 18 : 60;
    const height = box.clientHeight - top - 28;
    const viewport = getViewportForBounds(
      bounds,
      Math.max(40, box.clientWidth - left - 18),
      Math.max(height, 50),
      0.04,
      selectionOnly ? 1.4 : 1.1,
      0.13,
    );
    void setViewport(
      { ...viewport, x: viewport.x + left, y: viewport.y + top },
      { duration: selectionOnly ? 240 : 0 },
    );
  };
  const currentFit = useRef(fit);
  useLayoutEffect(() => {
    currentFit.current = fit;
  });
  useEffect(() => {
    if (!ready || !frame.current) return;
    let handle = 0;
    function update() {
      window.cancelAnimationFrame(handle);
      handle = window.requestAnimationFrame(() => currentFit.current());
    }
    update();
    const watcher = new ResizeObserver(update);
    watcher.observe(frame.current);
    if (legend.current) watcher.observe(legend.current);
    return () => {
      watcher.disconnect();
      window.cancelAnimationFrame(handle);
    };
  }, [ready, keys, view.fitKey, view.isLegendVisible]);
  return { frame, legend, fit };
}

function ZoomControls({
  fit,
  hasSelection,
}: {
  fit: (selectionOnly?: boolean) => void;
  hasSelection: boolean;
}) {
  const { zoomIn, zoomOut } = useReactFlow();
  const controls = [
    {
      label: "선택 노드로 이동",
      icon: Crosshair,
      onClick: () => fit(true),
      disabled: !hasSelection,
    },
    { label: "확대", icon: ZoomIn, onClick: () => void zoomIn() },
    { label: "축소", icon: ZoomOut, onClick: () => void zoomOut() },
    { label: "전체 보기", icon: Maximize, onClick: () => fit() },
  ];
  return (
    <div className="flex flex-col overflow-hidden rounded border bg-card shadow-sm">
      {controls.map((c) => (
        <Button
          key={c.label}
          variant="ghost"
          size="icon"
          className="size-7 rounded-none border-b last:border-b-0"
          disabled={c.disabled}
          title={c.label}
          aria-label={c.label}
          onClick={c.onClick}
        >
          <c.icon className="size-3.5" />
        </Button>
      ))}
    </div>
  );
}

function Legend({
  view,
  onSelectNodes,
}: Pick<LineageCanvasProps, "view" | "onSelectNodes">) {
  const { visible, state } = view;
  return (
    <div className="grid max-h-24 max-w-[min(420px,70vw)] grid-cols-2 gap-x-4 gap-y-0.5 overflow-y-auto rounded border bg-card/95 px-2.5 py-1.5 shadow-xs">
      {buildLegendItems(visible, state.mode).map((item) => (
        <button
          key={item.label}
          className="flex min-w-0 items-center gap-2 rounded-sm px-1 py-1 text-[11px] hover:bg-accent"
          onClick={() =>
            onSelectNodes(
              visible.nodes
                .filter((n) => nodeGroup(n, state.mode)[0] === item.label)
                .map((n) => n.id),
            )
          }
          type="button"
          title={item.label + " 선택"}
        >
          <span
            className="size-3 shrink-0 rounded-[2px] border"
            style={{
              background: item.colorway.background,
              borderColor: item.colorway.border,
            }}
          />
          <span className="truncate">
            {item.label} ({item.count})
          </span>
        </button>
      ))}
    </div>
  );
}

function LineageFlow({ view, onSelectNodes, onSelectRun }: LineageCanvasProps) {
  const { flowNodes, flowEdges } = useFlowElements(view);
  const [nodes, setNodes, onNodesChange] = useNodesState(flowNodes);
  const { frame, legend, fit } = useFitting(view);
  const { getNodes } = useReactFlow<LineageFlowNode>();
  useLayoutEffect(() => setNodes(flowNodes), [flowNodes, setNodes]);
  const onClick: NodeMouseHandler<LineageFlowNode> = (e, node) => {
    const { selected } = view.state;
    if (e.ctrlKey || e.metaKey || e.shiftKey)
      onSelectNodes(
        selected.includes(node.id)
          ? selected.filter((id) => id !== node.id)
          : [...selected, node.id],
      );
    else onSelectNodes([node.id]);
  };
  const move = (arr: LineageFlowNode[]) =>
    view.move(Object.fromEntries(arr.map((n) => [n.id, n.position])));
  const finishMarquee = () =>
    window.requestAnimationFrame(() =>
      onSelectNodes(
        getNodes()
          .filter((n) => n.selected)
          .map((n) => n.id),
      ),
    );
  const count = view.state.selected.length;
  return (
    <div
      ref={frame}
      className="relative size-full bg-[#eaf0f4]"
      data-testid="lineage-graph"
    >
      <ReactFlow
        nodes={nodes}
        edges={flowEdges}
        nodeTypes={NODE_TYPES}
        onNodesChange={onNodesChange}
        onNodeClick={onClick}
        onNodeDragStop={(_, node, arr) => move(arr.length ? arr : [node])}
        onSelectionDragStop={(_, arr) => move(arr)}
        onEdgeClick={(_, edge) => {
          const run = edge.data?.createdByRunId;
          if (typeof run === "string") onSelectRun(run);
        }}
        onPaneClick={() => onSelectNodes([])}
        onSelectionEnd={finishMarquee}
        selectionOnDrag={view.gesture === "select"}
        panOnDrag={view.gesture === "pan" ? true : [1, 2]}
        selectionMode={SelectionMode.Partial}
        selectionKeyCode="Shift"
        multiSelectionKeyCode={["Meta", "Control"]}
        minZoom={0.04}
        maxZoom={2.4}
        deleteKeyCode={null}
        nodesConnectable={false}
        edgesReconnectable={false}
      >
        <Panel position="bottom-left">
          <ZoomControls fit={fit} hasSelection={!!count} />
        </Panel>
        {view.isLegendVisible && view.visible.nodes.length > 0 ? (
          <Panel position="top-right">
            <div ref={legend}>
              <Legend view={view} onSelectNodes={onSelectNodes} />
            </div>
          </Panel>
        ) : null}
        {count > 0 ? (
          <Panel position="bottom-right">
            <span className="rounded-sm bg-white/90 px-2 py-1 text-[11px] font-semibold text-amber-800">
              {count}개 노드 선택됨
            </span>
          </Panel>
        ) : null}
      </ReactFlow>
      {!nodes.length ? (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="pointer-events-auto space-y-3 text-center text-xs text-muted-foreground">
            <p>표시할 노드를 선택하세요.</p>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                view.add(view.model.nodes.slice(0, 60).map((n) => n.id))
              }
            >
              처음 {Math.min(view.model.nodes.length, 60)}개 노드 보기
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
export function LineageCanvas(props: LineageCanvasProps) {
  return (
    <ReactFlowProvider>
      <LineageFlow {...props} />
    </ReactFlowProvider>
  );
}
