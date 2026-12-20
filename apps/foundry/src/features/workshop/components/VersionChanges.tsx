import type { WorkshopModule, WorkshopVersionInfo } from "@foundry-lite/sdk";
import {
  ArrowLeftRight,
  Braces,
  Move,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { lineChanges } from "@/features/code/line-changes";
import { cn } from "@/lib/utils";

import type { WorkshopEditor } from "../lib/use-workshop-module";
import {
  changeLabels,
  layoutChanges,
  changedSettings,
  settingSummary,
  type LayoutChange,
} from "../lib/version-changes";

type Props = {
  editor: WorkshopEditor;
  versions: WorkshopVersionInfo[];
  start: number;
  end: number;
  conflict?: boolean;
};
const symbols = {
  added: [Plus, "bg-emerald-50 text-emerald-800"],
  removed: [Trash2, "bg-red-50 text-red-800"],
  moved: [Move, "bg-blue-50 text-blue-800"],
  changed: [Pencil, "bg-amber-50 text-amber-800"],
} as const;
type Snapshot = { label: string; definition: Record<string, unknown> };
type Pair = { first: Snapshot; last: Snapshot; id: string };

export function VersionChanges({
  editor,
  versions,
  start,
  end,
  conflict = false,
}: Props) {
  const [from, setFrom] = useState(start),
    [to, setTo] = useState(end);
  const [pair, setPair] = useState<Pair | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const { readVersion, definition, sourceRef, record } = editor;
  const id = [sourceRef, from, to, attempt, record?.revision].join("/");
  useEffect(() => {
    let active = true;
    setFailed(false);
    setPair(null);
    const read = async (value: number): Promise<Snapshot> => {
      if (value === 0) return { label: "내 편집본", definition };
      const data: WorkshopModule = await readVersion(
        value < 0 ? {} : { version: value },
      );
      if (!data.definition) throw new Error("버전을 열 수 없습니다.");
      return { label: "v" + data.selectedVersion, definition: data.definition };
    };
    void Promise.all([read(from), read(to)])
      .then(([first, last]) => {
        if (active) setPair({ first, last, id });
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [readVersion, definition, from, to, id]);
  const picker = (value: number, change: (n: number) => void, name: string) => (
    <label className="min-w-0 flex-1 text-xs text-slate-600">
      {name}
      <select
        className="mt-1 h-8 w-full truncate rounded border bg-white px-2 text-[13px] text-slate-900"
        value={value}
        onChange={(e) => change(Number(e.target.value))}
      >
        <option value={0}>내 편집본</option>
        {versions.map((v) => (
          <option key={v.version} value={v.version}>
            v{v.version}
            {v.version === record?.publishedVersion ? " · 게시됨" : ""}
            {v.description ? " · " + v.description.slice(0, 60) : ""}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="space-y-4">
      {conflict ? (
        <p className="rounded border border-amber-200 bg-amber-50 p-3 text-[13px]">
          다른 편집자가 먼저 저장했습니다. 왼쪽은 서버의 최신 버전이고 오른쪽은
          현재 편집본입니다. 창을 닫으면 내 편집본이 유지됩니다.
        </p>
      ) : (
        <div className="flex items-end gap-2">
          {picker(from, setFrom, "기준 버전")}
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="비교 방향 바꾸기"
            onClick={() => {
              setFrom(to);
              setTo(from);
            }}
          >
            <ArrowLeftRight />
          </Button>
          {picker(to, setTo, "비교 버전")}
        </div>
      )}
      {failed ? (
        <div role="alert" className="flex items-center gap-3 text-sm">
          버전을 불러오지 못했습니다.
          <Button
            size="sm"
            variant="outline"
            onClick={() => setAttempt(attempt + 1)}
          >
            다시 시도
          </Button>
        </div>
      ) : pair?.id === id ? (
        <Compare key={id} pair={pair} />
      ) : (
        <p role="status" className="p-4 text-center text-sm">
          변경 내역을 확인하고 있습니다.
        </p>
      )}
    </div>
  );
}

function Compare({ pair }: { pair: Pair }) {
  const changes = useMemo(
    () => layoutChanges(pair.first.definition, pair.last.definition),
    [pair],
  );
  const [key, setKey] = useState<string>("");
  const current = changes.find((change) => change.key === key) ?? changes[0];
  if (!current)
    return (
      <p
        role="status"
        className="rounded border bg-white p-5 text-center text-sm"
      >
        화면 구성에 차이가 없습니다.
      </p>
    );
  return (
    <div className="grid min-w-0 divide-y overflow-hidden rounded border bg-white md:grid-cols-[15rem_minmax(0,1fr)] md:divide-x md:divide-y-0">
      <aside
        aria-label="변경 항목"
        className="max-h-48 min-w-0 space-y-1 overflow-y-auto p-2 md:max-h-[47vh]"
      >
        <h3 className="mb-2 px-2 pt-1 text-xs font-semibold">
          변경 항목 {changes.length}개
        </h3>
        {changes.map((change) => (
          <button
            key={change.key}
            aria-pressed={current === change}
            className={cn(
              "flex w-full min-w-0 items-center gap-1 rounded px-2 py-1.5 text-left text-xs",
              current === change
                ? "bg-[#e7eff9] text-[#174f98]"
                : "hover:bg-slate-50",
            )}
            onClick={() => setKey(change.key)}
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[10px] text-slate-500">
                {change.group} ·{" "}
                {(change.after ?? change.before)?.path
                  .slice(0, -1)
                  .join(" › ") || "앱"}
              </span>
              <span className="block truncate font-medium">{change.label}</span>
            </span>
            {change.kinds.map((kind) => {
              const [Icon, style] = symbols[kind];
              return (
                <span
                  key={kind}
                  title={changeLabels[kind]}
                  className={cn(
                    "inline-flex items-center gap-0.5 rounded p-1 text-[11px]",
                    style,
                  )}
                >
                  <Icon className="size-3" />
                  {changeLabels[kind]}
                </span>
              );
            })}
          </button>
        ))}
      </aside>
      <div className="min-w-0 text-xs">
        <h3 className="flex items-center gap-2 border-b p-3 font-medium">
          <Braces className="size-4 shrink-0" />
          <span className="truncate">
            {current.group} · {current.label}
          </span>
        </h3>
        {settingSummary(current).map(({ label, from, to }) => (
          <div
            key={label}
            className="grid grid-cols-[5rem_minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-b px-3 py-2 [overflow-wrap:anywhere]"
          >
            <span className="text-slate-600">{label}</span>
            <span className="line-clamp-3 text-red-800" title={from}>
              {from}
            </span>
            <span aria-label="변경 후">→</span>
            <span
              className="line-clamp-3 font-medium text-emerald-800"
              title={to}
            >
              {to}
            </span>
          </div>
        ))}
        <JsonDiff
          key={current.key}
          change={current}
          from={pair.first.label}
          to={pair.last.label}
        />
      </div>
    </div>
  );
}

function JsonDiff({
  change,
  from,
  to,
}: {
  change: LayoutChange;
  from: string;
  to: string;
}) {
  const [limit, setLimit] = useState(250);
  const lines = useMemo(() => {
    const json = (item: LayoutChange["before"]) => {
      if (!item) return "";
      return changedSettings(change, item);
    };
    return lineChanges(json(change.before), json(change.after));
  }, [change]);
  return (
    <div className="max-h-[40vh] overflow-auto">
      <table
        aria-label="설정 변경 전후"
        className="w-full border-collapse text-left font-mono text-[11px]"
      >
        <thead className="sticky top-0 bg-slate-50 text-slate-600">
          <tr>
            <th className="w-10 whitespace-nowrap border-r px-1 py-2 text-right font-medium">
              {from}
            </th>
            <th className="w-10 whitespace-nowrap border-r px-1 text-right font-medium">
              {to}
            </th>
            <th className="px-2 font-medium">변경된 설정</th>
          </tr>
        </thead>
        <tbody>
          {lines.slice(0, limit).map((line, index) => (
            <tr
              key={index}
              className={
                line.left === undefined
                  ? "bg-emerald-50"
                  : line.right === undefined
                    ? "bg-red-50"
                    : ""
              }
            >
              <td className="border-r px-1 text-right text-slate-500">
                {line.left}
              </td>
              <td className="border-r px-1 text-right text-slate-500">
                {line.right}
              </td>
              <td className="whitespace-pre px-2 py-0.5">
                <span className="text-slate-600">
                  {!line.left ? "+" : !line.right ? "−" : " "}{" "}
                </span>
                {line.text}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {lines.length > limit ? (
        <Button size="sm" variant="ghost" onClick={() => setLimit(limit + 250)}>
          다음 줄 더 보기
        </Button>
      ) : null}
    </div>
  );
}
