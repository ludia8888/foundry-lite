import { useState } from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  nodeGroup,
  COLOR_MODE_LABELS,
  type LineageGraphNode,
  type LineageColorMode,
} from "./lineage-model";
import type { GraphView } from "./graph-session";
type Group = LineageColorMode | "owner";
function groupBy(nodes: LineageGraphNode[], property: Group) {
  const values = new Map<string, string[]>();
  for (const n of nodes) {
    const label =
      property === "owner"
        ? (n.ownerTeam ?? "미지정")
        : nodeGroup(n, property)[0];
    if (!values.has(label)) values.set(label, []);
    values.get(label)!.push(n.id);
  }
  return [...values].sort(
    (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]),
  );
}
export function SelectionHistogram({ view }: { view: GraphView }) {
  const [group, change] = useState<Group>(view.state.mode);
  const selected = new Set(view.state.selected);
  const nodes = view.visible.nodes.filter((n) => selected.has(n.id));
  const groups = groupBy(nodes, group);
  const matches = new Set(view.highlighted);
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        nodes.map((n) => n.datasetRef ?? n.label).join(", "),
      );
      toast.success("선택한 이름을 복사했습니다.");
    } catch {
      toast.error("클립보드 권한을 확인해 주세요.");
    }
  }
  return (
    <section className="space-y-3 p-3 text-xs">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">{nodes.length}개 리소스 선택</h2>
        <Button
          variant="outline"
          size="sm"
          className="h-6 gap-1 px-2 text-[11px]"
          onClick={() => void copy()}
        >
          <Copy className="size-3" />
          이름 복사
        </Button>
      </div>
      <label className="flex items-center justify-between gap-3">
        속성 분포
        <select
          aria-label="분포 속성"
          className="rounded-sm border px-2 py-1"
          value={group}
          onChange={(e) => {
            change(e.target.value as Group);
            view.setHighlighted([]);
          }}
        >
          {Object.entries({ ...COLOR_MODE_LABELS, owner: "소유 팀" }).map(
            ([k, name]) => (
              <option key={k} value={k}>
                {name}
              </option>
            ),
          )}
        </select>
      </label>
      <div className="space-y-1">
        {groups.map(([label, ids]) => {
          const active = ids.every((id) => matches.has(id));
          return (
            <button
              key={label}
              className={cn(
                "relative flex w-full items-center justify-between gap-2 overflow-hidden rounded-[2px] border border-transparent px-2 py-1.5 text-left hover:border-blue-300",
                active && "border-blue-500",
              )}
              type="button"
              aria-pressed={active}
              onClick={() =>
                view.setHighlighted(
                  active
                    ? view.highlighted.filter((id) => !ids.includes(id))
                    : [...view.highlighted, ...ids],
                )
              }
            >
              <span
                className={cn(
                  "absolute inset-y-0 left-0 bg-sky-100",
                  active && "bg-sky-200",
                )}
                style={{ width: (ids.length / nodes.length) * 100 + "%" }}
              />
              <span className="relative truncate">{label}</span>
              <span className="relative tabular-nums">{ids.length}</span>
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-1.5">
        <Button
          size="sm"
          disabled={!matches.size}
          onClick={() => view.choose(view.highlighted)}
        >
          선택 업데이트{matches.size ? " (" + matches.size + ")" : ""}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={!matches.size}
          onClick={() => view.setHighlighted([])}
        >
          강조 해제
        </Button>
      </div>
      <div className="space-y-1 border-t pt-2">
        {nodes.map((n) => (
          <button
            key={n.id}
            type="button"
            className={cn(
              "block w-full truncate rounded-sm p-1 text-left font-mono text-[11px] hover:bg-muted",
              matches.size && !matches.has(n.id) && "text-muted-foreground",
            )}
            onClick={() => view.choose([n.id])}
          >
            {n.label}
          </button>
        ))}
      </div>
    </section>
  );
}
