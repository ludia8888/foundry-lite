import type { FoundryLiteOntologyObjectView as View } from "@foundry-lite/sdk/react";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { ArrowLeftRight, ChevronDown, Plus, X } from "lucide-react";
import { useState } from "react";

import { ErrorState } from "@/components/shared/ErrorState";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useScreenQuery } from "@/lib/use-screen-query";
import { cn } from "@/lib/utils";

import {
  DIST_BAR_COLOR,
  FILTER_OPS,
  FILTER_OP_LABELS,
  createPillId,
  isNumericDataType,
  type ComparisonSpec,
  type Exploration,
  type FilterOp,
  type FilterPill,
} from "../lib/explorer-model";

interface Props {
  view: View;
  current: Exploration;
  leftCount: number | null;
  rightCount: number | null;
  onChange: (comparison?: ComparisonSpec) => void;
}
export const PEER_COLORS = ["#D86646", "#16836B", "#8950B0", "#9C661B"];
function pillName(pill: FilterPill) {
  return [pill.property, FILTER_OP_LABELS[pill.op], pill.value].join(" ");
}
function targetName(view: View, target: ComparisonSpec["target"]) {
  if (target.kind === "saved") return target.name;
  return target.kind === "condition"
    ? pillName(target.pill)
    : "전체 " + view.displayName;
}

