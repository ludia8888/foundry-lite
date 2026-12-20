import type {
  OntologyCatalogObject,
  OntologyCatalogLink,
} from "@foundry-lite/sdk";
import {
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  MarkerType,
  Position,
  ReactFlow,
  getBezierPath,
  useNodesState,
  type Edge,
  type EdgeProps,
  type Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  ArrowLeftRight,
  ArrowUpRight,
  Box,
  Grid2X2,
  LayoutGrid,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import {
  explorerPositions,
  explorerTopology,
  type ExplorerConnection,
  type ExplorerVertex,
  type ExplorerTopology,
  type TypeGroup,
} from "../lib/explorer-home";

type GraphProps = {
  group: TypeGroup;
  groups: TypeGroup[];
  objects: OntologyCatalogObject[];
  links: OntologyCatalogLink[];
  onPreview: (key: string) => void;
  onOpen: (key: string) => void;
  onGroup: (id: string) => void;
};
type Relation = Edge<
  { relation: ExplorerConnection; select: () => void },
  "relation"
>;

function RelationEdge(props: EdgeProps<Relation>) {
  const [curve, x, y] = getBezierPath(props);
  const loop = props.source === props.target;
  const { sourceX: sx, sourceY: sy, targetX: tx, targetY: ty } = props;
  const vertical = props.sourcePosition === Position.Bottom;
  const path = loop
    ? vertical
      ? `M ${sx},${sy} C ${sx + 156},${sy + 74} ${tx + 156},${ty - 74} ${tx},${ty}`
      : `M ${sx},${sy} C ${sx + 86},${sy - 82} ${tx - 86},${ty - 82} ${tx},${ty}`
    : curve;
  const labelX = loop ? (sx + tx) / 2 + (vertical ? 117 : 0) : x;
  const labelY = loop ? (sy + ty) / 2 - (vertical ? 0 : 61.5) : y;
  const count = props.data?.relation.links.length;
  return (
    <>
      <BaseEdge
        id={props.id}
        path={path}
        markerEnd={props.markerEnd}
        markerStart={props.markerStart}
        style={props.style}
      />
      <EdgeLabelRenderer>
        <button
          type="button"
          title="관계 보기"
          aria-label={"관계 " + count + "개 보기"}
          onClick={props.data?.select}
          className="nodrag nopan absolute inline-flex items-center gap-1 rounded-full border border-slate-400 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:border-primary hover:text-primary"
          style={{
            transform:
              "translate(-50%, -50%) translate(" +
              labelX +
              "px, " +
              labelY +
              "px)",
            pointerEvents: "all",
          }}
        >
          <ArrowLeftRight size={11} />
          {count}
        </button>
      </EdgeLabelRenderer>
    </>
  );
}
const edgeTypes = { relation: RelationEdge };
function Flow({
  graph,
  vertical,
  onPreview,
  onGroup,
  onOpen,
}: { graph: ExplorerTopology; vertical: boolean } & Pick<
  GraphProps,
  "onPreview" | "onOpen" | "onGroup"
>) {
  const [selection, select] = useState<
    ExplorerConnection | ExplorerVertex | null
  >(null);
  const positions = useMemo(
    () => explorerPositions(graph, vertical),
    [graph, vertical],
  );
  const initial: Node[] = graph.vertices.map((v) => {
    const group = v.kind === "group";
    return {
      id: v.key,
      ariaLabel: v.label,
      position: positions.get(v.key) ?? { x: 0, y: 0 },
      width: 176,
      height: 36,
      sourcePosition: vertical ? Position.Bottom : Position.Right,
      targetPosition: vertical ? Position.Top : Position.Left,
      style: {
        width: 176,
        height: 36,
        padding: 0,
        background: group ? "#d8e0e8" : "#fff",
        border: "1px solid #b9cad9",
        borderRadius: 3,
      },
      data: {
        label: (
          <button
            className="flex h-[34px] w-full items-center gap-2 px-2 text-left text-xs font-medium hover:text-primary"
            aria-label={v.label + (group ? " 그룹 열기" : " 객체 메뉴")}
            onClick={() => (group ? onGroup(v.ref) : select(v))}
          >
            {group ? (
              <Grid2X2 size={15} className="shrink-0 text-slate-600" />
            ) : (
              <Box size={16} className="shrink-0 text-blue-600" />
            )}
            <span className="min-w-0 truncate">{v.label}</span>
          </button>
        ),
      },
    };
  });
  const [nodes, , changes] = useNodesState<Node>(initial);
  const marker = {
    type: MarkerType.ArrowClosed,
    color: "#6686a4",
    width: 13,
    height: 13,
  };
  const edges: Relation[] = graph.edges.map((edge, i) => {
    return {
      type: "relation",
      id: "relation-" + i,
      source: edge.source,
      target: edge.target,
      data: { relation: edge, select: () => select(edge) },
      markerEnd: marker,
      markerStart: edge.bidirectional ? marker : undefined,
      style: {
        stroke: selection?.key === edge.key ? "#2870c0" : "#839db5",
        strokeWidth: selection?.key === edge.key ? 2 : 1.3,
        strokeDasharray: edge.external ? "6 4" : undefined,
      },
    };
  });
  return (
    <>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={changes}
        edgeTypes={edgeTypes}
        onPaneClick={() => select(null)}
        nodesConnectable={false}
        edgesReconnectable={false}
        onEdgeClick={(_, edge) => select(edge.data?.relation ?? null)}
        fitView
        fitViewOptions={{ padding: 0.22, maxZoom: 1.1, minZoom: 0.15 }}
        minZoom={0.05}
        maxZoom={2}
        zoomOnScroll={false}
        preventScrolling={false}
        deleteKeyCode={null}
      >
        <Controls showInteractive={false} />
      </ReactFlow>
      {selection ? (
        <div
          role="region"
          aria-label="그래프 선택 정보"
          className="absolute right-2 bottom-3 z-10 max-h-48 w-64 max-w-[78%] overflow-auto rounded border bg-card p-2.5 text-xs shadow-md"
        >
          <button
            className="float-right rounded p-0.5 hover:bg-muted"
            onClick={() => select(null)}
            aria-label="그래프 정보 닫기"
          >
            <X size={14} />
          </button>
          {"links" in selection ? (
            <>
              <p className="mb-2 font-semibold">
                연결 관계 {selection.links.length}개
              </p>
              {selection.links.map((link) => (
                <Link
                  to={"/ontology?linkType=" + encodeURIComponent(link.apiName)}
                  key={link.apiName}
                  className="block border-t py-1.5 hover:bg-accent"
                >
                  <span className="inline-flex items-center gap-1 font-medium text-primary">
                    {link.displayName}
                    <ArrowUpRight size={11} />
                  </span>
                  <span className="mt-0.5 block break-words text-[11px] text-muted-foreground">
                    {link.fromObjectType} → {link.toObjectType} ·{" "}
                    {link.cardinality}
                  </span>
                </Link>
              ))}
            </>
          ) : (
            <>
              <p className="mb-2 truncate font-semibold">{selection.label}</p>
              <button
                className="mr-3 rounded border px-2 py-1 hover:bg-accent"
                onClick={() => onPreview(selection.ref)}
              >
                미리보기
              </button>
              <button
                className="rounded bg-primary px-2 py-1 text-primary-foreground"
                onClick={() => onOpen(selection.ref)}
              >
                탐색 시작
              </button>
            </>
          )}
        </div>
      ) : null}
    </>
  );
}

export function ExplorerGroupGraph({
  objects,
  links,
  groups,
  group,
  ...events
}: GraphProps) {
  const [vertical, orient] = useState(false);
  const [external, show] = useState(true);
  const graph = useMemo(
    () => explorerTopology(objects, links, group, groups, external),
    [objects, links, group, groups, external],
  );
  const key = JSON.stringify([
    vertical,
    group.id,
    external,
    graph.vertices.map((v) => [v.key, v.label]),
    graph.edges.map((e) => [e.key, e.links]),
  ]);
  return (
    <div
      className="relative h-[380px] min-w-0 overflow-hidden rounded-sm border bg-[#edf2f7]"
      role="region"
      aria-label={group.name + " 연결 그래프"}
    >
      <div className="absolute top-2 left-2 z-10 flex flex-wrap items-center gap-1.5 text-[11px]">
        <button
          className="flex items-center gap-1 rounded border bg-white px-2 py-1.5"
          onClick={() => orient(!vertical)}
        >
          <LayoutGrid size={13} />
          {vertical ? "가로 배치" : "세로 배치"}
        </button>
        <button
          aria-pressed={external}
          className="rounded border bg-white px-2 py-1.5"
          onClick={() => show(!external)}
        >
          {external ? "외부 그룹 숨기기" : "외부 그룹 보기"}
        </button>
      </div>
      <Flow key={key} vertical={vertical} graph={graph} {...events} />
    </div>
  );
}
