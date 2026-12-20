import { useState } from "react";
import { AppWindow, ExternalLink, RefreshCw, Search } from "lucide-react";
import { Link } from "react-router";
import type {
  OntologyUsageDay,
  OntologyResourceUsageResult,
  WorkshopReference,
} from "@foundry-lite/sdk";
import { useFoundryLiteProvidedOntologyResourceInsights } from "@foundry-lite/sdk/react";
import { cn } from "@/lib/utils";

const card = "min-w-0 rounded border bg-card";
export const activitySeries = [
  { key: "actionRuns", label: "액션 실행", color: "#377BD9" },
  { key: "indexRuns", label: "색인 작업", color: "#129C90" },
  { key: "distinctActors", label: "액션 실행자", color: "#DA4F7B" },
] as const;
type Measure = (typeof activitySeries)[number];

function count(value: unknown) {
  return typeof value === "number" ? value.toLocaleString("ko-KR") : "—";
}
function time(value: unknown) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value)))
    return "기록 없음";
  return new Date(value).toLocaleString("ko-KR", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

function Summary({ usage }: { usage: OntologyResourceUsageResult }) {
  const metrics = [
    count(usage.actionRuns.totalRuns),
    count(usage.indexRuns.totalRuns),
    count(usage.actionRuns.distinctActorCount),
  ];
  return (
    <aside className={card + " divide-y text-xs"} aria-label="기간 합계">
      <div className="p-3.5">
        <h3 className="mb-3 font-semibold">일반 정보</h3>
        <div className="flex items-center justify-between">
          온톨로지 상태
          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-800">
            활성
          </span>
        </div>
      </div>
      <div className="space-y-3 p-3.5">
        <h3 className="font-semibold">최근 {usage.windowDays}일 합계</h3>
        {activitySeries.map((s, i) => (
          <div className="flex items-center gap-2" key={s.key}>
            <span
              className="size-2.5 rounded-sm"
              style={{ background: s.color }}
            />
            {s.label}
            <strong className="ml-auto tabular-nums">
              {metrics[i]}
              {i === 2 ? "명" : "회"}
            </strong>
          </div>
        ))}
        <div className="flex items-center gap-2">
          <span className="size-2.5 rounded-sm bg-slate-400" />
          감사 이벤트
          <strong className="ml-auto tabular-nums">
            {count(usage.auditEvents.totalEvents)}건
          </strong>
        </div>
      </div>
      <dl className="space-y-3 p-3.5">
        <div>
          <dt className="mb-1 text-muted-foreground">마지막 액션 실행</dt>
          <dd>{time(usage.actionRuns.lastRunAt)}</dd>
        </div>
        <div>
          <dt className="mb-1 text-muted-foreground">마지막 색인 성공</dt>
          <dd>{time(usage.indexRuns.lastSucceededAt)}</dd>
        </div>
      </dl>
      <p className="p-3.5 text-[11px] leading-4 text-muted-foreground">
        실패한 실행도 포함합니다. 실행자는 선택한 기간에 액션을 실행한 계정을 한
        번씩 셉니다.
      </p>
    </aside>
  );
}

export function ActivityChart({
  title,
  embedded = false,
  rows,
  measures,
  selected,
  onPick,
}: {
  title: string;
  embedded?: boolean;
  rows: OntologyUsageDay[];
  measures: readonly Measure[];
  selected: number;
  onPick: (index: number) => void;
}) {
  const maximum = Math.max(
    ...rows.map((row) => measures.reduce((n, s) => n + row[s.key], 0)),
  );
  const step = Math.max(1, Math.ceil(maximum / 4));
  const marks = maximum <= 1 ? [1, 0] : [4, 3, 2, 1, 0].map((n) => n * step);
  const active = rows[selected];
  if (!active) return null;
  const describe = (row: OntologyUsageDay) =>
    measures
      .map(
        (s) =>
          s.label +
          " " +
          row[s.key] +
          (s.key === "distinctActors" ? "명" : "회"),
      )
      .join(" · ");
  return (
    <section
      className={cn(!embedded && card, "p-3 text-xs")}
      aria-label={title}
    >
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{title}</h3>
        <div className="flex items-center gap-3">
          {measures.map((s) => (
            <span key={s.key} className="flex items-center gap-1 text-[11px]">
              <span
                className="size-2.5 rounded-sm"
                style={{ background: s.color }}
              />
              {s.label}
            </span>
          ))}
        </div>
      </header>
      <div className="relative ml-7 h-28">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 flex flex-col justify-between"
        >
          {marks.map((n) => (
            <div key={n} className="relative border-t border-slate-200">
              <span className="absolute -left-9 w-8 -translate-y-1/2 text-right text-[10px] text-slate-500">
                {count(n)}
              </span>
            </div>
          ))}
        </div>
        <div className="absolute inset-0 flex">
          {rows.map((row, i) => (
            <button
              type="button"
              key={row.day}
              aria-label={row.day + " · " + describe(row)}
              title={row.day + " · " + describe(row)}
              aria-pressed={selected === i}
              tabIndex={selected === i ? 0 : -1}
              className={cn(
                "relative flex h-full min-w-0 flex-1 flex-col-reverse items-center hover:bg-blue-50 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-primary",
                selected === i && "bg-blue-50/80",
              )}
              onClick={() => onPick(i)}
              onFocus={() => onPick(i)}
              onKeyDown={(e) => {
                const j =
                  e.key === "ArrowRight"
                    ? i + 1
                    : e.key === "ArrowLeft"
                      ? i - 1
                      : e.key === "Home"
                        ? 0
                        : e.key === "End"
                          ? rows.length - 1
                          : null;
                if (j === null) return;
                e.preventDefault();
                e.currentTarget.parentElement
                  ?.querySelectorAll("button")
                  [j]?.focus();
              }}
            >
              {measures.map((s) => (
                <span
                  key={s.key}
                  className="w-[72%] max-w-9"
                  style={{
                    height: (row[s.key] / marks[0]) * 100 + "%",
                    background: s.color,
                  }}
                />
              ))}
            </button>
          ))}
        </div>
        {!maximum && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-[11px] text-muted-foreground">
            이 기간에 기록이 없습니다.
          </div>
        )}
      </div>
      <div className="ml-7 mt-1 flex justify-between text-[10px] tabular-nums text-muted-foreground">
        {[0, Math.floor(rows.length / 2), rows.length - 1].map((i) => (
          <span key={i}>{rows[i].day.slice(5).replace("-", "/")}</span>
        ))}
      </div>
      <div
        aria-live="polite"
        className="mt-1.5 flex flex-wrap gap-x-2 text-[11px] tabular-nums"
      >
        <strong>{active.day}</strong>
        <span>{describe(active)}</span>
      </div>
    </section>
  );
}

