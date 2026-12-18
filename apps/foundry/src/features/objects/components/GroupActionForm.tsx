import type { GenericObject } from "@foundry-lite/sdk";
import type {
  FoundryLiteOntologyObjectView as View,
  FoundryLiteOntologyActionView as Action,
} from "@foundry-lite/sdk/react";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useGroupAction } from "../hooks/use-group-action";
import { describeAction, resultLabel } from "../lib/action-selection";
import { ActionParameterInput } from "./ActionParameterInput";
import { ActionRowsTable, ActionInputMode } from "./ActionRowsTable";
import { GroupTargets } from "./GroupTargets";

type Props = {
  action: Action;
  version?: string;
  view: View;
  rows: GenericObject[];
  selected: boolean;
  label?: string;
  allowRowInputs?: boolean;
  inline?: {
    layout: "form" | "table";
    canSwitch: boolean;
    allowCsv: boolean;
    isStale: boolean;
    objectName: string;
    propertyName: (key: string) => string;
    pin: () => void;
  };
  close: (refresh: boolean, applied: boolean) => void;
};

export function GroupActionForm({
  action,
  version,
  view,
  rows,
  selected,
  label: displayName,
  allowRowInputs = false,
  inline,
  close,
}: Props) {
  const state = useGroupAction(
    action,
    view,
    rows,
    version,
    inline?.layout === "table" && allowRowInputs,
    inline?.pin,
  );
  const { form, plan, finished, busy, receipt, failure } = state;
  const label = resultLabel(rows.length, selected);
  const table = state.table;
  const conflict = failure?.status === 409 || receipt?.status === "conflict";
  const pendingStatus =
    !state.submitted || finished
      ? undefined
      : state.saving
        ? "적용 중"
        : conflict
          ? "충돌로 미적용"
          : failure?.status === 403
            ? "권한 확인 필요"
            : "결과 확인 필요";
  const locked = busy || state.submitted;
  const supportsTable =
    allowRowInputs &&
    inline?.canSwitch !== false &&
    rows.length <= 500 &&
    form.parameterFields.some((field) => field.isEditable && field.isVisible);
  const blocked =
    state.changed ||
    !!plan?.targets.some(
      (row) => row.code === "CONFLICT" || row.code === "NOT_FOUND",
    );
  const needsRefresh =
    !!(state.submitted && !state.retry && !state.finished && !busy) || blocked;
  const cancel = () => {
    if (!busy) close(!!state.submitted || blocked, finished);
  };
  let warning: string | null = null;
  if (state.reviewError)
    warning =
      state.reviewError.status === 403
        ? "대상이나 작업에 대한 권한을 확인하세요."
        : "대상과 입력 조건을 확인하지 못했습니다. 다시 시도하세요.";
  else if (state.changed)
    warning =
      "작업 설정이 바뀌었습니다. 새로고침한 뒤 입력과 대상을 다시 확인하세요.";
  else if (plan && !state.valid)
    warning = blocked
      ? "버전이나 열람 범위가 바뀌었습니다. 최신 결과에서 다시 선택하세요."
      : "확인이 필요한 항목이 있습니다. 모든 항목이 통과해야 함께 적용할 수 있습니다.";
  else if (state.retry)
    warning =
      "처리 결과가 도착하지 않았습니다. 같은 요청으로 처리 여부를 다시 확인하세요.";
  else if (conflict)
    warning =
      "검토한 대상이나 작업이 변경되어 적용하지 않았습니다. 새로고침한 뒤 다시 확인하세요.";
  else if (failure?.status === 403)
    warning = "대상이나 작업을 볼 수 없습니다. 현재 권한을 확인하세요.";
  else if (needsRefresh)
    warning =
      "일괄 처리 결과를 확인하지 못했습니다. 최신 데이터와 실행 기록을 확인하세요.";

  const description = table.active
    ? "각 대상에 입력한 값을 한 번에 적용합니다."
    : describeAction(action);
  if (inline?.isStale && !finished) {
    return (
      <div className="space-y-2 p-3 text-xs">
        <div
          role="alert"
          className="rounded border border-amber-200 bg-amber-50 p-3 leading-5 text-amber-950"
        >
          <p className="font-semibold">입력 중에 선택한 대상이 바뀌었습니다.</p>
          {state.submitted
            ? "기존 요청의 결과를 먼저 확인하세요. 새 대상에는 적용하지 않습니다."
            : "원래 선택으로 돌아가면 작성을 이어 갈 수 있습니다. 새 선택으로 시작하면 입력한 내용이 지워집니다."}
        </div>
        <Button
          type="button"
          size="sm"
          disabled={busy}
          variant="outline"
          onClick={cancel}
        >
          {state.submitted ? "결과 새로고침" : "입력 지우고 새 선택 사용"}
        </Button>
      </div>
    );
  }

  const body = (
    <>
      <div
        className={
          inline && table.active
            ? "min-w-0 space-y-2 px-2 py-2"
            : "min-w-0 space-y-4 px-4 py-4 sm:px-5"
        }
      >
        {!inline && !finished && supportsTable && (
          <ActionInputMode state={table} locked={locked} />
        )}
        {table.active ? (
          <ActionRowsTable
            state={table}
            allowCsv={inline?.allowCsv ?? true}
            inlineName={inline?.objectName}
            view={view}
            plan={state.changed || pendingStatus ? null : plan}
            pendingStatus={pendingStatus}
            locked={locked}
            finished={!!finished}
          />
        ) : (
          <GroupTargets
            rows={rows}
            view={view}
            plan={state.changed || pendingStatus ? null : plan}
            pendingStatus={pendingStatus}
            finished={!!finished}
          />
        )}
        {!finished && !table.active && (
          <fieldset className="space-y-3" disabled={busy || state.submitted}>
            <legend className="mb-2 font-medium">
              전체 대상에 같은 값 적용
            </legend>
            {form.parameterFields
              .filter((x) => x.isVisible)
              .map((field) => (
                <label key={field.name} className="block space-y-1.5">
                  <span className="font-medium">
                    {field.label}
                    {field.isRequired && (
                      <span className="ml-1 text-red-600">*</span>
                    )}
                  </span>
                  <ActionParameterInput
                    field={field}
                    onChange={(value) => state.edit(field.name, value)}
                  />
                  {field.description && (
                    <span className="block text-slate-500">
                      {field.description}
                    </span>
                  )}
                  {field.constraintError && (
                    <span className="block text-red-700">
                      {field.constraintError}
                    </span>
                  )}
                </label>
              ))}
            {!form.parameterFields.length && (
              <p className="text-slate-500">추가로 입력할 값이 없습니다.</p>
            )}
          </fieldset>
        )}
        {warning && (
          <div
            role="alert"
            className="flex gap-2 rounded border border-amber-300 bg-amber-50 p-3 leading-5 text-amber-950"
          >
            <AlertTriangle className="mt-0.5 shrink-0" size={15} />
            <span>{warning}</span>
          </div>
        )}
        {finished && receipt ? (
          <div
            className="space-y-2 rounded border border-emerald-200 bg-emerald-50 p-3 text-emerald-900"
            role="status"
          >
            <p className="flex items-center gap-2 font-medium">
              <CheckCircle2 size={15} />
              {rows.length}개 항목에 적용했습니다.
            </p>
            {receipt.idempotentReplay && (
              <p>이미 처리된 요청입니다. 이전 결과를 불러왔습니다.</p>
            )}
            <p className="break-all font-mono text-[11px]">
              실행 ID · {receipt.actionRunId}
            </p>
          </div>
        ) : state.valid && !warning && plan ? (
          <div
            className={
              inline
                ? "flex flex-wrap gap-x-2 rounded bg-blue-50 px-2 py-1.5 text-blue-950"
                : "space-y-1 rounded border border-blue-200 bg-blue-50 p-3 text-blue-950"
            }
            role="status"
          >
            <p className="font-semibold">
              {rows.length}개 항목의 실행 조건을 확인했습니다.
            </p>
            <p className="break-words">
              변경할 속성 ·{" "}
              {inline
                ? plan.changedProperties.map(inline.propertyName).join(", ")
                : plan.changedProperties.join(", ")}
            </p>
          </div>
        ) : (
          !warning && (
            <p className="leading-5 text-slate-500">
              먼저 대상별 버전과 실행 조건을 확인합니다. 한 건이라도 충돌하면
              전체 변경을 취소합니다.
            </p>
          )
        )}
      </div>
      <footer
        className={
          (inline
            ? "bg-slate-50 px-2 py-2 "
            : "sticky bottom-0 z-30 bg-white px-5 py-3 ") +
          "flex flex-wrap items-center justify-end gap-2 border-t"
        }
      >
        {inline && !finished && supportsTable && (
          <div className="mr-auto">
            <ActionInputMode state={table} locked={locked} compactMode />
          </div>
        )}
        <Button
          type="button"
          size="sm"
          disabled={busy}
          onClick={cancel}
          variant={finished ? "default" : "outline"}
        >
          {finished ? "결과 새로고침" : needsRefresh ? "닫고 새로고침" : "취소"}
        </Button>
        {!finished &&
          !needsRefresh &&
          (state.valid ? (
            <Button
              type="button"
              size="sm"
              disabled={busy}
              className={
                inline
                  ? "bg-emerald-700 text-white hover:bg-emerald-800"
                  : "bg-[#2d72d2] text-white hover:bg-[#215db0]"
              }
              onClick={state.submit}
            >
              {state.saving && <Loader2 className="size-3 animate-spin" />}
              {state.saving
                ? "적용 중…"
                : state.retry
                  ? "같은 요청으로 재시도"
                  : rows.length.toLocaleString("ko-KR") + "개에 적용"}
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              className="bg-[#2d72d2] text-white hover:bg-[#215db0]"
              disabled={!state.canReview}
              onClick={state.review}
            >
              {state.checkRunning && (
                <Loader2 className="size-3 animate-spin" />
              )}
              {state.checkRunning ? "확인 중…" : "실행 조건 확인"}
            </Button>
          ))}
      </footer>
    </>
  );
  if (inline)
    return (
      <div className="min-w-0 text-xs">
        <p
          className={
            table.active
              ? "sr-only"
              : "border-b bg-slate-50 px-4 py-2 text-slate-600"
          }
        >
          {label} · {description}
        </p>
        {body}
      </div>
    );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) cancel();
      }}
    >
      <DialogContent
        className={
          "max-h-[90dvh] grid-cols-[minmax(0,1fr)] gap-0 overflow-y-auto p-0 text-xs " +
          (table.active ? "sm:max-w-[850px]" : "sm:max-w-[580px]")
        }
      >
        <DialogHeader className="border-b bg-slate-50 px-5 py-4 pr-10 text-left">
          <DialogTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="text-blue-600" size={18} />
            {displayName || action.displayName}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {label} · {description}
          </DialogDescription>
        </DialogHeader>
        {body}
      </DialogContent>
    </Dialog>
  );
}
