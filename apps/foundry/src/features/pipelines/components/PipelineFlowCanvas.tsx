import type { PipelineNodeType } from "@foundry-lite/sdk";
import {
  Panel,
  ReactFlow,
  SelectionMode,
  useNodesInitialized,
  useReactFlow,
  useStore,
  type Connection,
  type EdgeChange,
  type NodeChange,
  type ReactFlowInstance,
} from "@xyflow/react";
import { Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";

import type {
  NodePosition,
  PipelineCanvasNode,
  PipelineCanvasGraph,
  PipelineConnection,
  PipelineValidationIssue,
  PositionsByNodeId,
} from "../pipeline-model";
import type { StepRequest } from "../connected-step";
import { asText, nodeDataOf, outputArtifactKind } from "../pipeline-model";
import {
  InsertTransformEdge,
  type PipelineFlowEdge,
} from "./InsertTransformEdge";
import { PipelineNodeCard, type PipelineFlowNode } from "./PipelineNodeCard";

import "@xyflow/react/dist/style.css";

/** Keep the canvas center and zoom stable as the dock or inspector changes the visible area. */
function PreserveCanvasCenter() {
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  const { getViewport, setViewport } = useReactFlow();
  const previous = useRef<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    if (!width || !height) return;
    const before = previous.current;
    previous.current = { width, height };
    if (!before || (width === before.width && height === before.height)) return;
    const { x, y, zoom } = getViewport();
    void setViewport({
      x: x + (width - before.width) / 2,
      y: y + (height - before.height) / 2,
      zoom,
    });
  }, [width, height, getViewport, setViewport]);
  return null;
}

function FrameNewSteps({ count }: { count: number }) {
  const previous = useRef(count);
  const initialized = useNodesInitialized();
  const { fitView } = useReactFlow();
  useEffect(() => {
    if (!initialized && count) return;
    if (count > previous.current) void fitView({ padding: 0.18, maxZoom: 1 });
    previous.current = count;
  }, [count, initialized, fitView]);
  return null;
}

const NODE_TYPES = { pipelineNode: PipelineNodeCard };
const EDGE_TYPES = { insertEdge: InsertTransformEdge };

export type CanvasInteractionMode = "pan" | "select";

/** 출력 목록 등 외부에서 특정 노드로 뷰포트를 이동시키는 신호 (seq로 재발동). */
export type CanvasFocusSignal = { nodeId: string; seq: number };

interface PipelineFlowCanvasProps {
  onChooseStep: (request: StepRequest) => void;
  graph: PipelineCanvasGraph;
  positions: PositionsByNodeId;
  selectedNodeIds: readonly string[];
  interactionMode: CanvasInteractionMode;
  nodeIssues: Record<string, PipelineValidationIssue[]>;
  focusSignal: CanvasFocusSignal | null;
  onChangeSelection: (nodeIds: readonly string[]) => void;
  onMoveNode: (nodeId: string, position: NodePosition) => void;
  onConnectNodes: (connection: PipelineConnection) => void;
  onDeleteNodes: (nodeIds: readonly string[]) => void;
  onDeleteEdges: (edgeIds: readonly string[]) => void;
  onInsertTransform: (edgeId: string, type: PipelineNodeType) => void;
}

