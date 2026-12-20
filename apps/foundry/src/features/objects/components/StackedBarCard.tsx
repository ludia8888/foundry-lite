import {
  DIST_BAR_COLOR,
  STACK_CHART_COLORS,
  formatPropertyValue,
} from "../lib/explorer-model";
import { scaleFor, type ChartSlice } from "../lib/chart-series";
import type { ChartValuesProps } from "./DistributionRows";

function segments(parts: ChartSlice[]) {
  let pos = 0,
    neg = 0;
  return parts.map((part) => {
    const bottom = part.value < 0 ? neg + part.value : pos;
    if (part.value < 0) neg += part.value;
    else pos += part.value;
    return { part, bottom };
  });
}

export function StackedBarCard({
  series,
  color,
  property,
  onSelect,
}: ChartValuesProps) {
  const { high, low, range } = scaleFor(series);
  const keys = [
    ...new Set(
      series.flatMap((g) =>
        g.values.flatMap((items) => items.map((p) => p.name)),
      ),
    ),
  ].sort();
  const colors = color ? [DIST_BAR_COLOR, color] : [DIST_BAR_COLOR];
  function shade(index: number, side: number) {
    if (keys.length === 1) return colors[side];
    if (!color) return STACK_CHART_COLORS[index % STACK_CHART_COLORS.length];
    return `color-mix(in srgb,${colors[side]} ${100 - (index % 5) * 14}%, white)`;
  }
  return (
    <div className="px-4 pt-4 pb-2">
      <div className="flex gap-2">
        <div
          aria-hidden
          className="relative h-44 min-w-9 text-right text-[11px] tabular-nums text-muted-foreground"
        >
          {[high, ...(low < 0 && high > 0 ? [0] : []), low].map((tick, i) => (
            <div
              key={i}
              className="absolute right-0 translate-y-1/2"
              style={{ bottom: `${((tick - low) / range) * 100}%` }}
            >
              {formatPropertyValue(tick)}
            </div>
          ))}
        </div>
        <div className="min-w-0 flex-1 overflow-x-auto">
          <div
            style={{ minWidth: series.length * (color ? 100 : 78) }}
            className="relative flex"
          >
            <div className="pointer-events-none absolute inset-x-0 top-0 h-44 border-y border-[#e8edf2] bg-[linear-gradient(to_bottom,transparent_49.6%,#edf0f3_50%,transparent_50.4%)]">
              <div
                className="absolute inset-x-0 border-b border-[#aebac5]"
                style={{ bottom: `${(-low / range) * 100}%` }}
              />
            </div>
            {series.map((group) => (
              <div key={group.key} className="min-w-0 flex-1">
                <div className="flex h-44 justify-center gap-1.5">
                  {colors.map((_, side) => (
                    <div
                      key={side}
                      className="relative h-full max-w-20 flex-1"
                      style={{
                        maxWidth: color ? "min(37%,72px)" : "min(68%,96px)",
                      }}
                    >
                      {segments(group.values[side]).map(({ part, bottom }) => {
                        const hint = [
                          property,
                          group.label,
                          part.name,
                          side ? "비교" : "기준",
                          formatPropertyValue(part.value),
                        ]
                          .filter(Boolean)
                          .join(" ");
                        return (
                          <button
                            key={part.key}
                            type="button"
                            title={hint}
                            aria-label={hint}
                            disabled={part.raw == null}
                            onClick={() => onSelect(part, side)}
                            className="absolute inset-x-0 flex items-center justify-center overflow-hidden border-b border-white/40 text-xs font-semibold text-white tabular-nums hover:brightness-90 focus-visible:outline-2 focus-visible:outline-slate-800"
                            style={{
                              bottom: `${((bottom - low) / range) * 100}%`,
                              height: `${(Math.abs(part.value) / range) * 100}%`,
                              background: shade(keys.indexOf(part.name), side),
                            }}
                          >
                            {Math.abs(part.value) / range > 0.14
                              ? formatPropertyValue(part.value)
                              : ""}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  title={group.label}
                  className="w-full truncate p-1.5 text-center text-xs text-[#404854] hover:underline"
                  disabled={group.raw == null}
                  onClick={() => {
                    const side = group.values[0].length ? 0 : 1;
                    const first = group.values[side][0];
                    if (first) onSelect({ ...first, split: undefined }, side);
                  }}
                >
                  {group.label}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
      {keys.some(Boolean) && (
        <div className="mt-2 flex max-h-16 flex-wrap justify-center gap-x-4 gap-y-1 overflow-auto border-t pt-2 text-xs text-muted-foreground">
          {keys.map((key, index) => (
            <span className="flex items-center gap-1" key={key}>
              {colors.map((_, side) => (
                <span
                  key={side}
                  className="size-2.5 rounded-[2px]"
                  style={{ background: shade(index, side) }}
                />
              ))}
              {key || "빈 문자열"}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
