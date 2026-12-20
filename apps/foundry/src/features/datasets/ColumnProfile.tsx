import type {
  DatasetPreviewFilter,
  DatasetPreviewProfile,
} from "@foundry-lite/sdk";
import { X } from "lucide-react";
import { formatCellValue, formatRowCount } from "./dataset-schema";
import { cellFilter } from "./PreviewMenus";

function display(value: unknown) {
  return typeof value === "number"
    ? value.toLocaleString("ko-KR", { maximumFractionDigits: 4 })
    : value == null
      ? "—"
      : formatCellValue(value);
}

export function ColumnProfile({
  profile,
  total,
  onFilter,
  onClose,
}: {
  profile: DatasetPreviewProfile;
  total: number;
  onFilter?: (filter: DatasetPreviewFilter) => void;
  onClose?: () => void;
}) {
  const values = [...profile.values];
  if (profile.nullCount) values.push({ value: null, count: profile.nullCount });
  const peak = Math.max(1, ...values.map((v) => v.count));
  const nullRate = total
    ? ((100 * profile.nullCount) / total).toLocaleString("ko-KR", {
        maximumFractionDigits: 2,
      }) + "%"
    : "—";
  return (
    <section className="p-3 text-xs" aria-label={`${profile.column} 통계`}>
      <div className="flex items-center justify-between gap-1">
        <strong className="truncate" title={profile.column}>
          {profile.column}
        </strong>
        {onClose && (
          <button
            className="rounded p-1 hover:bg-muted"
            type="button"
            aria-label="통계 닫기"
            onClick={onClose}
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
      <dl className="my-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 border-y py-2 tabular-nums">
        {Object.entries({
          "분석 대상": formatRowCount(total) + "행",
          "비어 있음": `${formatRowCount(profile.nullCount)} (${nullRate})`,
          고유값: display(profile.distinctCount),
          최솟값: display(profile.min),
          최댓값: display(profile.max),
          ...(profile.mean === null ? {} : { 평균: display(profile.mean) }),
        }).map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd title={value} className="truncate text-right font-medium">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <div className="mb-2 font-semibold">
        값 분포{" "}
        {profile.distinctCount > profile.values.length && (
          <span className="font-normal text-muted-foreground">
            상위 {profile.values.length}개
          </span>
        )}
      </div>
      {values.length === 0 && (
        <p className="text-muted-foreground">조건에 맞는 행이 없습니다.</p>
      )}
      {values.map(({ value, count }, index) => {
        const filter = cellFilter(profile.column, value, true);
        const label =
          value === null
            ? "비어 있음"
            : value === ""
              ? "빈 문자열"
              : formatCellValue(value);
        return (
          <button
            key={index}
            type="button"
            title={label}
            disabled={!onFilter || !filter}
            className="relative mb-1 flex h-6 w-full items-center justify-between gap-2 text-left enabled:hover:ring-1 enabled:hover:ring-primary"
            onClick={() => filter && onFilter?.(filter)}
          >
            <span
              className="absolute inset-y-0 left-0 bg-primary/15"
              style={{ width: `${(100 * count) / peak}%` }}
            />
            <span className="relative truncate pl-1">{label}</span>
            <span className="relative shrink-0 pr-1 tabular-nums">
              {formatRowCount(count)}
            </span>
          </button>
        );
      })}
    </section>
  );
}
