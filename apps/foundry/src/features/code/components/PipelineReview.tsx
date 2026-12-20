import { useRef, useState } from "react";
import type { CodeBuild } from "@foundry-lite/sdk";
import {
  PinnedInput,
  ReviewGraphTools,
  useGraphLayout,
} from "./ReviewGraphTools";
import { ResultDetails } from "./ResultDetails";
import {
  type ReactFlowInstance,
  Background,
  MarkerType,
  Position,
  ReactFlow,
  type Node,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Circle, CircleCheck, CircleX, Table2, ArrowRight } from "lucide-react";
import { pipelineGraph, type Change } from "../pipeline-graph";
import { type ImpactRow } from "../impact-model";
import { fileDecision } from "./FileReview";
import type { RepoProps } from "./RepositoryNavigation";

const colors = {
  added: "#16935b",
  removed: "#d44645",
  modified: "#d97706",
  same: "#8796a6",
};
const labels = {
  added: "추가",
  removed: "제거",
  modified: "변경",
  same: "유지",
};
const decisions = {
  approve_file: { icon: CircleCheck, label: "내가 승인", color: colors.added },
  reject_file: {
    icon: CircleX,
    label: "내가 수정 요청",
    color: colors.removed,
  },
  pending: { icon: Circle, label: "미검토", color: colors.same },
};

function Legend() {
  return (
    <aside
      aria-label="그래프 범례"
      className="border-t bg-card text-[11px] lg:w-44 lg:shrink-0 lg:border-t-0 lg:border-l"
    >
      <h3 className="hidden border-b px-3 py-2 text-center text-xs font-semibold lg:block">
        범례
      </h3>
      <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 lg:flex-col lg:items-start">
        {(Object.keys(labels) as Change[]).map((key) => (
          <span
            key={key}
            className="rounded-[3px] border px-2 py-0.5 text-center font-medium lg:min-w-28"
            style={{
              borderColor: colors[key],
              background: colors[key] + "12",
              color: {
                added: "#147440",
                removed: "#b72d26",
                modified: "#995705",
                same: "#536378",
              }[key],
            }}
          >
            {labels[key]} 데이터셋
          </span>
        ))}
      </div>
      <div className="mx-3 flex flex-wrap gap-x-3 gap-y-1 border-y py-2 lg:flex-col">
        {(["added", "removed", "same"] as const).map((key) => (
          <span key={key} className="flex items-center gap-1.5">
            <ArrowRight
              size={16}
              color={colors[key]}
              strokeWidth={2.75}
              aria-hidden="true"
            />{" "}
            {labels[key]} 연결
          </span>
        ))}
      </div>
      <div
        className="flex flex-wrap gap-x-3 gap-y-1 px-3 py-2 lg:flex-col"
        role="group"
        aria-label="내 파일 검토"
      >
        {Object.values(decisions).map((d) => (
          <span className="flex items-center gap-1.5" key={d.label}>
            <d.icon size={14} color={d.color} />
            {d.label}
          </span>
        ))}
      </div>
    </aside>
  );
}