export function useActivityCursor(rows: OntologyUsageDay[]) {
  const [chosen, pick] = useState<string | null>(null);
  const index = rows.findIndex((d) => d.day === chosen);
  const recent = rows
    .map((d) => d.indexRuns + d.actionRuns > 0)
    .lastIndexOf(true);
  const selected = index >= 0 ? index : recent >= 0 ? recent : rows.length - 1;
  return { rows, selected, onPick: (i: number) => pick(rows[i].day) };
}

function Charts({ usage }: { usage: OntologyResourceUsageResult }) {
  const rows = usage.daily ?? [];
  const chart = useActivityCursor(rows);
  return (
    <div className="grid min-w-0 gap-3 xl:grid-cols-[minmax(0,1fr)_224px]">
      <div className="min-w-0 space-y-3">
        {!rows.length ? (
          <p className={card + " p-4 text-xs"}>
            일별 기록을 제공하지 않는 버전입니다.
          </p>
        ) : (
          <>
            <ActivityChart
              {...chart}
              title="기간별 실행 횟수"
              measures={activitySeries.slice(0, 2)}
            />
            <ActivityChart
              {...chart}
              title="일별 실행자 수"
              measures={activitySeries.slice(2)}
            />
          </>
        )}
      </div>
      <Summary usage={usage} />
    </div>
  );
}

