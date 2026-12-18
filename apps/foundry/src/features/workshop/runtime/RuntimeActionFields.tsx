import type {
  FoundryLiteActionFormState,
  FoundryLiteActionParameterField as Field,
} from "@foundry-lite/sdk/react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Loader2,
  RotateCw,
} from "lucide-react";
import { useState } from "react";
import { ActionParameterInput } from "../../objects/components/ActionParameterInput";
import type { useActionCheck } from "./use-action-check";

type Validation = ReturnType<typeof useActionCheck>;

function SelectField({
  field,
  change,
}: {
  field: Field;
  change: (value: unknown) => void;
}) {
  const index = field.options.findIndex((value) =>
    Object.is(value, field.value),
  );
  return (
    <select
      aria-label={field.label}
      className="w-full rounded border bg-white px-2 py-1.5 text-xs"
      value={index < 0 ? "" : String(index)}
      onChange={(event) =>
        change(
          event.currentTarget.value === ""
            ? undefined
            : field.options[Number(event.currentTarget.value)],
        )
      }
    >
      <option value="">선택하세요</option>
      {field.options.map((value, i) => (
        <option key={i} value={i}>
          {String(value)}
        </option>
      ))}
    </select>
  );
}

export function RuntimeActionFields({
  form,
  check,
  locked,
  onEdit,
}: {
  form: FoundryLiteActionFormState;
  check: Validation;
  locked: boolean;
  onEdit: () => void;
}) {
  const visible = form.parameterFields.filter((f) => f.isVisible);
  if (!visible.length)
    return (
      <p className="text-xs text-slate-600">추가로 입력할 정보가 없습니다.</p>
    );
  return (
    <div className="space-y-3">
      {visible.map((field) => {
        const change = (value: unknown) => {
          if (locked || !field.isEditable) return;
          onEdit();
          form.setParam(field.name, value);
        };
        const messages = check.issues.filter(
          (problem) => problem.field === field.name,
        );
        return (
          <fieldset
            key={field.name}
            disabled={locked || !field.isEditable}
            className="space-y-1.5 text-xs"
          >
            <legend className="mb-1.5 text-slate-700">
              {field.label}
              {field.isRequired && <span className="ml-1 text-red-700">*</span>}
              {!field.isEditable && (
                <span className="ml-2 text-slate-500">읽기 전용</span>
              )}
            </legend>
            {field.inputKind === "select" ? (
              <SelectField field={field} change={change} />
            ) : (
              <ActionParameterInput field={field} onChange={change} />
            )}
            {field.description && (
              <p className="text-[11px] leading-4 text-slate-500">
                {field.description}
              </p>
            )}
            {messages.map((issue, i) => (
              <p key={i} className="break-words text-xs text-amber-900">
                {issue.message}
              </p>
            ))}
          </fieldset>
        );
      })}
    </div>
  );
}

export function CheckSummary({ check }: { check: Validation }) {
  const [toggled, setToggled] = useState<{ key: string; open: boolean } | null>(
    null,
  );
  if (check.checking)
    return (
      <div
        role="status"
        className="flex items-center gap-1.5 text-xs text-slate-600"
      >
        <Loader2 className="size-3.5 animate-spin" />
        실행 조건 확인 중…
      </div>
    );
  if (check.ready)
    return (
      <div
        role="status"
        className="flex items-center gap-1.5 text-xs text-emerald-800"
      >
        <CheckCircle2 className="size-3.5" />
        실행 조건을 확인했습니다
      </div>
    );
  if (!check.issues.length) return null;
  const entries = check.issues.filter((item) => !item.field);
  const key = JSON.stringify(check.issues);
  const expanded = toggled?.key === key ? toggled.open : !!entries.length;
  return (
    <div
      role="alert"
      className="rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-950"
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          aria-expanded={expanded}
          className="inline-flex items-center gap-1.5 font-semibold"
          onClick={() => setToggled({ key, open: !expanded })}
        >
          <AlertTriangle className="size-3.5 text-amber-700" />
          확인할 조건 {check.issues.length}개
          <ChevronDown className={expanded ? "size-3 rotate-180" : "size-3"} />
        </button>
        {check.failed && (
          <button
            type="button"
            onClick={() => void check.reload()}
            className="inline-flex items-center gap-1 rounded border border-amber-300 bg-white px-2 py-1"
          >
            <RotateCw className="size-3" />
            다시 확인
          </button>
        )}
      </div>
      {expanded && (
        <ul className="mt-2 list-disc space-y-1 pl-5 leading-relaxed">
          {check.issues.map((item, i) => (
            <li key={i} className="break-words">
              {item.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
