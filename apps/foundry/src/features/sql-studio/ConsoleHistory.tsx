import { useState } from "react";
import {
  Copy,
  Check,
  RotateCcw,
  History,
  ArrowUpLeft,
  Trash2,
} from "lucide-react";
import type { SqlDraft } from "./sql-model";
import { cn } from "@/lib/utils";

export type ConsoleEntry = {
  sql: string;
  limit: number;
  at: number;
  rowCount: number | null;
  durationMs: number;
};
export type ConsolePreview = {
  draft: SqlDraft;
  change: (update: Partial<SqlDraft>) => void;
  reset: () => void;
  history: ConsoleEntry[];
  append: (entry: ConsoleEntry) => void;
  clear: () => void;
};
type Props = {
  preview: ConsolePreview;
  showing: boolean;
  setShowing: (shown: boolean) => void;
  busy: boolean;
};

export function ConsoleTools({ preview, showing, setShowing, busy }: Props) {
  const [copy, setCopy] = useState<{ sql: string; ok: boolean } | null>(null);
  const [prior, setPrior] = useState<SqlDraft | null>(null);
  const draft = preview.draft;
  const copied = copy?.sql === draft.sql ? copy.ok : null;
  async function copySql() {
    try {
      await navigator.clipboard.writeText(draft.sql);
      setCopy({ sql: draft.sql, ok: true });
    } catch {
      setCopy({ sql: draft.sql, ok: false });
    }
  }
  return (
    <>
      <div
        className="mr-auto flex h-full shrink-0 gap-3 px-1 text-xs"
        aria-label="SQL 미리보기 전환"
      >
        {["코드", "실행 기록"].map((title, i) => (
          <button
            key={title}
            className={cn(
              "inline-flex items-center gap-1 border-b-2 border-transparent text-slate-600 hover:text-blue-700",
              showing === (i === 1) &&
                "border-b-[#2d72d2] font-semibold text-[#215db0]",
            )}
            aria-pressed={showing === (i === 1)}
            onClick={() => setShowing(i === 1)}
          >
            {title}
            {i === 1 && preview.history.length > 0 && (
              <span
                className="rounded bg-slate-100 px-1 text-[10px] text-slate-600"
                aria-hidden
              >
                {preview.history.length}
              </span>
            )}
          </button>
        ))}
      </div>
      {showing ? (
        <button
          disabled={!preview.history.length || busy}
          className="ide-action"
          onClick={preview.clear}
        >
          <Trash2 size={12} />
          기록 지우기
        </button>
      ) : (
        <>
          {prior && draft.sql !== prior.sql && (
            <button
              onClick={() => {
                preview.change(prior);
                setPrior(null);
              }}
              disabled={busy}
              className="ide-icon"
              aria-label="초기화 되돌리기"
              title="초기화 되돌리기"
            >
              <History size={13} />
            </button>
          )}
          <button
            className="ide-action"
            disabled={busy}
            aria-label="SQL 초기화"
            title="기본 조회로 초기화"
            onClick={() => {
              setPrior(draft);
              preview.reset();
              setCopy(null);
            }}
          >
            <RotateCcw size={13} />
            <span className="hidden xl:inline">초기화</span>
          </button>
          <button
            className="ide-action"
            aria-label="SQL 복사"
            title="편집기 내용 복사"
            disabled={!draft.sql.trim()}
            onClick={() => void copySql()}
          >
            {copied ? (
              <Check size={13} className="text-emerald-700" />
            ) : (
              <Copy size={13} />
            )}
            <span className="hidden xl:inline">복사</span>
          </button>
          {copied !== null && (
            <span
              role="status"
              className={cn(
                "text-[11px]",
                copied ? "sr-only" : "text-rose-700",
              )}
            >
              {copied ? "SQL을 복사했습니다." : "복사 권한 확인"}
            </span>
          )}
        </>
      )}
    </>
  );
}

export function ConsoleHistory({
  preview,
  setShowing,
  busy,
}: Omit<Props, "showing">) {
  return (
    <section
      className="min-h-0 flex-1 overflow-auto"
      aria-label="이 탐색의 SQL 실행 기록"
    >
      <p className="sticky top-0 z-10 border-b bg-slate-50 px-3 py-1.5 text-[11px] text-slate-600">
        현재 탐색의 최근 25개 문장 · 탭을 닫으면 기록이 사라집니다.
      </p>
      {!preview.history.length && (
        <div className="p-5 text-center text-xs text-slate-500">
          실행한 문장이 없습니다.
        </div>
      )}
      {preview.history.map((row, i) => (
        <button
          key={row.at + "-" + i}
          disabled={busy}
          className="flex w-full items-center gap-2 border-b px-3 py-2 text-left hover:bg-blue-50 disabled:opacity-60"
          onClick={() => {
            preview.change({ sql: row.sql, limit: row.limit });
            setShowing(false);
          }}
          aria-label={"기록 " + (i + 1) + " 불러오기"}
          title="코드만 불러오기"
        >
          <div className="min-w-0 flex-1">
            <div className="flex gap-2 text-[11px] text-slate-600">
              <span
                className={
                  row.rowCount === null ? "text-rose-700" : "text-emerald-700"
                }
              >
                {row.rowCount === null
                  ? "실행 실패"
                  : row.rowCount.toLocaleString("ko-KR") + "행"}
              </span>
              <span>{new Date(row.at).toLocaleTimeString("ko-KR")}</span>
              <span>{row.durationMs.toLocaleString("ko-KR")}ms</span>
            </div>
            <code className="mt-1 block truncate text-xs">{row.sql}</code>
          </div>
          <ArrowUpLeft size={14} className="shrink-0 text-blue-700" />
        </button>
      ))}
    </section>
  );
}
