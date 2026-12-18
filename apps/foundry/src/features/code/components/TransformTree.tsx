import {
  ChevronRight,
  Database,
  FileCode2,
  FilePlus2,
  Folder,
  FolderOpen,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { ErrorState } from "@/components/shared/ErrorState";
import { datasetRef, groupDatasetsByNamespace } from "../code-model";
import type { CodeRepositoryState } from "../use-code-repository";
import type { CodeTabs } from "../use-code-tabs";

export function TransformTree({
  code,
  tabs,
}: {
  code: CodeRepositoryState;
  tabs: CodeTabs;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const transforms = code.registeredTransforms.filter((t) =>
    (t.apiName + ".sql " + t.outputDatasetRef).toLowerCase().includes(q),
  );
  const datasets = code.datasets.filter((d) =>
    datasetRef(d).toLowerCase().includes(q),
  );
  const isBusy = code.submit.isRunning;
  const loading =
    code.transformsQuery.isLoading || code.datasetsQuery.isLoading;
  const active = tabs.current.file?.apiName;
  return (
    <div className="flex h-full min-w-0 flex-col bg-[#f3f6f8] text-[12px] text-[#30404d] dark:bg-card dark:text-foreground">
      <div className="flex h-8 shrink-0 items-center gap-1 px-2">
        <span className="mr-auto font-semibold">파일</span>
        <button
          className="ide-icon"
          title="새 SQL 파일"
          disabled={isBusy || tabs.readonly}
          onClick={() => tabs.create()}
        >
          <FilePlus2 size={14} />
        </button>
        <button
          className="ide-icon"
          title="파일 목록 새로고침"
          onClick={code.refresh}
        >
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
        </button>
      </div>
      <div className="mx-2 mb-1.5 flex h-7 shrink-0 items-center gap-1 rounded-[3px] border bg-card px-1.5 shadow-xs focus-within:border-[#2d72d2]">
        <Search size={13} className="shrink-0 text-muted-foreground" />
        <input
          id="sql-files-search"
          className="min-w-0 flex-1 outline-none"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="파일 이름 검색…"
          aria-label="파일 이름 검색"
        />
        {query && (
          <button title="검색 지우기" onClick={() => setQuery("")}>
            <X size={13} />
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto pb-3">
        {code.transformsQuery.error && (
          <ErrorState
            error={code.transformsQuery.error}
            onRetry={code.refresh}
          />
        )}
        <FolderRow
          label="transforms-sql"
          count={transforms.length}
          search={!!q}
        >
          {transforms.map((t) => (
            <button
              key={t.transformId}
              disabled={isBusy}
              aria-label={t.apiName + ".sql"}
              title={t.apiName + " → " + t.outputDatasetRef}
              aria-current={active === t.apiName ? "page" : undefined}
              className={cn(
                "flex h-[25px] w-full items-center gap-1.5 pr-2 pl-9 text-left hover:bg-black/5",
                active === t.apiName &&
                  "bg-[#d6e7f5] font-medium text-[#164478] dark:bg-accent dark:text-foreground",
              )}
              onClick={() => void tabs.open(t.apiName)}
            >
              <FileCode2 size={13} className="shrink-0 text-[#167c80]" />
              <span className="truncate">{t.apiName}.sql</span>
              {t.activeRunId ? (
                <RefreshCw size={11} className="ml-auto animate-spin" />
              ) : t.due ? (
                <span
                  className="ml-auto size-1.5 shrink-0 rounded-full bg-amber-500"
                  title="입력 변경"
                />
              ) : null}
            </button>
          ))}
        </FolderRow>
        {code.datasetsQuery.error && (
          <ErrorState error={code.datasetsQuery.error} onRetry={code.refresh} />
        )}
        <FolderRow label="데이터셋" count={datasets.length} search={!!q}>
          {groupDatasetsByNamespace(datasets).map((g) => (
            <div key={g.namespace} className="pl-4">
              <FolderRow label={g.namespace} search={!!q}>
                {g.datasets.map((d) => (
                  <button
                    type="button"
                    key={d.id}
                    title={datasetRef(d) + " 입력에 추가"}
                    disabled={
                      isBusy || tabs.readonly || !!tabs.current.file?.runId
                    }
                    onClick={() => tabs.addDataset(datasetRef(d))}
                    className="flex h-[24px] w-full items-center gap-1.5 pr-2 pl-9 text-left hover:bg-black/5 disabled:opacity-60"
                  >
                    <Database size={12} className="shrink-0 text-[#5f7688]" />
                    <span className="truncate">{d.name}</span>
                    {Object.values(tabs.current.draft.inputs).includes(
                      datasetRef(d),
                    ) && (
                      <span
                        aria-hidden
                        className="ml-auto text-[10px] text-muted-foreground"
                      >
                        IN
                      </span>
                    )}
                  </button>
                ))}
              </FolderRow>
            </div>
          ))}
        </FolderRow>
        {!loading && !datasets.length && !transforms.length && (
          <p className="p-3 text-muted-foreground">일치하는 항목이 없습니다.</p>
        )}
      </div>
    </div>
  );
}
function FolderRow({
  label,
  count,
  children,
  search,
}: {
  label: string;
  count?: number;
  children: ReactNode;
  search: boolean;
}) {
  const [expanded, setExpanded] = useState(true);
  const open = expanded || search;
  const Icon = open ? FolderOpen : Folder;
  return (
    <>
      <button
        aria-expanded={open}
        onClick={() => setExpanded(!expanded)}
        className="flex h-[26px] w-full items-center gap-1 px-1.5 text-left hover:bg-black/5"
      >
        <ChevronRight
          size={12}
          className={cn("shrink-0", open && "rotate-90")}
        />
        <Icon size={14} className="shrink-0 fill-[#8097a9] text-[#607d92]" />
        <span className="truncate font-medium">{label}</span>
        {count !== undefined && (
          <span className="ml-auto pr-1 font-mono text-[10px] text-muted-foreground">
            {count}
          </span>
        )}
      </button>
      {open && children}
    </>
  );
}
