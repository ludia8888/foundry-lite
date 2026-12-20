import type {
  DatasetLineageGraph,
  LineageDataset as Dataset,
  LineageVersion as DatasetVersion,
  RuntimeRow,
} from "@foundry-lite/sdk";
import type { FoundryLiteOperationsRunRow } from "@foundry-lite/sdk/react";

import { runTypeFromRunId } from "@/lib/operations-links";

/** 리니지 그래프 노드 종류 (이미지 근거: dataset / data-source / object-type 노드). */
export type LineageNodeKind = "dataset" | "data_source" | "object_type";

export type LineageBuildStatus = "success" | "failed" | "running" | "unknown";

export type LineageResourceKind =
  "source_sync" | "transform_output" | "data_source" | "object_type";

export type LineageColorMode =
  "resource" | "build" | "stale" | "transaction" | "branch" | "size";

export interface LineageGraphNode {
  id: string;
  kind: LineageNodeKind;
  label: string;
  detail: string | null;
  datasetRef: string | null;
  namespace: string | null;
  name: string | null;
  datasetId: string | null;
  latestVersion: DatasetVersion | null;
  versionIds: readonly string[];
  columns: readonly string[];
  ownerTeam: string | null;
  transactionType: string | null;
  isStale: boolean;
  buildStatus: LineageBuildStatus;
  resourceKind: LineageResourceKind;
}

export interface LineageGraphEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  relation: string;
  createdByRunId: string | null;
  fromVersionId: string | null;
  toVersionId: string | null;
}

export interface LineageGraphModel {
  nodes: LineageGraphNode[];
  edges: LineageGraphEdge[];
  nodesById: ReadonlyMap<string, LineageGraphNode>;
}

export type LineageGraphSource = DatasetLineageGraph;

export interface NodeColorway {
  background: string;
  border: string;
  text: string;
}

/** Accessible foreground and background pairs for the lineage legend. */
export const NODE_COLORWAYS = {
  syncGreen: { background: "#47A64B", border: "#3C8A3F", text: "#FFFFFF" },
  transformTan: { background: "#F2B071", border: "#DB9757", text: "#4A2E12" },
  uploadedBlue: { background: "#8AB9E8", border: "#5E97CF", text: "#173F66" },

  staleTan: { background: "#DDBB9A", border: "#C9A275", text: "#423223" },

  upToDateBlue: { background: "#9FBAEA", border: "#7E9FDB", text: "#123866" },
  failedRed: { background: "#DB3737", border: "#B22D2D", text: "#FFFFFF" },
  runningBlue: { background: "#2D72D2", border: "#215DB0", text: "#FFFFFF" },

  neutralGray: { background: "#F5F8FA", border: "#C5CBD3", text: "#6B7580" },
  sourceSlate: { background: "#5F6B7C", border: "#47525F", text: "#FFFFFF" },
  objectTeal: { background: "#7ED6CE", border: "#4FB5AB", text: "#0F4B45" },
} as const satisfies Record<string, NodeColorway>;

export const SELECTION_ORANGE = "#E8853D";

export const EDGE_ORANGE = "#DB934C";

export const EDGE_GRAY = "#8D9BA7";

export const SELECTED_TEXT_ORANGE = "#935610";

