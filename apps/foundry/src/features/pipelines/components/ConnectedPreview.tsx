import { useState } from "react";
import {
  canonicalizeGraphForSave,
  nodeLabel,
  withLayoutPositions,
} from "../pipeline-model";
import { type ConnectedEdit } from "../connected-step";
import { stepInputs } from "../step-inputs";
import { PreviewColumnOrder } from "../preview-column-order";
import { PreviewPanel } from "./PreviewPanel";

export function ConnectedPreview({
  edit,
  branchId,
  compact = false,
}: {
  edit: ConnectedEdit;
  branchId: string;
  compact?: boolean;
}) {
  const [target, setTarget] = useState(edit.added.id);
  const inputs = stepInputs(edit.next, edit.added.id);
  const tabs = [
    ...inputs.map((node, i) => ({
      node,
      label:
        edit.added.type === "join"
          ? i === 0
            ? "왼쪽 입력"
            : "오른쪽 입력"
          : "입력 " + (i + 1),
    })),
    { node: edit.added, label: "결과 표" },
  ];
  const union = edit.added.type === "union";
  const active = tabs.find((tab) => tab.node.id === target)?.node ?? edit.added;
  const graph = canonicalizeGraphForSave(
    withLayoutPositions(edit.next, edit.positions),
  );
  return (
    <div
      className={
        union
          ? "flex min-h-0 flex-1 flex-col sm:flex-row"
          : compact
            ? "flex min-h-0 flex-1 flex-col"
            : "flex h-[min(540px,62vh)] min-h-0 flex-col"
      }
    >
      <div
        role="group"
        aria-label="미리 볼 표"
        className={
          "flex shrink-0 overflow-x-auto border-b bg-slate-50 px-2" +
          (union
            ? " sm:w-44 sm:flex-col sm:overflow-y-auto sm:border-r sm:px-0"
            : "")
        }
      >
        {union && (
          <span className="hidden p-3 font-semibold sm:block">입력</span>
        )}
        {tabs.map(({ node, label }, i) => (
          <button
            key={i}
            type="button"
            aria-pressed={active.id === node.id}
            aria-label={label}
            onClick={() => setTarget(node.id)}
            title={nodeLabel(node)}
            className={
              "max-w-56 shrink-0 truncate border-b-2 border-transparent px-3 py-2 text-xs aria-pressed:border-blue-600 aria-pressed:bg-white aria-pressed:text-blue-800" +
              (union
                ? " sm:border-b-0 sm:border-l-2 sm:text-left sm:aria-pressed:bg-blue-100" +
                  (node === edit.added ? " sm:mt-3 sm:border-t" : "")
                : "")
            }
          >
            <strong className="font-medium">{label}</strong> · {nodeLabel(node)}
          </button>
        ))}
      </div>
      <div className="min-h-0 min-w-0 flex-1 overflow-auto">
        <PreviewColumnOrder.Provider
          value={union ? inputs[0]?.schema : undefined}
        >
          <PreviewPanel
            key={active.id}
            compact={compact}
            branchId={branchId}
            graph={graph}
            initialOutputPort={
              edit.next.edges.find(
                (edge) =>
                  edge.target === edit.added.id && edge.source === active.id,
              )?.sourceHandle ?? undefined
            }
            node={active}
            isGraphDirty
          />
        </PreviewColumnOrder.Provider>
      </div>
    </div>
  );
}
