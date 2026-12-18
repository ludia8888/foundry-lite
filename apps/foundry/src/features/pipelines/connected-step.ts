import {
  predicateIssue,
  predicatePatch,
  type PredicateDraft,
} from "./row-conditions";
import { stepPosition } from "./pipeline-layout";
import { joinConfig, joinIssue, type StepLink } from "./join-columns";
import type {
  PipelineNodeDescriptorPayload,
  PipelineSchemaColumn,
} from "@foundry-lite/sdk";
import {
  createDescriptorNode,
  createGraphEdge,
  deriveNodeSchemas,
  isReadOnlyPipelineNode,
  nextNodeId,
  nodeDatasetRef,
  nodeOutputPorts,
  outputArtifactKind,
  validatePipelineConnection,
  withNodeConfigurationPatch,
  type PipelineCanvasGraph,
  type PipelineCanvasNode,
  type PositionsByNodeId,
  type SelectCastColumn,
} from "./pipeline-model";
import { safeCastTypeFor } from "./pipeline-cast-type";

export const STEP_LABELS = {
  filter: "행 필터 (Filter)",
  split: "조건으로 분기 (Split)",
  select_cast: "열 선택 및 이름 변경",
  join: "데이터 결합 (Join)",
  union: "행 합치기 (Union)",
  output_dataset: "새 출력 데이터셋",
} as const;
export type StepKind = keyof typeof STEP_LABELS;
export type StepRequest = {
  sourceId: string;
  kind: StepKind;
  editing?: boolean;
};
export type StepField = SelectCastColumn & { enabled: boolean };
export type ConnectedEdit = {
  before: PipelineCanvasGraph;
  next: PipelineCanvasGraph;
  positions: PositionsByNodeId;
  added: PipelineCanvasNode;
};
export type StepResult =
  | { edit: ConnectedEdit; error: null }
  | { edit: null; error: string };
export type StepForm = {
  label: string;
  output: string;
  columns: readonly StepField[];
  predicate: PredicateDraft;
  ports: Record<string, string>;
  link: StepLink;
};

const identifier = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
export function datasetPort(node: PipelineCanvasNode) {
  if (node.kind === "output" || isReadOnlyPipelineNode(node)) return undefined;
  return nodeOutputPorts(node).find(
    (port) => outputArtifactKind(node, port) === "dataset_version",
  );
}
export function initialFields(node: PipelineCanvasNode): StepField[] {
  return (node.schema ?? []).map(({ name, type }) => ({
    source: name,
    name,
    type: safeCastTypeFor(type),
    enabled: true,
  }));
}
export function stepTemplate(
  graph: PipelineCanvasGraph,
  descriptors: readonly PipelineNodeDescriptorPayload[],
  pipelineId: string,
  kind: StepKind,
) {
  const id = kind === "output_dataset" ? "output.dataset" : "transform." + kind;
  const descriptor = descriptors.find(
    (d) =>
      d.descriptorId === id &&
      (d.availability === "legacy_executable" ||
        d.availability === "graph_v2_executable"),
  );
  return descriptor
    ? createDescriptorNode(
        nextNodeId(
          id,
          graph.nodes.map((node) => node.id),
        ),
        descriptor,
        pipelineId,
      )
    : null;
}
function fieldError(columns: readonly SelectCastColumn[]) {
  if (!columns.length) return "출력할 열을 하나 이상 선택하세요.";
  if (
    columns.some((c) => !identifier.test(c.source) || !identifier.test(c.name))
  )
    return "열 이름에는 영문, 숫자, 밑줄을 사용하고 숫자로 시작하지 마세요.";
  if (new Set(columns.map((c) => c.name.toLowerCase())).size !== columns.length)
    return "같은 이름의 출력 열이 있습니다.";
  return null;
}
function schemaSignature(schema: readonly PipelineSchemaColumn[] = []) {
  return JSON.stringify(
    schema.map(({ name, type }) => [name, type.toLowerCase()]),
  );
}
function linkError(
  source: PipelineCanvasNode,
  second: PipelineCanvasNode | undefined,
  kind: StepKind,
  link: StepLink,
) {
  if (kind !== "join" && kind !== "union") return null;
  if (!second || source.id === second.id || !datasetPort(second))
    return "연결할 두 번째 입력을 선택하세요.";
  if (kind === "union")
    return source.schema?.length &&
      schemaSignature(source.schema) === schemaSignature(second.schema)
      ? null
      : "열의 이름, 순서와 유형이 일치해야 합니다. 열 선택 단계에서 먼저 맞춰 주세요.";
  return link.swapped
    ? joinIssue(link, second, source)
    : joinIssue(link, source, second);
}

