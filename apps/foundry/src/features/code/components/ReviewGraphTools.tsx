import { useState, useLayoutEffect, useRef } from "react";
import {
  AlignHorizontalDistributeCenter,
  AlignVerticalDistributeCenter,
  Check,
  CircleHelp,
  LayoutGrid,
  ZoomIn,
  ZoomOut,
  Search,
  Settings2,
  View,
} from "lucide-react";
import { Link } from "react-router";
import { PinnedComparison } from "./RowComparison";
import type { CodeBuild } from "@foundry-lite/sdk";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { datasetPreviewHref } from "../code-model";
import { shortId } from "../use-review-workspace";
import type { ImpactRow } from "../impact-model";
import type { pipelineGraph } from "../pipeline-graph";

type Vertex = ReturnType<typeof pipelineGraph>["vertices"][number];
type Build = CodeBuild | null;
type Layout = "auto" | "vertical" | "horizontal";

export function useGraphLayout() {
  const panel = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [layout, setLayout] = useState<Layout>("auto");
  const [legend, setLegend] = useState(true);
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    const update = () => setWidth(element.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return {
    panel,
    width,
    layout,
    setLayout,
    legend,
    setLegend,
    vertical: layout === "vertical" || (layout === "auto" && width < 680),
  };
}

type SearchProps = {
  vertices: Vertex[];
  rows: ImpactRow[];
  build: Build;
  choose: (ref: string) => void;
};

function findNodes({ vertices, rows, build }: SearchProps, term: string) {
  const query = term.trim().toLowerCase();
  const matches = (s: string) => s.toLowerCase().includes(query);
  const files = new Map(rows.map((r) => [r.node.apiName, r]));
  return vertices.flatMap(({ ref, file }) => {
    const pair = file ? files.get(file.apiName)?.pair : undefined;
    const columns = new Set(file ? [] : (build?.inputs[ref]?.columns ?? []));
    for (const side of [pair?.base, pair?.head]) {
      if (side?.datasetRef === ref)
        for (const name of Object.keys(side.columns)) columns.add(name);
    }
    const sql = file ? file.apiName + ".sql" : "";
    const column = query ? [...columns].find(matches) : null;
    if (!matches(ref) && !matches(sql) && !column) return [];
    return [{ ref, match: column ?? (sql || "입력 데이터셋") }];
  });
}

const tool =
  "grid size-8 place-items-center border-b bg-card text-muted-foreground hover:bg-slate-100 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 aria-pressed:bg-blue-50 aria-pressed:text-blue-700 data-[state=open]:bg-blue-50";

function FindNode(props: SearchProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const items = findNodes(props, query);
  function choose(ref: string) {
    props.choose(ref);
    setOpen(false);
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={tool}
          title="데이터셋 또는 열 찾기"
          aria-label="그래프에서 찾기"
          onClick={() => setQuery("")}
        >
          <Search size={15} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="left"
        align="start"
        collisionPadding={8}
        className="w-[min(310px,calc(100vw-75px))] gap-0 overflow-hidden rounded-sm p-0 text-xs"
        aria-label="그래프에서 찾기"
      >
        <div className="flex items-center gap-2 border-b p-2">
          <Search className="shrink-0 text-muted-foreground" size={15} />
          <input
            type="search"
            aria-label="데이터셋, 파일 또는 열"
            placeholder="데이터셋, 파일 또는 열"
            className="h-7 min-w-0 flex-1 outline-none"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(event) => {
              if (
                !event.nativeEvent.isComposing &&
                event.key === "Enter" &&
                items.length
              ) {
                event.preventDefault();
                choose(items[0].ref);
              }
            }}
          />
          <span className="text-muted-foreground" aria-live="polite">
            {items.length}개
          </span>
        </div>
        <div className="max-h-[min(310px,40dvh)] overflow-y-auto p-1">
          {!items.length ? (
            <p className="p-3 text-muted-foreground">
              일치하는 데이터셋이 없습니다.
            </p>
          ) : null}
          {items.map((item) => (
            <button
              type="button"
              key={item.ref}
              className="block w-full rounded-sm px-3 py-2 text-left hover:bg-blue-50 focus-visible:bg-blue-50"
              onClick={() => choose(item.ref)}
            >
              <span className="block truncate font-semibold" title={item.ref}>
                {item.ref}
              </span>
              <span
                className="block truncate text-muted-foreground"
                title={item.match}
              >
                {item.match}
              </span>
            </button>
          ))}
        </div>
        <p className="border-t bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
          열 이름은 이 빌드에서 확인한 입력과 출력만 검색합니다.
        </p>
      </PopoverContent>
    </Popover>
  );
}