function readString(row: RuntimeRow, key: string): string | null {
  const value = row[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

function readRecord(
  row: RuntimeRow,
  key: string,
): Record<string, unknown> | null {
  const value = row[key];
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

export function datasetRefOf(dataset: Dataset): string {
  return `${dataset.namespace}.${dataset.name}`;
}

export function datasetNodeId(ref: string): string {
  return `dataset:${ref}`;
}

export { runTypeFromRunId };

interface DatasetIndexes {
  datasetById: Map<string, Dataset>;
  datasetByVersionId: Map<string, Dataset>;
}
function createDatasetNode(dataset: Dataset): LineageGraphNode {
  const ref = datasetRefOf(dataset);
  return {
    id: datasetNodeId(ref),
    kind: "dataset",
    label: ref,
    detail: dataset.storage_kind,
    datasetRef: ref,
    namespace: dataset.namespace,
    name: dataset.name,
    datasetId: dataset.id,
    latestVersion: dataset.version,
    versionIds: dataset.version ? [dataset.version.id] : [],
    columns: dataset.columns,
    ownerTeam: dataset.owner_team,
    transactionType: dataset.transactionType,
    isStale: false,
    buildStatus: "unknown",
    resourceKind: "source_sync",
  };
}
function applyLineageEdges(
  source: LineageGraphSource,
  indexes: DatasetIndexes,
  nodes: Map<string, LineageGraphNode>,
) {
  const edges: LineageGraphEdge[] = [];
  for (const edge of source.links) {
    const upstream = indexes.datasetById.get(edge.sourceDatasetId);
    const target = indexes.datasetByVersionId.get(edge.targetVersionId);
    if (!upstream || !target) continue;
    const fromNodeId = datasetNodeId(datasetRefOf(upstream));
    const toNodeId = datasetNodeId(datasetRefOf(target));
    if (fromNodeId === toNodeId) continue;
    edges.push({
      id: edge.id,
      fromNodeId,
      toNodeId,
      relation: edge.relation,
      createdByRunId: edge.runId,
      fromVersionId: edge.sourceVersionId,
      toVersionId: edge.targetVersionId,
    });
    const node = nodes.get(toNodeId);
    if (node)
      nodes.set(toNodeId, {
        ...node,
        resourceKind: "transform_output",
        isStale: node.isStale || upstream.version?.id !== edge.sourceVersionId,
      });
  }
  return edges;
}
function runBuildStatus(run: FoundryLiteOperationsRunRow): LineageBuildStatus {
  if (run.isFailure) return "failed";
  if (run.isRunning || run.isPending) return "running";
  if (run.isSucceeded) return "success";
  return "unknown";
}

function applySyncRun(
  run: FoundryLiteOperationsRunRow,
  indexes: DatasetIndexes,
  nodes: Map<string, LineageGraphNode>,
  edges: LineageGraphEdge[],
): void {
  const outputDatasetId = readString(run.row, "output_dataset_id");
  const syncName = readString(run.row, "sync_name") ?? run.runId ?? "sync";
  const dataset = outputDatasetId
    ? indexes.datasetById.get(outputDatasetId)
    : undefined;
  if (
    !dataset ||
    !dataset.version ||
    readString(run.row, "committed_version_id") !== dataset.version.id
  )
    return;

  const sourceNodeId = `source:${syncName}`;
  if (!nodes.has(sourceNodeId)) {
    nodes.set(sourceNodeId, {
      id: sourceNodeId,
      kind: "data_source",
      label: syncName,
      detail: readString(run.row, "source_type"),
      datasetRef: null,
      namespace: null,
      name: syncName,
      datasetId: null,
      latestVersion: null,
      versionIds: [],
      columns: [],
      ownerTeam: null,
      transactionType: null,
      isStale: false,
      buildStatus: runBuildStatus(run),
      resourceKind: "data_source",
    });
  }
  const targetNodeId = datasetNodeId(datasetRefOf(dataset));
  edges.push({
    id: `sync-${run.runId ?? syncName}`,
    fromNodeId: sourceNodeId,
    toNodeId: targetNodeId,
    relation: "sync",
    createdByRunId: run.runId,
    fromVersionId: null,
    toVersionId: readString(run.row, "committed_version_id"),
  });
  const targetNode = nodes.get(targetNodeId);
  if (targetNode && targetNode.buildStatus === "unknown") {
    nodes.set(targetNodeId, {
      ...targetNode,
      buildStatus: runBuildStatus(run),
    });
  }
}

function applyIndexRun(
  run: FoundryLiteOperationsRunRow,
  indexes: DatasetIndexes,
  nodes: Map<string, LineageGraphNode>,
  edges: LineageGraphEdge[],
): void {
  const apiName = readString(run.row, "object_type_api_name");
  const sourceRef = readRecord(run.row, "source_ref");
  const sourceVersionId =
    sourceRef && typeof sourceRef["dataset_version_id"] === "string"
      ? (sourceRef["dataset_version_id"] as string)
      : null;
  const dataset = sourceVersionId
    ? indexes.datasetByVersionId.get(sourceVersionId)
    : undefined;
  if (!apiName || !dataset) return;

  const objectNodeId = `objectType:${apiName}`;
  if (!nodes.has(objectNodeId)) {
    nodes.set(objectNodeId, {
      id: objectNodeId,
      kind: "object_type",
      label: apiName,
      detail: readString(run.row, "trigger_type"),
      datasetRef: null,
      namespace: null,
      name: apiName,
      datasetId: null,
      latestVersion: null,
      versionIds: [],
      columns: [],
      ownerTeam: null,
      transactionType: null,
      isStale: false,
      buildStatus: runBuildStatus(run),
      resourceKind: "object_type",
    });
  }
  edges.push({
    id: `index-${run.runId ?? apiName}`,
    fromNodeId: datasetNodeId(datasetRefOf(dataset)),
    toNodeId: objectNodeId,
    relation: "index",
    createdByRunId: run.runId,
    fromVersionId: sourceVersionId,
    toVersionId: null,
  });
}

function applyTransformRun(
  run: FoundryLiteOperationsRunRow,
  indexes: DatasetIndexes,
  nodes: Map<string, LineageGraphNode>,
): void {
  const outputVersionId = readString(run.row, "output_version_id");
  const dataset = outputVersionId
    ? indexes.datasetByVersionId.get(outputVersionId)
    : undefined;
  if (!dataset) return;
  const nodeId = datasetNodeId(datasetRefOf(dataset));
  const node = nodes.get(nodeId);
  if (node) {
    nodes.set(nodeId, { ...node, buildStatus: runBuildStatus(run) });
  }
}

/**
 * datasets + versions + lineage edges + run rows를 화면 그래프 모델로 합성한다.
 * 순수 함수 — 네트워크 호출 없음.
 */
export function buildLineageGraphModel(
  source: LineageGraphSource,
  runRows: readonly FoundryLiteOperationsRunRow[],
): LineageGraphModel {
  const indexes: DatasetIndexes = {
    datasetById: new Map(),
    datasetByVersionId: new Map(),
  };
  const nodes = new Map<string, LineageGraphNode>();
  for (const dataset of source.datasets) {
    indexes.datasetById.set(dataset.id, dataset);
    if (dataset.version)
      indexes.datasetByVersionId.set(dataset.version.id, dataset);
    nodes.set(datasetNodeId(datasetRefOf(dataset)), createDatasetNode(dataset));
  }

  const edges = applyLineageEdges(source, indexes, nodes);
  for (const run of runRows) {
    if (run.runType === "sync") applySyncRun(run, indexes, nodes, edges);
    if (run.runType === "index") applyIndexRun(run, indexes, nodes, edges);
    if (run.runType === "transform") applyTransformRun(run, indexes, nodes);
  }

  return {
    nodes: [...nodes.values()],
    edges,
    nodesById: nodes,
  };
}
export interface ImpactEntry {
  node: LineageGraphNode;
  depth: number;
}

/** 선택 노드 기준 downstream/upstream BFS (acceptance: 최소 1단계 impact). */
export function getImpactEntries(
  model: LineageGraphModel,
  startNodeId: string,
  direction: "downstream" | "upstream",
): ImpactEntry[] {
  const entries: ImpactEntry[] = [];
  const visited = new Set<string>([startNodeId]);
  let frontier = [startNodeId];
  let depth = 0;

  while (frontier.length > 0) {
    depth += 1;
    const nextFrontier: string[] = [];
    for (const edge of model.edges) {
      const [fromKey, toKey] =
        direction === "downstream"
          ? [edge.fromNodeId, edge.toNodeId]
          : [edge.toNodeId, edge.fromNodeId];
      if (!frontier.includes(fromKey) || visited.has(toKey)) continue;
      visited.add(toKey);
      const node = model.nodesById.get(toKey);
      if (node) {
        entries.push({ node, depth });
        nextFrontier.push(toKey);
      }
    }
    frontier = nextFrontier;
  }
  return entries;
}

/** run row가 노드와 관련 있는지 판정 (노드 선택 → run evidence 연결). */
export function isRunRelatedToNode(
  run: FoundryLiteOperationsRunRow,
  node: LineageGraphNode,
): boolean {
  if (node.kind === "object_type") {
    return (
      run.runType === "index" &&
      readString(run.row, "object_type_api_name") === node.name
    );
  }
  if (node.kind === "data_source") {
    return (
      run.runType === "sync" && readString(run.row, "sync_name") === node.name
    );
  }
  const versionIds = new Set(node.versionIds);
  if (run.runType === "transform") {
    const outputVersionId = readString(run.row, "output_version_id");
    if (outputVersionId && versionIds.has(outputVersionId)) return true;
    const inputVersions = readRecord(run.row, "input_versions");
    if (inputVersions && node.datasetRef && node.datasetRef in inputVersions)
      return true;
    const snapshot = readRecord(run.row, "definition_snapshot");
    return Boolean(
      snapshot && snapshot["output_dataset_ref"] === node.datasetRef,
    );
  }
  if (run.runType === "sync") {
    return readString(run.row, "output_dataset_id") === node.datasetId;
  }
  if (run.runType === "index") {
    const sourceRef = readRecord(run.row, "source_ref");
    const versionId =
      sourceRef && typeof sourceRef["dataset_version_id"] === "string"
        ? (sourceRef["dataset_version_id"] as string)
        : null;
    return Boolean(versionId && versionIds.has(versionId));
  }
  return false;
}

/** run history 테이블의 대상 리소스 라벨. */
export function readRunTargetLabel(
  run: FoundryLiteOperationsRunRow,
  datasetById: ReadonlyMap<string, Dataset>,
): string {
  if (run.runType === "transform") {
    const snapshot = readRecord(run.row, "definition_snapshot");
    const outputRef = snapshot?.["output_dataset_ref"];
    if (typeof outputRef === "string") return outputRef;
  }
  if (run.runType === "sync") {
    const datasetId = readString(run.row, "output_dataset_id");
    const dataset = datasetId ? datasetById.get(datasetId) : undefined;
    if (dataset) return datasetRefOf(dataset);
    return readString(run.row, "sync_name") ?? "—";
  }
  if (run.runType === "index") {
    return readString(run.row, "object_type_api_name") ?? "—";
  }
  return (
    readString(run.row, "event_type") ?? readString(run.row, "action") ?? "—"
  );
}

export function readRunTimestamp(
  run: FoundryLiteOperationsRunRow,
  key: string,
): string | null {
  return readString(run.row, key);
}

export function nodeGroup(
  node: LineageGraphNode,
  mode: LineageColorMode,
): [string, NodeColorway] {
  const c = NODE_COLORWAYS;
  if (node.kind === "data_source") return ["데이터 소스", c.sourceSlate];
  if (node.kind === "object_type") return ["객체 유형", c.objectTeal];
  const version = node.latestVersion;
  if (mode === "build") {
    if (node.buildStatus === "failed") return ["빌드 실패", c.failedRed];
    if (node.buildStatus === "running") return ["빌드 진행 중", c.runningBlue];
    if (node.buildStatus === "success") return ["빌드 성공", c.syncGreen];
    return ["빌드 이력 없음", c.neutralGray];
  }
  if (!version) return ["버전 없음", c.neutralGray];
  if (mode === "stale")
    return node.isStale
      ? ["입력 버전 불일치", c.staleTan]
      : ["일치", c.upToDateBlue];
  if (mode === "branch")
    return [
      version.branch,
      version.branch === "main" ? c.uploadedBlue : c.objectTeal,
    ];
  if (mode === "transaction")
    return [
      node.transactionType ?? "기록 없음",
      node.transactionType === "SNAPSHOT"
        ? c.uploadedBlue
        : node.transactionType === "APPEND"
          ? c.transformTan
          : c.staleTan,
    ];
  if (mode === "size") {
    if (version.row_count < 1000) return ["1천 행 미만", c.objectTeal];
    if (version.row_count < 100000) return ["10만 행 미만", c.upToDateBlue];
    return ["10만 행 이상", c.transformTan];
  }
  return node.resourceKind === "transform_output"
    ? ["변환 결과", c.transformTan]
    : ["입력 데이터", c.syncGreen];
}
export function nodeColorway(node: LineageGraphNode, mode: LineageColorMode) {
  return nodeGroup(node, mode)[1];
}
export const COLOR_MODE_LABELS: Record<LineageColorMode, string> = {
  resource: "리소스 유형",
  build: "빌드 상태",
  stale: "입력 최신 여부",
  transaction: "트랜잭션 유형",
  branch: "브랜치",
  size: "행 수",
};
export interface LegendItem {
  label: string;
  colorway: NodeColorway;
  count: number;
}
export function buildLegendItems(
  model: LineageGraphModel,
  mode: LineageColorMode,
): LegendItem[] {
  const groups = new Map<string, LegendItem>();
  for (const node of model.nodes) {
    const [label, colorway] = nodeGroup(node, mode);
    groups.set(label, {
      label,
      colorway,
      count: 1 + (groups.get(label)?.count ?? 0),
    });
  }
  return [...groups.values()];
}
