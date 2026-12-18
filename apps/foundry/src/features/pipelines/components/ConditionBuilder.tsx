import type { PipelineSchemaColumn } from "@foundry-lite/sdk";
import { Plus, X } from "lucide-react";
import {
  MAX_RULES,
  changeOperator,
  comparisons,
  isEquality,
  isPresence,
  newCondition,
  type Comparison,
  type ConditionDraft,
  type LiteralKind,
  type PredicateDraft,
} from "../row-conditions";

const control =
  "h-8 min-w-0 rounded-sm border border-slate-300 bg-white px-2 text-xs shadow-xs";
const valueTypes: Record<LiteralKind, string> = {
  number: "숫자",
  string: "문자",
  boolean: "논리값",
};

export function ConditionBuilder({
  value,
  columns = [],
  change,
  split,
}: {
  value: PredicateDraft;
  columns?: readonly PipelineSchemaColumn[];
  change: (draft: PredicateDraft) => void;
  split: boolean;
}) {
  const { conditions, match } = value;
  const update = (i: number, rule: ConditionDraft) =>
    change({
      ...value,
      conditions: conditions.map((item, index) => (index === i ? rule : item)),
    });
  return (
    <section
      className="@container space-y-3 bg-slate-50/70 px-3 py-4 text-xs"
      aria-label="행 조건 편집"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span>다음 조건을</span>
        <select
          aria-label="조건 결합 방식"
          className={control + " font-medium"}
          value={match}
          onChange={(e) =>
            change({
              ...value,
              match: e.target.value as PredicateDraft["match"],
            })
          }
        >
          <option value="all">모두 만족</option>
          <option value="any">하나 이상 만족</option>
        </select>
        <span>
          {split
            ? "하면 참, 나머지는 거짓으로 보냅니다."
            : "하는 행을 남깁니다."}
        </span>
      </div>
      <div className="ml-1 space-y-2 border-l-2 border-blue-200 pl-3">
        {conditions.map((rule, i) => {
          const label = i + 1 + "번 조건 ";
          const known = columns.some((c) => c.name === rule.column);
          return (
            <div
              key={i}
              className="relative space-y-1.5 rounded-sm border border-slate-200 bg-white p-2"
            >
              <span
                aria-hidden
                className="absolute top-6 -left-3.5 w-3.5 border-t-2 border-blue-200"
              />
              <div className="grid grid-cols-[minmax(0,1fr)_26px] items-center gap-1.5 @[580px]:grid-cols-[minmax(125px,1.3fr)_minmax(130px,1fr)_minmax(190px,1.5fr)_26px]">
                {columns.length ? (
                  <select
                    className={control + " font-mono"}
                    value={rule.column}
                    aria-label={label + "열"}
                    onChange={(e) =>
                      update(
                        i,
                        newCondition(
                          columns.find((c) => c.name === e.target.value),
                        ),
                      )
                    }
                  >
                    {!known && (
                      <option value={rule.column}>
                        {rule.column || "열 선택"}
                      </option>
                    )}
                    {columns.map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.name} · {c.type}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    aria-label={label + "열"}
                    placeholder="입력 열 이름"
                    className={control + " font-mono"}
                    value={rule.column}
                    onChange={(e) =>
                      update(i, { ...rule, column: e.target.value })
                    }
                  />
                )}
                <select
                  aria-label={label + "비교"}
                  className={control + " col-start-1 @[580px]:col-start-auto"}
                  value={rule.operator}
                  onChange={(e) =>
                    update(
                      i,
                      changeOperator(rule, e.target.value as Comparison),
                    )
                  }
                >
                  {Object.entries(comparisons).map(([key, text]) => (
                    <option key={key} value={key}>
                      {text}
                    </option>
                  ))}
                </select>
                <div className="col-start-1 flex min-w-0 items-center gap-1.5 @[580px]:col-start-auto">
                  {!isPresence(rule.operator) && (
                    <>
                      <select
                        className={
                          control + " w-[76px] shrink-0 disabled:bg-slate-100"
                        }
                        aria-label={label + "값 유형"}
                        value={rule.valueType}
                        disabled={!isEquality(rule.operator)}
                        onChange={(e) =>
                          update(i, {
                            ...rule,
                            valueType: e.target.value as LiteralKind,
                            value: e.target.value === "boolean" ? "true" : "",
                          })
                        }
                      >
                        {Object.entries(valueTypes).map(([key, text]) => (
                          <option key={key} value={key}>
                            {text}
                          </option>
                        ))}
                      </select>
                      {rule.valueType === "boolean" ? (
                        <select
                          aria-label={label + "값"}
                          className={control + " flex-1"}
                          value={rule.value}
                          onChange={(e) =>
                            update(i, { ...rule, value: e.target.value })
                          }
                        >
                          <option value="true">참</option>
                          <option value="false">거짓</option>
                        </select>
                      ) : (
                        <input
                          aria-label={label + "값"}
                          className={control + " flex-1 font-mono"}
                          value={rule.value}
                          inputMode={
                            rule.valueType === "number" ? "decimal" : "text"
                          }
                          maxLength={1024}
                          placeholder={
                            rule.valueType === "number"
                              ? "숫자 입력"
                              : "빈 문자열"
                          }
                          onChange={(e) =>
                            update(i, { ...rule, value: e.target.value })
                          }
                        />
                      )}
                    </>
                  )}
                </div>
                <button
                  type="button"
                  className="col-start-2 row-start-1 grid size-6 place-content-center rounded-sm text-slate-500 hover:bg-slate-100 disabled:opacity-30 @[580px]:col-start-auto @[580px]:row-start-auto"
                  aria-label={label + "삭제"}
                  disabled={conditions.length === 1}
                  onClick={() =>
                    change({
                      ...value,
                      conditions: conditions.filter((_, j) => j !== i),
                    })
                  }
                >
                  <X className="size-3.5" />
                </button>
              </div>
              {isEquality(rule.operator) && (
                <label className="flex items-center gap-1.5 text-[11px] text-slate-600">
                  <input
                    type="checkbox"
                    aria-label={label + "빈 값도 비교"}
                    checked={rule.nullSafe}
                    onChange={(e) =>
                      update(i, { ...rule, nullSafe: e.target.checked })
                    }
                  />
                  빈 값도 비교
                  <span className="text-slate-500">
                    {rule.operator === "ne" && rule.nullSafe
                      ? "· 빈 값도 다른 값으로 봅니다."
                      : "· 빈 값은 이 조건을 만족하지 않습니다."}
                  </span>
                </label>
              )}
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className="flex h-7 items-center gap-1 rounded-sm border bg-white px-2 font-medium shadow-xs hover:bg-blue-50 disabled:opacity-40"
        disabled={conditions.length >= MAX_RULES}
        onClick={() =>
          change({
            ...value,
            conditions: [
              ...conditions,
              newCondition(
                columns.find(
                  (c) => !conditions.some((rule) => rule.column === c.name),
                ) ?? columns[0],
              ),
            ],
          })
        }
      >
        <Plus className="size-3.5" />
        조건 추가
      </button>
    </section>
  );
}