export function ComparisonBar({
  view,
  current,
  leftCount,
  rightCount,
  onChange,
}: Props) {
  const compare = current.comparison;
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  const [field, setField] = useState("");
  const [op, setOp] = useState<FilterOp>("eq");
  const [value, setValue] = useState("");
  const client = useFoundryLiteClient();
  const saved = useScreenQuery(
    ["comparisons", view.apiName],
    () => client.objectSets.summaries({ objectType: view.apiName }),
    { enabled: open },
  );
  const prop = view.properties.find((p) => p.apiName === field);
  const canCreate =
    prop &&
    value.trim() &&
    (!isNumericDataType(prop.dataType) || Number.isFinite(Number(value))) &&
    (prop.dataType !== "boolean" || ["true", "false"].includes(value));
  function select(target: ComparisonSpec["target"]) {
    onChange({
      base: compare?.base ?? { pills: current.pills, search: current.search },
      target,
      color: compare?.color ?? PEER_COLORS[0],
      side: "primary",
    });
    setOpen(false);
  }
  const name = compare
    ? [
        current.savedScope?.name,
        current.linkOrigin?.fromTypeName,
        ...compare.base.pills.map(pillName),
        compare.base.search,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";
  const names = [
    name || "전체 " + view.displayName,
    compare ? targetName(view, compare.target) : "",
  ];
  return (
    <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-2 border-b border-[#d5dce1] bg-[#f8fafc] px-3 py-1 text-xs">
      {compare &&
        (["primary", "secondary"] as const).map((side, index) => (
          <button
            key={side}
            type="button"
            aria-pressed={compare.side === side}
            onClick={() => onChange({ ...compare, side })}
            title={names[index]}
            className={cn(
              "flex h-7 min-w-0 items-center gap-2 rounded border bg-white px-2 hover:bg-slate-50",
              compare.side === side && "shadow-sm",
            )}
            style={{
              borderColor:
                compare.side === side
                  ? index
                    ? compare.color
                    : DIST_BAR_COLOR
                  : undefined,
            }}
          >
            <span
              className="size-2.5 shrink-0 rounded-sm"
              style={{ background: index ? compare.color : DIST_BAR_COLOR }}
            />
            <span className="max-w-56 truncate">
              {index ? "비교" : "기준"} · {names[index]}
            </span>
            <strong className="tabular-nums">
              {(index ? rightCount : leftCount)?.toLocaleString("ko-KR") ?? "…"}
              개
            </strong>
          </button>
        ))}
      <Popover
        open={open}
        onOpenChange={(isOpen) => {
          setOpen(isOpen);
          setCustom(false);
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            className="flex h-7 items-center gap-1.5 rounded px-2 font-medium text-[#215db0] hover:bg-[#e4edf8]"
          >
            <ArrowLeftRight size={14} />
            {compare ? "비교 대상 변경" : "비교하기"}
            <ChevronDown size={13} />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 p-2 text-[13px]">
          <div className="px-2 py-1 text-xs font-semibold text-muted-foreground">
            비교할 {view.displayName} 집합
          </div>
          <button
            type="button"
            className="w-full rounded p-2 text-left hover:bg-accent"
            onClick={() => select({ kind: "all" })}
          >
            전체 {view.displayName}와 비교
          </button>
          <button
            type="button"
            className="flex w-full items-center gap-1 rounded p-2 text-left text-[#215db0] hover:bg-accent"
            onClick={() => setCustom(!custom)}
          >
            <Plus size={14} />새 조건으로 비교
          </button>
          {custom && (
            <form
              className="space-y-2 rounded bg-slate-50 p-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (canCreate && prop)
                  select({
                    kind: "condition",
                    pill: {
                      id: createPillId(),
                      property: field,
                      op,
                      value,
                      dataType: prop.dataType,
                    },
                  });
              }}
            >
              <select
                className="w-full rounded border bg-white p-1"
                aria-label="비교 속성"
                value={field}
                onChange={(e) => {
                  setField(e.target.value);
                  setOp("eq");
                  setValue("");
                }}
              >
                <option value="" disabled>
                  속성 선택
                </option>
                {view.properties.map((p) => (
                  <option key={p.apiName} value={p.apiName}>
                    {p.displayName}
                  </option>
                ))}
              </select>
              <div className="flex gap-1">
                <select
                  className="rounded border bg-white p-1"
                  aria-label="비교 연산"
                  value={op}
                  onChange={(e) => setOp(e.target.value as FilterOp)}
                >
                  {FILTER_OPS.filter(
                    (item) =>
                      item.op === "eq" ||
                      (prop &&
                        prop.dataType !== "boolean" &&
                        (item.op !== "contains" ||
                          !isNumericDataType(prop.dataType))),
                  ).map((item) => (
                    <option key={item.op} value={item.op}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <input
                  aria-label="비교 조건 값"
                  className="min-w-0 flex-1 rounded border bg-white px-2"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  placeholder={
                    prop?.dataType === "boolean" ? "true 또는 false" : "값 입력"
                  }
                />
              </div>
              <button
                className="w-full rounded bg-[#2d72d2] p-1.5 text-white disabled:opacity-50"
                disabled={!canCreate}
              >
                비교 시작
              </button>
            </form>
          )}
          <div className="mt-1 border-t px-2 py-1.5 text-xs font-semibold text-muted-foreground">
            저장한 목록
          </div>
          {saved.error ? (
            <ErrorState error={saved.error} onRetry={saved.reload} />
          ) : (
            <div className="max-h-44 overflow-y-auto">
              {!saved.data?.items.length && (
                <div className="px-2 py-1 text-xs text-muted-foreground">
                  {saved.isLoading ? "조회 중" : "저장한 목록이 없습니다."}
                </div>
              )}
              {saved.data?.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="flex w-full justify-between rounded p-2 hover:bg-accent"
                  onClick={() =>
                    select({ kind: "saved", id: item.id, name: item.name })
                  }
                >
                  <span className="truncate">{item.name}</span>
                  <span className="shrink-0 text-muted-foreground">
                    {item.setType === "static"
                      ? "고정"
                      : item.setType === "dynamic"
                        ? "동적"
                        : "연결"}{" "}
                    · {item.accessScope === "private" ? "비공개" : "공유"}
                  </span>
                </button>
              ))}
            </div>
          )}
          {compare && (
            <div className="flex items-center gap-2 border-t p-2 text-xs">
              비교 색상
              {PEER_COLORS.map((color, i) => (
                <button
                  key={color}
                  type="button"
                  className="size-4 rounded-full aria-pressed:ring-2 aria-pressed:ring-slate-400 aria-pressed:ring-offset-1"
                  style={{ background: color }}
                  aria-label={["주황", "초록", "보라", "갈색"][i]}
                  aria-pressed={compare.color === color}
                  onClick={() => onChange({ ...compare, color })}
                />
              ))}
            </div>
          )}
        </PopoverContent>
      </Popover>
      {compare && (
        <>
          <span className="hidden text-muted-foreground xl:inline">
            추가한 필터는 두 집합에 함께 적용됩니다.
          </span>
          <button
            type="button"
            className="ml-auto flex h-6 items-center gap-1 rounded px-1 text-[#404854] hover:bg-slate-200"
            onClick={() => onChange()}
          >
            <X size={13} />
            비교 종료
          </button>
        </>
      )}
    </div>
  );
}
