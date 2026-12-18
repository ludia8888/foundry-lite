import { useState, type ReactNode } from "react";
import {
  AlignStartHorizontal,
  BoxSelect,
  ChevronDown,
  CircleMinus,
  Crosshair,
  Droplet,
  Eraser,
  Eye,
  EyeOff,
  GitFork,
  Hand,
  LayoutGrid,
  Network,
  Redo2,
  Search,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { COLOR_MODE_LABELS, type LineageColorMode } from "./lineage-model";
import { markerColors, type GraphView } from "./graph-session";
import { between, neighbors, sharedNeighbors } from "./graph-tools";

type ToolProps = {
  label: string;
  icon: LucideIcon;
  disabled?: boolean;
  active?: boolean;
  shortcut?: string;
  run?: () => void;
  children?: ReactNode;
};

function Tool({
  label,
  icon: Icon,
  disabled,
  active,
  shortcut,
  run,
  children,
}: ToolProps) {
  const [open, setOpen] = useState(false);
  const control = (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      title={shortcut ? label + " (" + shortcut + ")" : label}
      disabled={disabled}
      onClick={run}
      className={cn(
        "group flex h-12 min-w-11 shrink-0 flex-col items-center justify-center gap-1 rounded-[2px] px-1 text-[10.5px] whitespace-nowrap text-slate-700 hover:bg-slate-200 disabled:pointer-events-none disabled:opacity-40",
        active && "bg-blue-100 text-blue-800",
      )}
    >
      <span className="flex h-6 min-w-6 items-center justify-center rounded-[2px] border border-slate-300 bg-white px-1 shadow-xs">
        <Icon className="size-[15px]" />
        {children ? <ChevronDown className="ml-0.5 size-2.5" /> : null}
      </span>
      {label}
    </button>
  );
  if (!children) return control;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{control}</PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-60 p-1 text-xs"
        onClick={(e) => {
          if ((e.target as Element).closest("button")) setOpen(false);
        }}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}
function Item({
  children,
  run,
  count,
  disabled,
}: {
  children: ReactNode;
  run: () => void;
  count?: number;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="flex w-full items-center justify-between gap-2 rounded-sm px-2 py-2 text-left hover:bg-accent disabled:opacity-50"
      disabled={disabled || count === 0}
      onClick={run}
    >
      {children}
      {count !== undefined ? (
        <span className="text-muted-foreground tabular-nums">{count}</span>
      ) : null}
    </button>
  );
}
function ExpandOptions({ view }: { view: GraphView }) {
  const [levels, change] = useState(1);
  const {
    model,
    state: { ids, selected },
  } = view;
  const current = new Set(ids);
  const opts: [string, string[]][] = [
    ["상위 입력 펼치기", neighbors(model, selected, "upstream", levels)],
    ["하위 결과 펼치기", neighbors(model, selected, "downstream", levels)],
  ];
  if (selected.length > 1)
    opts.push(
      ["선택 사이의 경로", between(model, selected)],
      ["공통 상위 입력", sharedNeighbors(model, selected, "upstream")],
      ["공통 하위 결과", sharedNeighbors(model, selected, "downstream")],
    );
  return (
    <>
      <label className="flex items-center justify-between border-b p-2">
        펼칠 단계
        <select
          aria-label="펼칠 단계"
          className="rounded border px-2 py-1"
          value={levels}
          onChange={(e) => change(Number(e.target.value))}
        >
          {[1, 2, 3, 4, 5, Infinity].map((n) => (
            <option key={n} value={n}>
              {n === Infinity ? "전체" : n + "단계"}
            </option>
          ))}
        </select>
      </label>
      {opts.map(([label, items]) => (
        <Item
          key={label}
          run={() => view.add(items)}
          count={items.filter((id) => !current.has(id)).length}
        >
          {label}
        </Item>
      ))}
      <p className="border-t px-2 py-1.5 leading-relaxed text-muted-foreground">
        숫자는 새로 표시할 노드 수입니다. 두 개 이상 선택하면 공통 경로도 찾을
        수 있어요.
      </p>
    </>
  );
}
function ColorOptions({ view }: { view: GraphView }) {
  return (
    <>
      <p className="p-2 text-muted-foreground">
        선택한 {view.state.selected.length}개 노드 강조
      </p>
      <div className="flex justify-between gap-1 px-2 pb-2">
        {Object.entries(markerColors).map(([color, label]) => (
          <button
            key={color}
            type="button"
            className="size-7 rounded-sm border border-black/10 hover:ring-2"
            title={label}
            aria-label={label + "으로 강조"}
            style={{ backgroundColor: color }}
            onClick={() => view.paint(color)}
          />
        ))}
      </div>
      <Item run={() => view.paint(null)}>강조 색상 지우기</Item>
    </>
  );
}
function SelectionOptions({ view }: { view: GraphView }) {
  const { ids, selected } = view.state;
  const one = (direction: "upstream" | "downstream") =>
    neighbors(view.visible, selected, direction);
  return (
    <>
      <Item run={() => view.choose(ids)} count={ids.length}>
        화면 전체 선택
      </Item>
      <Item run={() => view.choose(ids.filter((id) => !selected.includes(id)))}>
        선택 반전
      </Item>
      <Item
        run={() => view.choose([...selected, ...one("upstream")])}
        count={one("upstream").length}
      >
        한 단계 상위 입력 선택
      </Item>
      <Item
        run={() => view.choose([...selected, ...one("downstream")])}
        count={one("downstream").length}
      >
        한 단계 하위 결과 선택
      </Item>
      <Item run={() => view.choose([])} disabled={!selected.length}>
        선택 해제
      </Item>
    </>
  );
}
function CleanOptions({ view }: { view: GraphView }) {
  const { ids, selected } = view.state;
  const connected = new Set(
    view.visible.edges.flatMap((e) => [e.fromNodeId, e.toNodeId]),
  );
  const isolated = ids.filter((id) => !connected.has(id));
  return (
    <>
      <Item run={() => view.remove(isolated)} count={isolated.length}>
        연결이 없는 노드 숨기기
      </Item>
      <Item
        run={() => view.remove(ids.filter((id) => !selected.includes(id)))}
        disabled={!selected.length}
      >
        선택한 노드만 남기기
      </Item>
      <Item run={() => view.remove(ids)}>화면 비우기</Item>
      <Item
        run={() => view.add(view.model.nodes.map((n) => n.id))}
        count={view.model.nodes.length - ids.length}
      >
        모든 노드 추가
      </Item>
      <p className="border-t p-2 text-muted-foreground">
        그래프에서 숨겨도 원본은 그대로 유지됩니다.
      </p>
    </>
  );
}

export function LineageToolbar({
  view,
  onOpenSearch,
}: {
  view: GraphView;
  onOpenSearch: () => void;
}) {
  const { state, gesture, setGesture } = view;
  const count = state.selected.length;
  return (
    <div
      role="toolbar"
      aria-label="데이터 리니지 도구"
      className="flex shrink-0 items-center gap-0.5 overflow-x-auto border-b bg-[#f5f7f9] px-2 py-1"
    >
      <Tool
        label="이동"
        active={gesture === "pan"}
        icon={Hand}
        run={() => setGesture("pan")}
      />
      <Tool
        label="영역 선택"
        active={gesture === "select"}
        icon={BoxSelect}
        shortcut="Shift + 드래그"
        run={() => setGesture("select")}
      />
      <span className="mx-1 h-9 border-r" />
      <Tool label="배치" icon={Network}>
        <Item run={() => view.arrange("flow")}>흐름 순으로 자동 배치</Item>
        <Item run={() => view.arrange("group")}>색상 기준으로 배치</Item>
        <Item run={() => view.arrange("rows")}>격자로 배치</Item>
      </Tool>
      <Tool
        label="되돌리기"
        shortcut="⌘/Ctrl Z"
        icon={Undo2}
        run={view.undo}
        disabled={!view.canUndo}
      />
      <Tool
        label="다시 실행"
        shortcut="⌘/Ctrl ⇧ Z"
        icon={Redo2}
        run={view.redo}
        disabled={!view.canRedo}
      />
      <span className="mx-1 h-9 border-r" />
      <Tool label="정리" icon={Eraser}>
        <CleanOptions view={view} />
      </Tool>
      <Tool label="선택" icon={Crosshair}>
        <SelectionOptions view={view} />
      </Tool>
      <Tool label="펼치기" disabled={!count} icon={GitFork}>
        <ExpandOptions view={view} />
      </Tool>
      <Tool label="색상" icon={Droplet} disabled={!count}>
        <ColorOptions view={view} />
      </Tool>
      <Tool label="찾기" icon={Search} run={onOpenSearch} />
      <Tool
        label="제거"
        icon={CircleMinus}
        disabled={!count}
        shortcut="Delete"
        run={() => view.remove(state.selected)}
      />
      <Tool label="맞춤" icon={AlignStartHorizontal} disabled={count < 2}>
        <Item run={() => view.align("x")}>가로로 나란히</Item>
        <Item run={() => view.align("y")}>세로로 나란히</Item>
      </Tool>
      <span className="flex-1" />
      <Tool
        label="색상별 배치"
        icon={LayoutGrid}
        active={state.layout === "group"}
        run={() => view.arrange(state.layout === "group" ? "flow" : "group")}
      />
      <Tool
        label="범례"
        icon={view.isLegendVisible ? Eye : EyeOff}
        active={view.isLegendVisible}
        run={() => view.setLegend(!view.isLegendVisible)}
      />
      <label className="mx-1 flex shrink-0 flex-col items-center justify-center gap-1 text-[10.5px] text-slate-700">
        <select
          aria-label="노드 색상 기준"
          className="h-6 rounded-[2px] border bg-white px-1.5 text-xs shadow-xs"
          value={state.mode}
          onChange={(e) => view.setMode(e.target.value as LineageColorMode)}
        >
          {Object.entries(COLOR_MODE_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        노드 색상 기준
      </label>
    </div>
  );
}