function WorkshopLinks({ modules }: { modules: WorkshopReference[] }) {
  const [q, filter] = useState("");
  const [actions, onlyActions] = useState(false);
  const visible = modules.filter(
    (m) =>
      (!actions || m.actionWidgetCount > 0) &&
      [m.displayName, m.sourceRef].some((n) =>
        n.toLowerCase().includes(q.trim().toLowerCase()),
      ),
  );
  return (
    <section className={card + " text-xs"} aria-label="연결된 Workshop 앱">
      <header className="flex flex-wrap items-center gap-2 border-b p-3">
        <h3 className="mr-auto font-semibold">
          연결된 Workshop 앱 ({modules.length})
        </h3>
        <label className="flex items-center gap-1 px-1">
          <input
            type="checkbox"
            checked={actions}
            onChange={(e) => onlyActions(e.target.checked)}
          />
          작업 버튼·입력 폼 포함
        </label>
        <label className="flex min-w-0 items-center gap-1.5 rounded-sm border bg-background px-2">
          <Search size={13} />
          <input
            type="search"
            aria-label="연결된 앱 검색"
            value={q}
            onChange={(e) => filter(e.target.value)}
            className="h-7 min-w-0 bg-transparent"
            placeholder="앱 이름 검색"
          />
        </label>
      </header>
      <p className="px-3 py-2 text-[11px] leading-4 text-muted-foreground">
        현재 열 수 있는 게시 버전에서 이 객체를 사용하는 위젯 수입니다. 위
        기간과 관계없이 표시합니다.
      </p>
      <div className="max-h-72 divide-y overflow-y-auto">
        {visible.map((m) => (
          <Link
            key={m.sourceRef}
            to={m.path}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 border-t-0 px-3 py-2.5 hover:bg-blue-50/60"
          >
            <AppWindow size={16} className="shrink-0 text-blue-600" />
            <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <strong className="break-all font-medium text-primary">
                {m.displayName}
              </strong>
              <span className="text-[11px] tabular-nums text-muted-foreground">
                v{m.publishedVersion} · 위젯 {m.widgetCount}개 · 작업{" "}
                {m.actionWidgetCount}개
              </span>
            </span>
            <ExternalLink
              size={12}
              className="shrink-0 text-muted-foreground"
            />
          </Link>
        ))}
        {!visible.length && (
          <p className="p-4 text-center text-muted-foreground">
            {modules.length
              ? "조건에 맞는 앱이 없습니다."
              : "연결된 게시 앱이 없습니다."}
          </p>
        )}
      </div>
    </section>
  );
}

export function ObjectUsage({ apiName }: { apiName: string }) {
  const [days, setDays] = useState(30);
  const data = useFoundryLiteProvidedOntologyResourceInsights(
    "object_type",
    apiName,
    { windowDays: days },
  );
  const usage =
    data.usage?.apiName === apiName && data.usage.windowDays === days
      ? data.usage
      : null;
  const modules =
    data.dependents?.apiName === apiName
      ? data.dependents.workshopModules
      : null;
  const busy = data.isLoading || data.isRefreshing;
  return (
    <section aria-label="객체 사용량" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <h2 className="mr-auto font-semibold">사용량 · 최근 {days}일</h2>
        <div className="inline-flex divide-x rounded border bg-card">
          {[7, 30, 90].map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={days === n}
              className={cn(
                "px-2.5 py-1.5",
                days === n && "bg-blue-50 font-semibold text-primary",
              )}
              onClick={() => setDays(n)}
            >
              {n}일
            </button>
          ))}
        </div>
        <button
          type="button"
          className="rounded border bg-card p-1.5 hover:bg-muted"
          disabled={busy}
          aria-label="사용량 새로고침"
          onClick={() => void data.reload()}
        >
          <RefreshCw size={13} className={busy ? "animate-spin" : ""} />
        </button>
      </div>
      {data.usageQuery.error ? (
        <p role="alert" className={card + " p-3 text-xs"}>
          실행 기록을 불러오지 못했습니다. 사용량을 새로고침하세요.
        </p>
      ) : usage ? (
        <Charts usage={usage} />
      ) : (
        <p role="status" className="p-3 text-xs">
          실행 기록을 불러오는 중…
        </p>
      )}
      {data.dependentsQuery.error ? (
        <p role="alert" className={card + " p-3 text-xs"}>
          연결된 앱을 읽을 수 없습니다. 권한을 확인한 뒤 새로고침하세요.
        </p>
      ) : (
        modules && <WorkshopLinks modules={modules} />
      )}
    </section>
  );
}
