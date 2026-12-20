import { useState } from "react";
import {
  Box,
  ArrowUpRight,
  KeyRound,
  Link2,
  MousePointer2,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";
import { Link } from "react-router";
import type { SqlObjectCatalog, SqlObjectTable } from "@foundry-lite/sdk";
import { cn } from "@/lib/utils";
import { ErrorState } from "@/components/shared/ErrorState";
import {
  joinedScratch,
  objectScratch,
  quoted,
  suggestedJoins,
  objectTable,
} from "./object-sql-model";
import type { SqlDraft } from "./sql-model";

export function ObjectBrowser({
  data,
  error,
  loading,
  reload,
  current,
  select,
  insert,
  open,
  readOnly,
}: {
  data?: SqlObjectCatalog;
  error: unknown;
  loading: boolean;
  reload: () => void;
  current?: SqlObjectTable;
  select: (rid: string) => void;
  insert: (name: string) => void;
  open: (source: string, draft: SqlDraft) => void;
  readOnly: boolean;
}) {
  const [search, find] = useState("");
  const phrase = search.trim().toLowerCase();
  const matches =
    data?.tables.filter((t) =>
      [t.displayName, t.apiName, t.rid, ...Object.keys(t.columns)].some((v) =>
        v.toLowerCase().includes(phrase),
      ),
    ) ?? [];
  return (
    <section
      className="flex h-full min-h-0 flex-col"
      aria-label="SQL 객체 탐색기"
    >
      <div className="flex h-9 shrink-0 items-center gap-2 border-b px-3 font-semibold">
        <Box size={14} className="text-primary" />
        데이터 소스
        <span className="rounded-sm bg-primary/10 px-2 py-0.5 text-[11px] text-primary">
          온톨로지
        </span>
        <button
          className="ide-icon ml-auto"
          title="객체 목록 새로고침"
          onClick={reload}
        >
          <RefreshCw size={13} />
        </button>
      </div>
      <label className="mx-2 mt-2 flex h-7 shrink-0 items-center gap-1.5 rounded-sm border px-2 text-muted-foreground focus-within:border-primary">
        <Search size={13} />
        <input
          aria-label="SQL 객체 검색"
          className="min-w-0 flex-1 text-foreground outline-none"
          placeholder="객체, 속성, RID 검색…"
          value={search}
          onChange={(e) => find(e.target.value)}
        />
      </label>
      <div className="min-h-16 flex-1 overflow-auto p-1">
        {error ? (
          <ErrorState error={error} onRetry={reload} />
        ) : loading ? (
          <p className="p-2">객체 불러오는 중…</p>
        ) : matches.length === 0 ? (
          <p className="p-2 text-muted-foreground">표시할 객체가 없습니다.</p>
        ) : null}
        {(["object", "relation"] as const).map((kind) => {
          const items = matches.filter((t) => t.kind === kind);
          if (!items.length) return null;
          const Icon = kind === "object" ? Box : Link2;
          return (
            <div key={kind}>
              <div className="px-2 pt-2 pb-1 text-[11px] font-medium text-muted-foreground">
                {kind === "object" ? "객체 유형" : "다대다 연결표"} ·{" "}
                {items.length}
              </div>
              {items.map((t) => (
                <div
                  key={t.rid}
                  className={cn(
                    "flex h-8 items-center gap-0.5 rounded-sm pr-1 hover:bg-muted",
                    current?.rid === t.rid && "bg-primary/10 text-primary",
                  )}
                >
                  <button
                    className="flex min-w-0 flex-1 items-center gap-1.5 px-2 text-left"
                    aria-pressed={current?.rid === t.rid}
                    title={t.displayName + " · " + t.rid}
                    onClick={() => select(t.rid)}
                  >
                    <Icon size={13} className="shrink-0" />
                    <span className="truncate">{t.apiName}</span>
                  </button>
                  <button
                    className="ide-icon"
                    title={t.apiName + " 참조 삽입"}
                    disabled={readOnly}
                    onClick={() => insert(quoted(t.rid))}
                  >
                    <MousePointer2 size={13} />
                  </button>
                  <button
                    className="ide-icon"
                    title={t.apiName + " 새 쿼리"}
                    onClick={() => open(t.rid, objectScratch(t.rid))}
                  >
                    <Plus size={14} />
                  </button>
                </div>
              ))}
            </div>
          );
        })}
      </div>
      {current && data && (
        <div className="max-h-[62%] min-h-20 shrink overflow-auto border-t px-2.5 py-2">
          <div className="flex items-center justify-between gap-1">
            <strong className="truncate">{current.displayName}</strong>
            {current.kind === "object" && (
              <Link
                className="ide-icon"
                title="Object Explorer에서 열기"
                to={
                  "/objects?objectType=" + encodeURIComponent(current.apiName)
                }
              >
                <ArrowUpRight size={14} />
              </Link>
            )}
          </div>
          <div
            className="mb-1 truncate text-[10px] text-muted-foreground"
            title={current.rid}
          >
            {current.rid}
          </div>
          {suggestedJoins(data, current).map(({ target, link, reverse }) => (
            <button
              className="mb-1 flex w-full items-center gap-1.5 rounded-sm bg-primary/10 px-2 py-1.5 text-primary hover:bg-primary/15"
              key={JSON.stringify(link)}
              onClick={() =>
                open(current.rid, joinedScratch(current, target, link, reverse))
              }
              title={
                link.linkName + " · " + link.leftKey + " = " + link.rightKey
              }
            >
              <Link2 size={14} />
              <span className="truncate">{target.apiName} 조인 쿼리 열기</span>
            </button>
          ))}
          {Object.entries(current.columns).map(([key, type]) => (
            <button
              disabled={readOnly}
              className="flex h-6 w-full items-center gap-1 px-1 text-[11px] hover:bg-muted"
              key={key}
              title={key + " 속성 삽입"}
              onClick={() => insert(quoted(key))}
            >
              <span className="truncate font-mono">{key}</span>
              {key === current.primaryKey && (
                <KeyRound className="text-amber-600" size={11} />
              )}
              <span className="ml-auto text-muted-foreground">{type}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export function ObjectInput({
  catalog,
  refName,
  version,
  rows,
}: {
  catalog?: SqlObjectCatalog;
  refName: string;
  version: string;
  rows: number;
}) {
  const source = objectTable(catalog?.tables ?? [], refName);
  const caption = (
    <>
      <Box size={12} />
      <span>{source?.apiName ?? refName}</span>
      <span>{rows.toLocaleString()}행</span>
      <span>온톨로지 {version.slice(-8)}</span>
    </>
  );
  const css = "inline-flex items-center gap-1";
  return source?.kind === "object" ? (
    <Link
      className={css + " hover:text-primary"}
      title={source.rid}
      to={"/objects?objectType=" + encodeURIComponent(source.apiName)}
    >
      {caption}
      <ArrowUpRight size={11} />
    </Link>
  ) : (
    <span className={css}>{caption}</span>
  );
}
