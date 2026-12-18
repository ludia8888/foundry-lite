import { ChartBar, X } from "lucide-react";
import { useMemo } from "react";
import {
  sampleNumber,
  sampleSummary,
  type Bucket,
  type SampleRow,
} from "../preview-table-model";

function Distribution({
  title,
  buckets,
}: {
  title: string;
  buckets: Bucket[];
}) {
  const max = Math.max(...buckets.map((b) => b.count), 1);
  return (
    <section className="mt-3" aria-label={title}>
      <h4 className="mb-1 font-semibold text-slate-700">{title}</h4>
      {buckets.map(({ label, count }, index) => (
        <div
          key={index}
          className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_28px] items-center gap-2 py-0.5"
        >
          <span className="truncate font-mono text-[10px]" title={label}>
            {label}
          </span>
          <div className="h-2.5 bg-slate-100" aria-hidden>
            <div
              className="h-full bg-[#2678BB]"
              style={{ width: (count / max) * 100 + "%" }}
            />
          </div>
          <span className="text-right tabular-nums">{count}</span>
        </div>
      ))}
    </section>
  );
}

type ProfileProps = {
  field: string;
  rows: readonly SampleRow[];
  total: number;
  close: () => void;
};

export function PreviewColumnProfile({
  field,
  rows,
  total,
  close,
}: ProfileProps) {
  const info = useMemo(() => sampleSummary(rows, field), [rows, field]);
  const metrics = [
    ["고유 값 (빈값 제외)", info.distinct],
    ["NULL", info.nulls],
    ["누락", info.missing],
    ...(info.numeric?.metrics ?? info.strings?.metrics ?? []),
  ] as const;
  return (
    <section
      aria-label={field + " 표본 통계"}
      className="max-h-72 overflow-auto border-l bg-white px-3 pb-3 text-[11px]"
    >
      <div className="sticky top-0 z-10 flex h-8 items-center gap-2 border-b bg-white">
        <ChartBar className="size-3.5 shrink-0 text-primary" />
        <h3 className="min-w-0 flex-1 truncate font-semibold" title={field}>
          {field} · 열 통계
        </h3>
        <button
          type="button"
          aria-label="열 통계 닫기"
          className="rounded-sm p-1 hover:bg-slate-100"
          onClick={close}
        >
          <X className="size-3.5" />
        </button>
      </div>
      <div className="my-2 text-muted-foreground">
        반환된 표본 {total}행 중 {info.count}행 기준
      </div>
      {info.count ? (
        <>
          <dl className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-0.5">
            {metrics.map(([name, value]) => (
              <div key={name} className="contents">
                <dt>{name}</dt>
                <dd className="text-right font-medium tabular-nums">
                  {sampleNumber(value)}
                </dd>
              </div>
            ))}
          </dl>
          {info.numeric && (
            <Distribution title="숫자 분포" buckets={info.numeric.bins} />
          )}
          {!!info.top.length && (
            <Distribution
              title="자주 나타나는 값 (최대 8개)"
              buckets={info.top}
            />
          )}
          {info.strings && (
            <Distribution
              title="문자열 길이 (최대 8개)"
              buckets={info.strings.lengths}
            />
          )}
        </>
      ) : (
        <div className="py-2">필터에 맞는 표본이 없습니다.</div>
      )}
    </section>
  );
}
