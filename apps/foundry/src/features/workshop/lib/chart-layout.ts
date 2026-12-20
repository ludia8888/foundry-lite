import type { ChartType, SegmentMode } from "./app-model";
import type { CrossAggregate } from "./aggregate";

export type PlotMark = {
  row: number;
  series: number;
  original: number;
  value: number;
  start: number;
  end: number;
};
export type PlotLayout = ReturnType<typeof chartLayout>;

/** Compute in data units. Both bar orientations share zero, ranges and signed stacking. */
export function chartLayout(
  data: CrossAggregate,
  chartType: ChartType,
  mode: SegmentMode,
) {
  const bars = chartType === "bar" || chartType === "horizontalBar";
  const grouped = bars && mode === "grouped";
  const percentage = bars && mode === "percentage" && data.segmented;
  const stacked = chartType === "area" || (bars && !grouped);
  let minimum = 0,
    maximum = 0;
  let defined = 0;
  const rows = data.matrix.map((row, ri) => {
    const weight = percentage
      ? row.reduce((sum, v) => sum + Math.abs(v), 0)
      : 1;
    let negative = 0,
      positive = 0;
    return row.map((original, si): PlotMark | null => {
      if (!data.present[ri][si] || !Number.isFinite(original)) return null;
      const value = percentage
        ? weight > 0
          ? (original / weight) * 100
          : 0
        : original;
      const start = stacked ? (value < 0 ? negative : positive) : 0;
      const end = start + value;
      if (!Number.isFinite(end)) return null;
      if (value < 0) negative = end;
      else positive = end;
      minimum = Math.min(minimum, end);
      maximum = Math.max(maximum, end);
      defined++;
      return { row: ri, series: si, original, value, start, end };
    });
  });
  const domain = axisDomain(minimum, maximum, percentage);
  const scale = Math.max(Math.abs(domain.max), Math.abs(domain.min));
  const fraction = (value: number) =>
    Math.max(
      0,
      Math.min(
        1,
        (value / scale - domain.min / scale) /
          (domain.max / scale - domain.min / scale),
      ),
    );
  return { bars, grouped, percentage, rows, defined, fraction, ...domain };
}

function axisDomain(low: number, high: number, percentage: boolean) {
  const span = high - low || 1;
  const power = 10 ** Math.floor(Math.log10(span / 4));
  const unit = [1, 2, 2.5, 5, 10].find((v) => v * power >= span / 4) ?? 10;
  const delta = percentage ? (low < 0 && high > 0 ? 50 : 25) : unit * power;
  if (
    !Number.isFinite(delta) ||
    delta <= 0 ||
    !Number.isFinite(low / delta) ||
    !Number.isFinite(high / delta)
  ) {
    return { min: low, max: high, ticks: Array.from(new Set([low, 0, high])) };
  }
  const countBelow = percentage
    ? low < 0
      ? 100 / delta
      : 0
    : Math.ceil(-low / delta);
  const countAbove = percentage
    ? high > 0 || low === 0
      ? 100 / delta
      : 0
    : Math.ceil(high / delta);
  const above = countAbove || (!countBelow ? 4 : 0);
  const ticks = Array.from(
    { length: countBelow + above + 1 },
    (_, i) => (i - countBelow) * delta,
  );
  if (ticks.some((t) => !Number.isFinite(t)))
    return { min: low, max: high, ticks: Array.from(new Set([low, 0, high])) };
  return { min: ticks[0], max: ticks[ticks.length - 1], ticks };
}
