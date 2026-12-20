import { PanelLeft, PanelTop } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import {
  DEFAULT_MODULE_HEADER,
  type AppDefinition,
  type ModuleHeaderOptions,
} from "../lib/app-model";

type Props = {
  definition: AppDefinition;
  onChange: (next: AppDefinition) => void;
};

function PixelInput({
  label,
  value,
  min,
  max,
  save,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  save: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  function commit() {
    const n = Number(draft);
    if (draft && Number.isFinite(n)) {
      const next = Math.min(max, Math.max(min, Math.round(n)));
      if (next !== value) save(next);
    }
    setDraft(null);
  }
  return (
    <label className="flex items-center justify-between gap-3">
      {label}
      <span className="flex items-center gap-1">
        <input
          aria-label={label}
          min={min}
          max={max}
          step={1}
          type="number"
          className="h-7 w-20 rounded border bg-white px-2 text-right"
          value={draft ?? value}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.currentTarget.blur();
            }
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setDraft(null);
            }
          }}
        />
        <span className="text-slate-500">px</span>
      </span>
    </label>
  );
}

export function ModuleHeaderSettings({ definition, onChange }: Props) {
  const { header, shell } = definition;
  const current = header.module;
  const vertical = shell.navigation === "sidebar";
  function enable(value: boolean) {
    const next = { ...header };
    if (value) next.module = { ...DEFAULT_MODULE_HEADER };
    else delete next.module;
    onChange({ ...definition, header: next });
  }
  function update(options: Partial<ModuleHeaderOptions>) {
    if (current)
      onChange({
        ...definition,
        header: { ...header, module: { ...current, ...options } },
      });
  }
  return (
    <div className="space-y-3 rounded border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-700">
      <label className="flex items-center gap-2 font-semibold">
        <input
          type="checkbox"
          checked={!!current}
          onChange={(e) => enable(e.target.checked)}
        />
        간결한 모듈 헤더 사용
      </label>
      {!current ? (
        <p className="leading-5 text-slate-500">
          켜면 기존 업무 메뉴와 상태 영역을 하나의 헤더로 바꿉니다.
        </p>
      ) : (
        <>
          <div
            role="group"
            aria-label="헤더 방향"
            className="grid grid-cols-2 gap-px rounded border bg-slate-200 p-px"
          >
            {(["topbar", "sidebar"] as const).map((navigation) => {
              const Icon = navigation === "topbar" ? PanelTop : PanelLeft;
              return (
                <button
                  key={navigation}
                  type="button"
                  aria-pressed={shell.navigation === navigation}
                  onClick={() =>
                    onChange({ ...definition, shell: { ...shell, navigation } })
                  }
                  className={cn(
                    "flex items-center justify-center gap-2 rounded-sm bg-white py-2",
                    shell.navigation === navigation &&
                      "bg-blue-100 font-semibold text-blue-800",
                  )}
                >
                  <Icon size={14} />
                  {navigation === "topbar" ? "가로" : "세로"}
                </button>
              );
            })}
          </div>
          {vertical ? (
            <>
              <PixelInput
                key="width"
                value={current.widthPx}
                min={160}
                max={420}
                label="헤더 너비"
                save={(widthPx) => update({ widthPx })}
              />
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={current.collapsible}
                  onChange={(e) =>
                    update({
                      collapsible: e.target.checked,
                      collapsedByDefault: false,
                    })
                  }
                />
                접기 허용
              </label>
              {current.collapsible && (
                <label className="flex items-center gap-2 pl-4">
                  <input
                    type="checkbox"
                    checked={current.collapsedByDefault}
                    onChange={(e) =>
                      update({ collapsedByDefault: e.target.checked })
                    }
                  />
                  처음에는 접어서 표시
                </label>
              )}
              <p className="text-[11px] leading-4 text-slate-500">
                접으면 페이지와 작업 버튼의 아이콘만 남습니다. 좁은 화면에서는
                위쪽으로 이동합니다.
              </p>
            </>
          ) : (
            <PixelInput
              key="height"
              value={current.heightPx}
              min={40}
              max={144}
              label="헤더 최소 높이"
              save={(heightPx) => update({ heightPx })}
            />
          )}
          <label className="flex items-center justify-between gap-2">
            헤더 배경
            <select
              aria-label="헤더 배경"
              value={current.tone}
              className="rounded border bg-white p-1"
              onChange={(e) =>
                update({ tone: e.target.value as ModuleHeaderOptions["tone"] })
              }
            >
              <option value="white">흰색</option>
              <option value="mist">옅은 회색</option>
              <option value="navy">남색</option>
            </select>
          </label>
        </>
      )}
    </div>
  );
}
