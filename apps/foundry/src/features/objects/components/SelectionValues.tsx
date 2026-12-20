import type { GenericObject } from "@foundry-lite/sdk";
import { Columns2, List } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatPropertyValue } from "../lib/explorer-model";
import {
  isUnavailable,
  previewValues,
  type PreviewData,
} from "../lib/selection-preview";

export function showValue(value: unknown) {
  // Preserve precision when differences are smaller than table rounding.
  if (isUnavailable(value)) return "열람 제한";
  if (typeof value === "number")
    return new Intl.NumberFormat("ko-KR", {
      maximumSignificantDigits: 17,
    }).format(value);
  if (value === "") return "빈 문자열";
  return formatPropertyValue(value);
}

export function SelectionValues({
  data,
  rows,
  onlyDifferent,
  setDifferent,
}: {
  data: PreviewData;
  rows: GenericObject[];
  onlyDifferent: boolean;
  setDifferent: (active: boolean) => void;
}) {
  const compare = rows.length === 2;
  const list = previewValues(rows, data.view);
  const changes = list.filter((x) => x.different);
  const limited = list.some((x) => x.values.some(isUnavailable));
  const visible = compare && onlyDifferent ? changes : list;
  return (
    <div className="mx-2.5 mb-3 overflow-hidden rounded border bg-white">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-1 border-b px-3 py-1.5 text-xs">
        <h4 className="flex items-center gap-1.5 font-semibold text-slate-800">
          {compare ? <Columns2 size={14} /> : <List size={14} />}{" "}
          {compare ? "속성 비교" : "주요 속성"}{" "}
          <span className="text-slate-500">{list.length}</span>
        </h4>
        {compare && (
          <label className="flex cursor-pointer items-center gap-1.5 text-xs">
            <input
              type="checkbox"
              checked={onlyDifferent}
              onChange={(e) => setDifferent(e.currentTarget.checked)}
              className="accent-blue-600"
            />
            다른 값만 보기 ({changes.length})
          </label>
        )}
      </div>
      {compare && limited && (
        <p className="border-b bg-slate-50 px-3 py-1.5 text-[11px] text-slate-600">
          열람이 제한된 값은 비교에서 제외합니다.
        </p>
      )}
      {visible.map(({ property, values, different }) => (
        <div
          key={property.apiName}
          className={cn("border-b last:border-0", different && "bg-[#fff9ed]")}
          role="group"
          aria-label={property.displayName + " 속성"}
        >
          <div
            className={cn(
              "grid grid-cols-2 gap-x-1 px-3 py-2 text-[12px]",
              compare && "gap-y-1",
            )}
          >
            <div
              className={cn(
                "min-w-0 break-words text-slate-600",
                compare && "col-span-2 text-[11px] font-medium",
              )}
              title={property.apiName}
            >
              {property.displayName}
              {different && (
                <span className="ml-1.5 rounded-sm bg-amber-100 px-1 py-0.5 text-[10px] text-amber-900">
                  다름
                </span>
              )}
            </div>
            {values.map((value, i) => (
              <div
                key={rows[i].objectId}
                className={cn(
                  "min-w-0 whitespace-pre-wrap break-words font-medium tabular-nums text-slate-900",
                  i > 0 && compare && "border-l pl-2",
                )}
              >
                {showValue(value)}
              </div>
            ))}
          </div>
        </div>
      ))}
      {!visible.length && (
        <div role="status" className="p-4 text-xs text-slate-500">
          {list.some((x) => !x.values.some(isUnavailable))
            ? "비교할 수 있는 속성의 값이 모두 같습니다."
            : "공통으로 볼 수 있는 속성이 없습니다."}
        </div>
      )}
    </div>
  );
}