function datasetNames(kind: string, ref: string) {
  const name = ref.trim().toLowerCase();
  return kind === "split" ? [name, name + "_true", name + "_false"] : [name];
}

export function planConnectedStep(
  graph: PipelineCanvasGraph,
  positions: PositionsByNodeId,
  source: PipelineCanvasNode,
  template: PipelineCanvasNode | null,
  kind: StepKind,
  form: StepForm,
): StepResult {
  if (!template || !datasetPort(source))
    return {
      edit: null,
      error: "이 입력에서는 해당 변환을 실행할 수 없습니다.",
    };
  if (!form.label.trim())
    return { edit: null, error: "단계 이름을 입력하세요." };
  const ref = form.output.trim();
  if (
    ref.split(".").length !== 2 ||
    !ref.split(".").every((part) => identifier.test(part))
  )
    return { edit: null, error: "출력은 namespace.name 형식으로 입력하세요." };
  if (
    graph.nodes.some(
      (node) =>
        node.id !== template.id &&
        datasetNames(node.type, nodeDatasetRef(node) ?? "").some((name) =>
          datasetNames(kind, ref).includes(name),
        ),
    )
  )
    return {
      edit: null,
      error: "그래프에서 이미 사용하는 입력 또는 출력 이름입니다.",
    };
  const patch: Record<string, unknown> = {
    label: form.label.trim(),
    outputDatasetRef: ref,
  };
  const inputs = [source];
  if (kind === "filter" || kind === "split") {
    const problem = predicateIssue(form.predicate, source.schema);
    if (problem) return { edit: null, error: problem };
    Object.assign(patch, predicatePatch(form.predicate));
  } else if (kind === "select_cast") {
    const columns = form.columns
      .filter((column) => column.enabled)
      .map(({ source, name, type }) => ({ source, name: name.trim(), type }));
    const issue = fieldError(columns);
    if (issue) return { edit: null, error: issue };
    patch.columns = columns;
  } else if (kind === "join" || kind === "union") {
    const second = graph.nodes.find((n) => n.id === form.link.secondId);
    const issue = linkError(source, second, kind, form.link);
    if (issue || !second)
      return { edit: null, error: issue ?? "입력이 없습니다." };
    inputs.push(second);
    if (kind === "join") {
      if (form.link.swapped) inputs.reverse();
      Object.assign(patch, joinConfig(form.link, inputs[0], inputs[1]));
    } else {
      for (const id of form.link.unionOthers) {
        const extra = graph.nodes.find((n) => n.id === id);
        const issue = linkError(source, extra, kind, form.link);
        if (!extra || issue || inputs.includes(extra))
          return { edit: null, error: issue ?? "입력 목록을 확인하세요." };
        inputs.push(extra);
      }
    }
  }
  const node = withNodeConfigurationPatch(template, patch);
  const editing = graph.nodes.some((n) => n.id === node.id);
  const candidate = {
    ...graph,
    nodes: editing
      ? graph.nodes.map((item) => (item.id === node.id ? node : item))
      : [...graph.nodes, node],
    edges: graph.edges.filter((edge) => edge.target !== node.id),
  };
  for (const [index, input] of inputs.entries()) {
    const targetHandle =
      kind === "join"
        ? index === 0
          ? "left"
          : "right"
        : kind === "union"
          ? "inputs"
          : "input";
    const validated = validatePipelineConnection(candidate, {
      source: input.id,
      target: node.id,
      sourceHandle:
        input.type === "split"
          ? (form.ports[input.id] ?? "true")
          : datasetPort(input),
      targetHandle,
    });
    if (!validated.isValid)
      return { edit: null, error: validated.reason ?? "연결을 확인하세요." };
    const existing = graph.edges.find(
      (edge) =>
        edge.target === node.id &&
        edge.source === input.id &&
        edge.sourceHandle === validated.connection.sourceHandle &&
        edge.targetHandle === targetHandle,
    );
    candidate.edges.push(
      existing ?? createGraphEdge(validated.connection, candidate.edges),
    );
  }
  const next = deriveNodeSchemas(candidate);
  const added = next.nodes.find((item) => item.id === node.id)!;
  const layout = editing
    ? positions
    : { ...positions, [added.id]: stepPosition(positions, inputs, added) };
  return {
    edit: { before: graph, next, positions: layout, added },
    error: null,
  };
}