type Props = RepoProps & {
  rows: ImpactRow[];
  build: CodeBuild | null;
  selected?: string;
  select: (api: string) => void;
};
const fitOptions = { padding: 0.13, maxZoom: 1.1, minZoom: 0.05 };
export function PipelineReview({ repo, rows, selected, select, build }: Props) {
  const view = useGraphLayout();
  const { vertical } = view;
  const flow = useRef<ReactFlowInstance | null>(null);
  const { vertices, links } = pipelineGraph(
    rows.map((r) => r.node),
    vertical,
  );
  const [point, setPoint] = useState<string | null>(null);
  const active =
    vertices.find((v) => v.ref === point) ??
    vertices.find(
      (v) => v.file && v.file.apiName === selected && v.change !== "removed",
    ) ??
    vertices.find((v) => v.file);
  const row = active?.file
    ? rows.find((r) => r.node.apiName === active.file?.apiName)
    : null;
  function choose(ref: string, center = false) {
    const next = vertices.find((v) => v.ref === ref);
    if (!next) return;
    setPoint(ref);
    if (next.file) select(next.file.apiName);
    if (center)
      void flow.current?.fitView({
        nodes: [{ id: ref }],
        padding: 0.2,
        maxZoom: 1.05,
      });
  }
  const nodes: Node[] = vertices.map(({ ref, file, change, position }) => {
    const current = active?.ref === ref;
    const kind =
      file &&
      repo.pull &&
      fileDecision(repo.pull, file.apiName, repo.data?.actor);
    const review = file?.isDirect
      ? decisions[
          kind === "approve_file" || kind === "reject_file" ? kind : "pending"
        ]
      : null;
    const label = [ref, labels[change], review?.label]
      .filter(Boolean)
      .join(" · ");
    const color = colors[change];
    const content = (
      <>
        <span className="flex items-center gap-1.5 font-semibold">
          <Table2 size={14} className="shrink-0" />
          <span className="truncate">{ref}</span>
        </span>
        <span className="mt-1 flex items-center gap-1.5 text-[11px]">
          <span className="truncate">
            {file ? file.apiName + ".sql" : "입력"}
          </span>
          <span className="ml-auto shrink-0">{labels[change]}</span>
        </span>
        {review && (
          <span
            title={review.label}
            className="absolute -top-2 -right-2 rounded-full bg-card"
          >
            <review.icon size={17} strokeWidth={3} color={review.color} />
          </span>
        )}
      </>
    );
    return {
      id: ref,
      position,
      sourcePosition: vertical ? Position.Bottom : Position.Right,
      targetPosition: vertical ? Position.Top : Position.Left,
      width: 206,
      height: 56,
      handles: vertical
        ? [
            { type: "source", position: Position.Bottom, x: 103, y: 56 },
            { type: "target", position: Position.Top, x: 103, y: 0 },
          ]
        : [
            { type: "source", position: Position.Right, x: 206, y: 28 },
            { type: "target", position: Position.Left, x: 0, y: 28 },
          ],
      focusable: false,
      ariaLabel: label,
      style: {
        padding: 0,
        borderColor: color,
        color: "var(--foreground)",
        background: "var(--card)",
        boxShadow: current ? "0 0 0 2px " + color : "0 1px 2px #17293b15",
      },
      data: {
        label: (
          <button
            type="button"
            className="nodrag pointer-events-auto block h-full w-full rounded-sm px-3 py-1.5 text-left focus-visible:ring-2 focus-visible:ring-blue-600"
            title={label}
            aria-label={label}
            aria-pressed={!!current}
            style={{ background: color + "1a" }}
            onClick={() => choose(ref)}
          >
            {content}
          </button>
        ),
      },
    };
  });
  const edges: Edge[] = links.map(({ source, target, change }) => ({
    id: JSON.stringify([source, target]),
    source,
    target,
    type: "default",
    ariaLabel: source + " → " + target + " · " + labels[change],
    style: {
      stroke: colors[change],
      strokeWidth: 2,
      strokeDasharray: change === "removed" ? "6 3" : undefined,
    },
    markerEnd: {
      type: MarkerType.ArrowClosed,
      color: colors[change],
      width: 16,
      height: 16,
    },
  }));
  return (
    <>
      <section
        aria-label="데이터 흐름"
        className="flex flex-col border-b lg:flex-row"
      >
        <div className="flex min-w-0 bg-[#f5f8fa] lg:flex-1">
          <div
            ref={view.panel}
            className={
              "min-w-0 flex-1 " + (vertical ? "h-[336px]" : "h-[304px]")
            }
          >
            {view.width > 0 ? (
              <ReactFlow
                key={JSON.stringify([
                  view.width,
                  vertical,
                  nodes.map((n) => [n.id, n.position]),
                ])}
                onInit={(instance) => {
                  flow.current = instance;
                }}
                nodes={nodes}
                edges={edges}
                nodesDraggable={false}
                nodesConnectable={false}
                elementsSelectable={false}
                fitView
                fitViewOptions={fitOptions}
                minZoom={0.05}
                maxZoom={2}
                zoomOnScroll={false}
                preventScrolling={false}
              >
                <Background gap={18} size={1} color="#97aaba60" />
              </ReactFlow>
            ) : null}
          </div>
          <ReviewGraphTools
            view={view}
            rows={rows}
            vertices={vertices}
            build={build}
            choose={(ref) => choose(ref, true)}
            fit={() => void flow.current?.fitView(fitOptions)}
            zoomIn={() => void flow.current?.zoomIn()}
            zoomOut={() => void flow.current?.zoomOut()}
          />
        </div>
        {view.legend ? <Legend /> : null}
      </section>
      {row ? (
        <ResultDetails
          key={JSON.stringify([row.node.apiName, build?.id])}
          row={row}
          build={build}
          repo={repo}
          start="code"
        />
      ) : active ? (
        <PinnedInput name={active.ref} build={build} />
      ) : null}
    </>
  );
}
