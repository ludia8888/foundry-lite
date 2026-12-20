import type { GenericObject, ActionBatchPreview } from "@foundry-lite/sdk";
import type { FoundryLiteOntologyObjectView as View } from "@foundry-lite/sdk/react";
import { CheckCircle2, AlertCircle } from "lucide-react";
import { useState } from "react";
import { objectTitle } from "../lib/explorer-model";
import { cn } from "@/lib/utils";

export const targetIssue = (code: string) =>
  code === "CONFLICT"
    ? "버전 변경"
    : code === "NOT_FOUND"
      ? "대상 확인 필요"
      : code === "PERMISSION_DENIED"
        ? "권한 확인 필요"
        : "입력값 또는 실행 조건 확인";

export function GroupTargets({
  view,
  rows,
  plan,
  finished,
  pendingStatus,
}: {
  view: View;
  rows: GenericObject[];
  plan: ActionBatchPreview | null;
  finished: boolean;
  pendingStatus?: string;
}) {
  const [issues, setIssues] = useState(false);
  const [text, setText] = useState("");
  const failures = plan?.targets.filter((row) => !!row.code).length ?? 0;
  const term = text.trim().toLocaleLowerCase();
  const visible = rows
    .map((row, i) => ({
      row,
      code: plan?.targets[i]?.code,
      title: objectTitle(row, view),
    }))
    .filter(({ row, code, title }) => {
      if (issues && failures && !code) return false;
      return (row.objectId + " " + title).toLocaleLowerCase().includes(term);
    });
  return (
    <section aria-label="작업 대상" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h3 className="font-semibold">
          {view.displayName} · {rows.length.toLocaleString("ko-KR")}개
        </h3>
        {failures > 0 && (
          <button
            type="button"
            onClick={() => setIssues((x) => !x)}
            className="rounded-sm border px-2 py-1 text-rose-700 hover:bg-rose-50 aria-pressed:bg-rose-50"
            aria-pressed={issues}
          >
            확인 필요 {failures}개만 보기
          </button>
        )}
        {rows.length > 6 && (
          <input
            aria-label="대상에서 찾기"
            className="h-7 min-w-0 rounded border px-2"
            placeholder="이름 또는 ID"
            value={text}
            onChange={(e) => setText(e.currentTarget.value)}
          />
        )}
      </div>
      <div className="max-h-56 overflow-auto rounded-sm border">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-[#f2f5f8] text-left text-slate-600">
            <tr>
              <th className="px-3 py-1.5">대상</th>
              <th className="px-2">버전</th>
              <th className="px-2">상태</th>
            </tr>
          </thead>
          <tbody>
            {visible.map(({ row, code, title }) => (
              <tr className="border-t" key={row.objectId}>
                <td className="max-w-44 break-all px-3 py-2">
                  <strong className="block font-medium">{title}</strong>
                  {title !== row.objectId && (
                    <span className="font-mono text-[11px] text-slate-500">
                      {row.objectId}
                    </span>
                  )}
                </td>
                <td className="px-2 text-slate-500">
                  v{row.objectVersion}
                  {finished && " → v" + (row.objectVersion + 1)}
                </td>
                <td
                  className={cn(
                    "px-2",
                    code
                      ? "text-rose-700"
                      : plan
                        ? "text-emerald-700"
                        : "text-slate-500",
                  )}
                >
                  <span className="inline-flex items-center gap-1">
                    {plan &&
                      (code ? (
                        <AlertCircle size={13} />
                      ) : (
                        <CheckCircle2 size={13} />
                      ))}
                    {pendingStatus
                      ? pendingStatus
                      : finished
                        ? "적용됨"
                        : code
                          ? targetIssue(code)
                          : plan
                            ? "통과"
                            : "확인 전"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!visible.length && (
          <p className="p-4 text-slate-500">일치하는 대상이 없습니다.</p>
        )}
      </div>
    </section>
  );
}
