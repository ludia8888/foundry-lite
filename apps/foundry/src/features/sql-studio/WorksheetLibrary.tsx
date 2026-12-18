import {
  Folder,
  FileCode2,
  LockKeyhole,
  RefreshCw,
  Search,
} from "lucide-react";
import { useState } from "react";
import type { SqlWorksheetSummary } from "@foundry-lite/sdk";
import { cn } from "@/lib/utils";

type Props = {
  items: SqlWorksheetSummary[];
  hasMore: boolean;
  loading: boolean;
  error: boolean;
  reload: () => void;
  active?: string;
  onOpen: (id: string) => void;
};

export function WorksheetLibrary({
  items,
  hasMore,
  error,
  reload,
  loading,
  active,
  onOpen,
}: Props) {
  const [search, find] = useState("");
  const [scope, select] = useState("전체");
  const visible = items.filter(
    (sheet) =>
      sheet.name
        .toLocaleLowerCase()
        .includes(search.trim().toLocaleLowerCase()) &&
      (scope === "전체" || (scope === "프로젝트") === !!sheet.projectId),
  );
  return (
    <section
      className="flex h-full min-h-0 flex-col"
      aria-label="저장된 워크시트"
    >
      <div className="flex shrink-0 items-center justify-between px-2 pt-1.5 pb-1">
        <h2 className="flex items-center gap-1.5 font-semibold">
          <FileCode2 size={14} className="text-primary" />
          워크시트
        </h2>
        <button
          className="ide-icon"
          title="워크시트 목록 새로고침"
          onClick={reload}
          disabled={loading}
        >
          <RefreshCw size={13} className={cn(loading && "animate-spin")} />
        </button>
      </div>
      <label className="mx-2 flex h-7 shrink-0 items-center gap-1.5 rounded-sm border bg-card px-1.5 focus-within:border-primary">
        <Search className="shrink-0 text-muted-foreground" size={13} />
        <input
          type="search"
          aria-label="워크시트 검색"
          className="min-w-0 flex-1 bg-transparent text-xs outline-none"
          value={search}
          placeholder="워크시트 검색"
          onChange={(e) => find(e.target.value)}
        />
      </label>
      <div className="flex flex-wrap items-center gap-1 px-2 py-1.5">
        {["전체", "개인", "프로젝트"].map((kind) => (
          <button
            key={kind}
            aria-pressed={scope === kind}
            className={cn(
              "rounded-sm px-2 py-1 text-[11px] hover:bg-muted",
              scope === kind
                ? "bg-primary/10 font-medium text-primary"
                : "text-muted-foreground",
            )}
            onClick={() => select(kind)}
          >
            {kind}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1">
        {error ? (
          <p className="p-2 text-muted-foreground">
            워크시트 목록을 불러올 수 없습니다.{" "}
            <button className="text-primary" onClick={reload}>
              다시 시도
            </button>
          </p>
        ) : visible.length ? (
          visible.map((sheet) => {
            const Icon = sheet.projectId ? Folder : LockKeyhole;
            return (
              <button
                key={sheet.id}
                className={cn(
                  "flex w-full items-start gap-2 rounded-sm px-2 py-2 text-left hover:bg-muted",
                  sheet.id === active && "bg-primary/10 text-primary",
                )}
                onClick={() => onOpen(sheet.id)}
                aria-label={sheet.name + " 열기"}
                aria-current={sheet.id === active ? "page" : undefined}
                title={sheet.name}
              >
                <Icon
                  size={14}
                  className={cn(
                    "mt-0.5 shrink-0",
                    sheet.projectId ? "text-amber-600" : "text-slate-500",
                  )}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {sheet.name}
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    {sheet.projectId ? "프로젝트" : "개인"} · v{sheet.head} ·{" "}
                    {new Date(sheet.updatedAt).toLocaleDateString("ko-KR")}
                    {sheet.canEdit ? "" : " · 읽기 전용"}
                  </span>
                </span>
              </button>
            );
          })
        ) : (
          <p className="p-3 text-xs leading-5 text-muted-foreground">
            {loading
              ? "불러오는 중…"
              : search || items.length
                ? "조건에 맞는 워크시트가 없습니다."
                : "저장한 워크시트가 없습니다. 스크래치패드에서 작성한 쿼리를 저장해 보세요."}
          </p>
        )}
        {hasMore && (
          <p className="p-2 text-[11px] text-muted-foreground">
            최근 200개를 표시합니다.
          </p>
        )}
      </div>
    </section>
  );
}
