import { DIST_BAR_COLOR, formatPropertyValue } from "../lib/explorer-model";
import { scaleFor, type Series, type ChartSlice } from "../lib/chart-series";

export interface ChartValuesProps {
  series: Series[];
  color?: string;
  property: string;
  onSelect: (part: ChartSlice, side: number) => void;
}

export function DistributionRows({
  series,
  color,
  property,
  onSelect,
}: ChartValuesProps) {
  const { low, range } = scaleFor(series);
  const colors = color ? [DIST_BAR_COLOR, color] : [DIST_BAR_COLOR];
  return (
    <div className="min-h-36 max-h-[320px] overflow-auto px-4 py-2">
      {series.map((group) => (
        <div
          key={group.key}
          className="grid grid-cols-[minmax(5rem,32%)_1fr] items-center gap-2 border-b border-[#eef1f4] py-2 text-xs last:border-none"
        >
          <span className="truncate text-[#383e47]" title={group.label}>
            {group.label}
          </span>
          <div>
            {colors.map((fill, side) => {
              const part = group.values[side][0];
              const value = part?.value ?? 0;
              return (
                <button
                  type="button"
                  key={side}
                  aria-label={`${property} ${group.label} ${side ? "비교" : "기준"} ${part ? formatPropertyValue(value) : "없음"}`}
                  disabled={!part || part.raw == null}
                  onClick={() => onSelect(part, side)}
                  className="flex w-full items-center gap-2 rounded-sm py-0.5 hover:bg-[#edf4fa] disabled:cursor-default"
                >
                  <span className="relative h-3.5 flex-1 bg-[#f4f6f8]">
                    <span
                      className="absolute inset-y-0 rounded-[1px]"
                      style={{
                        background: fill,
                        left: `${((Math.min(0, value) - low) / range) * 100}%`,
                        width: `${(Math.abs(value) / range) * 100}%`,
                      }}
                    />
                    {low < 0 && (
                      <span
                        className="absolute inset-y-0 border-l border-slate-400"
                        style={{ left: `${(-low / range) * 100}%` }}
                      />
                    )}
                  </span>
                  <span
                    className="min-w-9 text-right text-xs font-medium tabular-nums"
                    style={{ color: fill }}
                  >
                    {part ? formatPropertyValue(value) : "—"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