/** 민무늬 #EEF1F4 캔버스 위 @xyflow 그래프. 노드/엣지는 워크벤치 doc에서 파생되는 controlled 구성. */
export function PipelineFlowCanvas({
  onChooseStep,
  graph,
  positions,
  selectedNodeIds,
  interactionMode,
  nodeIssues,
  focusSignal,
  onChangeSelection,
  onMoveNode,
  onConnectNodes,
  onDeleteNodes,
  onDeleteEdges,
  onInsertTransform,
}: PipelineFlowCanvasProps) {
  const instanceRef = useRef<ReactFlowInstance<
    PipelineFlowNode,
    PipelineFlowEdge
  > | null>(null);

  const selectedIdSet = useMemo(
    () => new Set(selectedNodeIds),
    [selectedNodeIds],
  );

  const nodes = useMemo<PipelineFlowNode[]>(
    () =>
      graph.nodes.map((node) => ({
        id: node.id,
        type: "pipelineNode" as const,
        position: positions[node.id] ?? { x: 60, y: 60 },
        selected: selectedIdSet.has(node.id),
        data: { node, errorCount: nodeIssues[node.id]?.length ?? 0, chooseStep: onChooseStep },
      })),
    [graph.nodes, positions, selectedIdSet, nodeIssues, onChooseStep],
  );

  const edges = useMemo<PipelineFlowEdge[]>(() => {
    const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
    return graph.edges.map((edge) => ({
      id: edge.id ?? `${edge.source}->${edge.target}`,
      source: edge.source,
      target: edge.target,
      sourceHandle: edge.sourceHandle ?? undefined,
      targetHandle: edge.targetHandle ?? undefined,
      type: "insertEdge" as const,
      data: {
        onInsertTransform,
        passport: edgePassport(
          nodeById.get(edge.source),
          edge.sourceHandle,
          edge.targetHandle,
        ),
      },
    }));
  }, [graph.edges, graph.nodes, onInsertTransform]);

  useEffect(() => {
    if (!focusSignal) return;
    void instanceRef.current?.fitView({
      nodes: [{ id: focusSignal.nodeId }],
      duration: 300,
      maxZoom: 1.1,
      padding: 0.4,
    });
  }, [focusSignal]);

  const handleNodesChange = useCallback(
    (changes: NodeChange<PipelineFlowNode>[]) => {
      const removedIds: string[] = [];
      let nextSelection: Set<string> | null = null;
      for (const change of changes) {
        if (change.type === "position" && change.position) {
          onMoveNode(change.id, change.position);
        } else if (change.type === "select") {
          nextSelection ??= new Set(selectedIdSet);
          if (change.selected) nextSelection.add(change.id);
          else nextSelection.delete(change.id);
        } else if (change.type === "remove") {
          removedIds.push(change.id);
        }
      }
      if (nextSelection) onChangeSelection([...nextSelection]);
      if (removedIds.length > 0) onDeleteNodes(removedIds);
    },
    [onMoveNode, onChangeSelection, onDeleteNodes, selectedIdSet],
  );

  const handleEdgesChange = useCallback(
    (changes: EdgeChange<PipelineFlowEdge>[]) => {
      const removedIds = changes
        .filter((change) => change.type === "remove")
        .map((change) => change.id);
      if (removedIds.length > 0) onDeleteEdges(removedIds);
    },
    [onDeleteEdges],
  );

  const handleConnect = useCallback(
    (connection: Connection) => {
      if (connection.source && connection.target) {
        onConnectNodes({
          source: connection.source,
          target: connection.target,
          sourceHandle: connection.sourceHandle,
          targetHandle: connection.targetHandle,
        });
      }
    },
    [onConnectNodes],
  );

  const isSelectMode = interactionMode === "select";

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={NODE_TYPES}
      edgeTypes={EDGE_TYPES}
      onInit={(instance) => {
        instanceRef.current = instance;
      }}
      onNodesChange={handleNodesChange}
      onEdgesChange={handleEdgesChange}
      onConnect={handleConnect}
      // Open the inspector on click. Reflow during pointerdown can move the
      // card before pointerup and cause the pane to receive the release.
      selectNodesOnDrag={false}
      onPaneClick={() => onChangeSelection([])}
      fitView
      fitViewOptions={{ padding: 0.25, maxZoom: 1 }}
      deleteKeyCode={["Backspace", "Delete"]}
      className="!bg-[#EEF1F4]"
      minZoom={0.3}
      maxZoom={1.75}
      panOnDrag={isSelectMode ? [1, 2] : true}
      selectionOnDrag={isSelectMode}
      selectionMode={SelectionMode.Partial}
      proOptions={{ hideAttribution: true }}
    >
      <PreserveCanvasCenter />
      <FrameNewSteps count={nodes.length} />
      {/* 공식 캔버스 우하단 돋보기 줌 컨트롤 */}
      <Panel position="bottom-right" className="!m-2">
        <div className="flex flex-col overflow-hidden rounded-[2px] border border-[#AEB6C1] bg-white shadow-sm">
          <button
            type="button"
            aria-label="그래프 확대"
            title="확대"
            className="flex size-7 items-center justify-center hover:bg-muted"
            onClick={() => void instanceRef.current?.zoomIn({ duration: 150 })}
          >
            <ZoomIn className="size-4 text-[#5F6B7C]" />
          </button>
          <button
            type="button"
            aria-label="그래프 축소"
            title="축소"
            className="flex size-7 items-center justify-center border-t border-[#C5CBD3] hover:bg-muted"
            onClick={() => void instanceRef.current?.zoomOut({ duration: 150 })}
          >
            <ZoomOut className="size-4 text-[#5F6B7C]" />
          </button>
          <button
            type="button"
            aria-label="그래프를 화면에 맞추기"
            title="화면에 맞추기"
            className="flex size-7 items-center justify-center border-t border-[#C5CBD3] hover:bg-muted"
            onClick={() =>
              void instanceRef.current?.fitView({
                padding: 0.25,
                maxZoom: 1,
                duration: 150,
              })
            }
          >
            <Maximize2 className="size-4 text-[#5F6B7C]" />
          </button>
        </div>
      </Panel>
    </ReactFlow>
  );
}

function edgePassport(
  source: PipelineCanvasNode | undefined,
  sourcePortId: string | null | undefined,
  targetPortId: string | null | undefined,
) {
  const resolvedSourcePort = sourcePortId ?? "output";
  const config = source ? nodeDataOf(source) : {};
  return {
    artifactKind:
      (source && outputArtifactKind(source, resolvedSourcePort)) ??
      "unknown_artifact",
    sourcePortId: resolvedSourcePort,
    targetPortId: targetPortId ?? "input",
    producerPin: source
      ? `${source.descriptorId}@${source.specVersion}`
      : "unknown@0",
    securityClassification:
      asText(config.dataClassification) ??
      asText(config.classification) ??
      "inherited",
  };
}