const layouts = [
  { id: "auto", label: "화면 너비에 맞추기", Icon: LayoutGrid },
  {
    id: "horizontal",
    label: "왼쪽에서 오른쪽",
    Icon: AlignHorizontalDistributeCenter,
  },
  { id: "vertical", label: "위에서 아래", Icon: AlignVerticalDistributeCenter },
] as const;
export function ReviewGraphTools({
  view,
  fit,
  zoomIn,
  zoomOut,
  ...search
}: SearchProps & {
  view: ReturnType<typeof useGraphLayout>;
  fit: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div
      role="group"
      aria-label="그래프 도구"
      className="z-10 flex shrink-0 flex-col items-center self-start border-b border-l bg-card"
    >
      <FindNode {...search} />
      <button
        type="button"
        className={tool}
        aria-label="범례 표시"
        title="범례 표시"
        aria-pressed={view.legend}
        onClick={() => view.setLegend(!view.legend)}
      >
        <CircleHelp size={15} />
      </button>
      <button
        type="button"
        className={tool}
        aria-label="전체 흐름 맞추기"
        title="전체 흐름 맞추기"
        onClick={fit}
      >
        <View size={15} />
      </button>
      <button
        type="button"
        className={tool}
        aria-label="그래프 확대"
        title="그래프 확대"
        onClick={zoomIn}
      >
        <ZoomIn size={15} />
      </button>
      <button
        type="button"
        className={tool}
        aria-label="그래프 축소"
        title="그래프 축소"
        onClick={zoomOut}
      >
        <ZoomOut size={15} />
      </button>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={tool}
            aria-label="그래프 배치"
            title="그래프 배치"
          >
            <Settings2 size={15} />
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="left"
          align="start"
          className="w-52 gap-0 rounded-sm p-1 text-xs"
          aria-label="그래프 배치"
        >
          {layouts.map(({ id, label, Icon }) => (
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-sm px-3 py-2.5 hover:bg-slate-100 aria-pressed:bg-blue-50 aria-pressed:text-blue-800"
              aria-pressed={view.layout === id}
              key={id}
              onClick={() => {
                view.setLayout(id);
                setOpen(false);
              }}
            >
              <Icon size={14} />
              {label}
              {view.layout === id ? (
                <Check className="ml-auto" size={14} />
              ) : null}
            </button>
          ))}
        </PopoverContent>
      </Popover>
    </div>
  );
}

export function PinnedInput({ name, build }: { name: string; build: Build }) {
  const input = build?.inputs[name];
  const [compare, setCompare] = useState(false);
  return (
    <section className="min-w-0 p-3 text-xs" aria-label="고정 입력 정보">
      <header className="flex flex-wrap items-center gap-2 border-b pb-2">
        <b className="break-all">{name}</b>
        {input ? (
          <Link
            className="cr-link ml-auto"
            to={datasetPreviewHref(name, input.versionId)}
          >
            이 버전 열기
          </Link>
        ) : null}
      </header>
      {input ? (
        <>
          <div className="flex flex-wrap items-center gap-3 py-3">
            <span>
              입력 버전{" "}
              <code title={input.versionId}>{shortId(input.versionId)}</code>
            </span>
            <span>{input.rowCount.toLocaleString("ko-KR")}행</span>
            <span>{input.columns.length}열</span>
            {build?.changedInputs.includes(name) ? (
              <span className="text-amber-800">최신 버전과 다름</span>
            ) : null}
          </div>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(160px,100%),1fr))] divide-y divide-border border bg-muted/20">
            {input.columns.map((column) => (
              <li className="break-all px-3 py-2 font-mono" key={column}>
                {column}
              </li>
            ))}
          </ul>
          <button
            className="cr-btn mt-3"
            aria-expanded={compare}
            onClick={() => setCompare(!compare)}
          >
            입력 행 비교
          </button>
          {compare && build && <PinnedComparison build={build} name={name} />}
        </>
      ) : (
        <p className="py-3 text-muted-foreground">
          선택한 빌드에서 이 입력의 버전을 확인할 수 없습니다.
        </p>
      )}
    </section>
  );
}
