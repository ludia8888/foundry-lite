import type { Dataset, DatasetInspectionPayload } from "@foundry-lite/sdk";
import {
  ChevronDown,
  ChevronRight,
  Database,
  ExternalLink,
  MousePointer2,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Table2,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import {
  datasetPreviewHref,
  datasetRef,
  groupDatasetsByNamespace,
} from "@/features/code/code-model";
import { parseSchemaColumns } from "@/features/datasets/dataset-schema";
import { ErrorState } from "@/components/shared/ErrorState";
import { cn } from "@/lib/utils";
import { datasetName, identifier } from "./sql-model";

type Props = {
  datasets: Dataset[];
  selected: string;
  select: (ref: string) => void;
  open: (ref: string) => void;
  insert: (text: string) => void;
  data: DatasetInspectionPayload | null;
  error: unknown;
  loading: boolean;
  reload: () => void;
  pinned: boolean;
  pin: (version: string) => void;
  atLimit: boolean;
  readOnly: boolean;
};

export function DatasetBrowser({
  datasets,
  selected,
  select,
  open,
  insert,
  data,
  error,
  loading,
  reload,
  pinned,
  pin,
  atLimit,
  readOnly,
}: Props) {
  const [text, setText] = useState("");
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const items = groupDatasetsByNamespace(
    datasets.filter((d) =>
      datasetRef(d).toLowerCase().includes(text.trim().toLowerCase()),
    ),
  );
  return (
    <section
      aria-label="SQL 데이터 탐색기"
      className="flex h-full min-h-0 flex-col"
    >
      <div className="flex h-9 shrink-0 items-center gap-2 border-b px-3 font-semibold">
        <Database size={14} className="text-primary" />
        데이터 소스
        <span className="rounded-md bg-primary/10 px-2 py-0.5 text-[11px] text-primary">
          데이터셋
        </span>
        <button
          className="ide-icon ml-auto"
          title="데이터 소스 새로고침"
          onClick={reload}
        >
          <RefreshCw size={13} />
        </button>
      </div>
      <label className="mx-2 mt-2 flex h-7 shrink-0 items-center gap-1.5 rounded-sm border px-2 text-muted-foreground focus-within:border-primary">
        <Search size={13} />
        <input
          className="min-w-0 flex-1 text-foreground outline-none"
          aria-label="SQL 데이터셋 검색"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="데이터셋 검색…"
        />
      </label>
      <div className="min-h-12 flex-1 overflow-auto p-1">
        {items.map((group) => {
          const expanded =
            !!text.trim() || !collapsed.includes(group.namespace);
          return (
            <div key={group.namespace}>
              <button
                className="flex w-full items-center gap-1 rounded-sm p-1 text-left font-medium hover:bg-muted"
                aria-expanded={expanded}
                disabled={!!text.trim()}
                onClick={() =>
                  setCollapsed(
                    expanded
                      ? [...collapsed, group.namespace]
                      : collapsed.filter((n) => n !== group.namespace),
                  )
                }
              >
                {expanded ? (
                  <ChevronDown size={12} />
                ) : (
                  <ChevronRight size={12} />
                )}
                <Database size={12} className="text-slate-500" />
                {group.namespace}
              </button>
              {expanded &&
                group.datasets.map((d) => {
                  const ref = datasetRef(d);
                  return (
                    <div
                      key={ref}
                      className={cn(
                        "group flex items-center gap-0.5 rounded-sm pl-5 hover:bg-muted",
                        selected === ref && "bg-[#2472bc]/10 text-primary",
                      )}
                    >
                      <button
                        title={ref}
                        aria-pressed={selected === ref}
                        className="flex h-7 min-w-0 flex-1 items-center gap-1.5 text-left"
                        onClick={() => select(ref)}
                      >
                        <Table2 size={13} className="shrink-0 text-[#2a75b8]" />
                        <span className="truncate">{d.name}</span>
                      </button>
                      <button
                        className="ide-icon"
                        disabled={readOnly}
                        onClick={() => insert(datasetName(ref))}
                        title={ref + " 이름 삽입"}
                      >
                        <MousePointer2 size={12} />
                      </button>
                      <button
                        className="ide-icon"
                        onClick={() => open(ref)}
                        title={ref + " 새 쿼리"}
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                  );
                })}
            </div>
          );
        })}
        {!items.length && !loading && (
          <p className="p-2 text-muted-foreground">표시할 데이터가 없습니다.</p>
        )}
      </div>
      {selected && (
        <div className="flex min-h-0 max-h-[49%] flex-col border-t">
          <div className="flex h-8 shrink-0 items-center gap-1 overflow-hidden px-2">
            <span className="truncate font-semibold" title={selected}>
              {selected}
            </span>
            <Link
              title="데이터셋 미리보기 열기"
              to={datasetPreviewHref(selected, data?.version.id)}
              className="ide-icon"
            >
              <ExternalLink size={12} />
            </Link>
            {data && (
              <button
                className={cn("ide-icon ml-auto", pinned && "!text-primary")}
                disabled={readOnly || (atLimit && !pinned)}
                aria-pressed={pinned}
                title={
                  pinned
                    ? "최신 버전 사용"
                    : atLimit
                      ? "최대 12개까지 고정"
                      : "현재 버전 고정"
                }
                onClick={() => pin(pinned ? "" : data.version.id)}
              >
                <Pin size={13} />
              </button>
            )}
          </div>
          {data && (
            <div className="min-h-0 overflow-auto">
              <p
                className="px-2 pb-1 text-[11px] text-muted-foreground"
                title={data.version.id}
              >
                {data.version.row_count?.toLocaleString()}행 ·{" "}
                {pinned ? "고정" : "최신"} {data.version.id.slice(-8)}
              </p>
              {parseSchemaColumns(data.schema).map((c) => (
                <button
                  className="flex h-6 w-full items-center justify-between gap-2 px-3 text-left hover:bg-muted"
                  title={c.name + " 열 삽입"}
                  key={c.name}
                  disabled={readOnly}
                  onClick={() => insert(identifier(c.name))}
                >
                  <span className="truncate font-mono text-[11px]">
                    {c.name}
                  </span>
                  <span className="truncate text-[10px] text-muted-foreground">
                    {c.type}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {loading && (
        <p role="status" className="p-2 text-muted-foreground">
          불러오는 중…
        </p>
      )}
      {!!error && (
        <div className="max-h-40 overflow-auto">
          <ErrorState error={error} onRetry={reload} />
        </div>
      )}
    </section>
  );
}
