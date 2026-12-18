import {
  Background,
  Controls,
  MarkerType,
  Position,
  ReactFlow,
  type Node,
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
      className="flex flex-wrap items-center gap-2 border-t bg-card p-3 text-[11px] lg:w-36 lg:flex-col lg:items-stretch lg:justify-center lg:border-t-0 lg:border-l"
      aria-label="그래프 범례"
    >
      <b>데이터셋</b>
      {(Object.keys(labels) as Change[]).map((key) => (
        <span key={key} className="flex items-center gap-2">
          <span
            className="h-3 w-5 rounded-sm border"
            style={{ borderColor: colors[key], background: colors[key] + "19" }}
          />
          {labels[key]}
          {key !== "modified" && (
            <ArrowRight
              className="ml-auto"
              size={17}
              color={colors[key]}
              aria-label={labels[key] + " 연결"}
            />
          )}
        </span>
      ))}
      <b className="lg:border-t lg:pt-2">내 파일 검토</b>
      {Object.values(decisions).map((d) => (
        <span className="flex items-center gap-2" key={d.label}>
          <d.icon size={14} color={d.color} />
          {d.label}
        </span>
      ))}
    </aside>
  );
}

type Props = RepoProps & {
  rows: ImpactRow[];
  selected?: string;
  select: (api: string) => void;
};
export function PipelineReview({ repo, rows, selected, select }: Props) {
  const { vertices, links } = pipelineGraph(rows.map((r) => r.node));
  const nodes: Node[] = vertices.map(({ ref, file, change, position }) => {
    const current =
      file && selected === file.apiName && file.datasetRef === ref;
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
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      width: 206,
      height: 56,
      handles: [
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
        label: file ? (
          <button
            className="nodrag pointer-events-auto block w-full rounded-sm px-3 py-2 text-left"
            title={label}
            aria-label={label}
            aria-pressed={!!current}
            style={{ background: color + "1a" }}
            onClick={() => select(file.apiName)}
          >
            {content}
          </button>
        ) : (
          <div title={label} className="px-3 py-2 text-left">
            {content}
          </div>
        ),
      },
    };
  });
  const edges = links.map(({ source, target, change }) => ({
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
    <section
      aria-label="데이터 흐름"
      className="flex flex-col border-b lg:flex-row"
    >
      <div className="h-[275px] min-w-0 bg-muted/40 lg:flex-1">
        <ReactFlow
          key={JSON.stringify(nodes.map((n) => n.id))}
          nodes={nodes}
          edges={edges}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          fitView
          fitViewOptions={{ padding: 0.1, maxZoom: 1.1, minZoom: 0.45 }}
          minZoom={0.05}
          maxZoom={2}
          zoomOnScroll={false}
          preventScrolling={false}
        >
          <Background gap={18} size={1} color="#97aaba60" />
          <Controls showInteractive={false} orientation="horizontal" />
        </ReactFlow>
      </div>
      <Legend />
    </section>
  );
}
