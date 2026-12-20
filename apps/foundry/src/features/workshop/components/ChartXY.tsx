import { useRef, useState, useLayoutEffect } from "react";
import type { ChartType, ChartOptions } from "../lib/app-model";
import {
  type CrossAggregate,
  chartCellKey,
  formatMetricValue,
} from "../lib/aggregate";
import {
  chartLayout,
  type PlotMark,
  type PlotLayout,
} from "../lib/chart-layout";
import { colorForIndex } from "./MiniCharts";

interface ChartXYProps {
  data: CrossAggregate;
  chartType: ChartType;
  xLabel: string;
  yLabel: string;
  options?: ChartOptions;
  additive: boolean;
  selected?: ReadonlySet<string>;
  onToggle?: (key: string) => void;
  onClear?: () => void;
}

function label(value: number) {
  if (value === 0) return "0";
  if (Math.abs(value) < 0.01 || Math.abs(value) >= 1e7)
    return Number(value.toPrecision(3)).toExponential();
  return formatMetricValue(value);
}
function truncate(text: string, max: number) {
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
}
function plotFrame(
  plot: PlotLayout,
  horizontal: boolean,
  series: number,
  available: number,
) {
  const count = plot.rows.length;
  const compact = available > 0 && available < 508;
  const left = horizontal ? (compact ? 72 : 109) : compact ? 56 : 70;
  const top = 21;
  const width = horizontal
    ? compact
      ? Math.max(151, available - left - 52)
      : 347
    : Math.max(
        compact ? available - left - 14 : 396,
        count * Math.max(45, plot.grouped ? series * 30 : 0),
      );
  const height = horizontal
    ? Math.max(154, count * Math.max(42, plot.grouped ? series * 26 : 0))
    : 210;
  const band = (horizontal ? height : width) / Math.max(1, count);
  const groups = plot.grouped ? Math.max(1, series) : 1;
  const thickness = Math.min(
    horizontal ? (compact ? 39 : 32) : 54,
    (band * 0.79) / groups,
  );
  const position = (n: number) =>
    horizontal
      ? left + width * plot.fraction(n)
      : top + height * (1 - plot.fraction(n));
  const mid = (i: number) => (horizontal ? top : left) + band * (i + 0.5);
  const center = (m: PlotMark) =>
    mid(m.row) + (plot.grouped ? (m.series - (groups - 1) / 2) * thickness : 0);
  return {
    horizontal,
    left,
    top,
    width,
    height,
    band,
    position,
    mid,
    center,
    thickness,
    W: left + width + (horizontal ? 52 : 14),
    H: top + height + 46,
  };
}
type Frame = ReturnType<typeof plotFrame>;

function Axes({
  frame: f,
  plot: p,
  data,
  xLabel,
  yLabel,
}: { frame: Frame; plot: PlotLayout } & Pick<
  ChartXYProps,
  "data" | "xLabel" | "yLabel"
>) {
  const {
    horizontal: h,
    mid,
    left: l,
    top: t,
    width: w,
    height: b,
    position: at,
  } = f;
  return (
    <g fontSize="11" fill="#526579">
      {p.ticks.map((tick, i) => (
        <g key={i}>
          <line
            x1={h ? at(tick) : l}
            x2={h ? at(tick) : l + w}
            y1={h ? t : at(tick)}
            y2={h ? t + b : at(tick)}
            stroke={tick === 0 ? "#8899a9" : "#e5ebf0"}
          />
          <text
            x={h ? at(tick) : l - 6}
            y={h ? t + b + 16 : at(tick) + 4}
            textAnchor={h ? "middle" : "end"}
          >
            {label(tick)}
            {p.percentage ? "%" : ""}
          </text>
        </g>
      ))}
      {data.categories.map((category, i) => (
        <text
          key={i}
          x={h ? l - 7 : mid(i)}
          y={h ? mid(i) + 4 : t + b + 16}
          textAnchor={h ? "end" : "middle"}
        >
          <title>{category}</title>
          {truncate(
            category,
            h ? (l < 90 ? 7 : 12) : Math.min(25, Math.floor(f.band / 9)),
          )}
        </text>
      ))}
      <text
        transform={"translate(12 " + (t + b / 2) + ") rotate(-90)"}
        textAnchor="middle"
        fontWeight="500"
      >
        {truncate(h ? xLabel : yLabel, 18)}
      </text>
      <text x={l + w / 2} y={f.H - 4} textAnchor="middle" fontWeight="500">
        {truncate(h ? yLabel : xLabel, 38)}
      </text>
    </g>
  );
}

function Curves({
  plot,
  frame,
  area,
}: {
  plot: PlotLayout;
  frame: Frame;
  area: boolean;
}) {
  const point = (m: PlotMark, v: number) =>
    frame.mid(m.row) + "," + frame.position(v);
  return plot.rows[0]?.map((_, si) => {
    const paths: PlotMark[][] = [];
    let current: PlotMark[] = [];
    for (const row of plot.rows) {
      const mark = row[si];
      if (!mark) {
        current = [];
        continue;
      }
      if (!current.length) paths.push(current);
      current.push(mark);
    }
    return (
      <g key={si} pointerEvents="none">
        {paths.map((path, i) => {
          const upper = path.map((v) => point(v, v.end));
          const color = colorForIndex(si);
          return area ? (
            <polygon
              key={i}
              fill={color}
              fillOpacity={0.4}
              stroke={color}
              strokeWidth={1}
              points={[
                ...upper,
                ...path.map((v) => point(v, v.start)).reverse(),
              ].join(" ")}
            />
          ) : (
            <polyline
              key={i}
              fill="none"
              stroke={color}
              strokeWidth={2}
              points={upper.join(" ")}
            />
          );
        })}
      </g>
    );
  });
}

function MarkShape({
  mark: m,
  frame: f,
  plot: p,
  labels,
}: {
  mark: PlotMark;
  frame: Frame;
  plot: PlotLayout;
  labels: boolean;
}) {
  const { horizontal: h } = f;
  const pos = f.center(m);
  const a = f.position(m.start),
    b = f.position(m.end);
  const size = Math.abs(b - a);
  const fill = colorForIndex(m.series);
  const th = f.thickness * (p.grouped ? 0.91 : 1);
  const origin = Math.min(a, b);
  const text = label(m.value) + (p.percentage ? "%" : "");
  const space = 6.4 * text.length + 6;
  const multi =
    p.bars && !p.grouped && p.rows[m.row].filter((v) => v !== null).length > 1;
  const inside = multi && size >= (h ? space : 18) && th >= (h ? 13 : space);
  const visible =
    labels && (inside || (!multi && (!p.bars || h || th >= space - 4)));
  const sign = m.value < 0 ? -1 : 1;
  const baseline = inside ? (a + b) / 2 : b + sign * (h ? 5 : -12);
  return (
    <>
      {p.bars ? (
        <rect
          x={h ? origin : pos - th / 2}
          y={h ? pos - th / 2 : origin}
          width={h ? Math.max(size, 0.8) : th}
          height={h ? th : Math.max(size, 0.8)}
          rx={multi ? 0 : 1.5}
          fill={fill}
        />
      ) : (
        <circle cx={pos} cy={b} r={4.2} fill={fill} />
      )}
      {visible ? (
        <text
          x={h ? baseline : pos}
          y={(h ? pos : baseline) + 3.5}
          textAnchor={h && !inside ? (sign > 0 ? "start" : "end") : "middle"}
          fontSize={10.5}
          fontWeight={600}
          stroke="none"
          fill={inside ? "white" : "#273d54"}
          pointerEvents="none"
        >
          {text}
        </text>
      ) : null}
      {!p.bars ? (
        <circle cx={pos} cy={b} r={9} fill="transparent" stroke="none" />
      ) : size < 4 && !multi ? (
        <rect
          x={h ? origin - 4 : pos - th / 2}
          y={h ? pos - th / 2 : origin - 4}
          width={h ? 10 : th}
          height={h ? th : 10}
          fill="transparent"
          stroke="none"
        />
      ) : null}
    </>
  );
}

/** Only additive, one-sided multi-segment stacks have a meaningful outer total. */
function StackTotals({ plot, frame }: { plot: PlotLayout; frame: Frame }) {
  if (!plot.bars || plot.grouped || plot.percentage) return null;
  return plot.rows.map((row, i) => {
    const values = row.filter((m): m is PlotMark => m !== null);
    if (
      values.length < 2 ||
      (values.some((v) => v.value < 0) && values.some((v) => v.value > 0))
    )
      return null;
    const total = values.reduce((sum, v) => sum + v.value, 0);
    const at = frame.position(total),
      mid = frame.mid(i);
    const sign = total < 0 ? -1 : 1;
    return (
      <text
        key={i}
        x={frame.horizontal ? at + 5 * sign : mid}
        y={frame.horizontal ? mid + 3 : at - 12 * sign + 3}
        textAnchor={frame.horizontal ? (sign < 0 ? "end" : "start") : "middle"}
        fontSize={11}
        fontWeight={600}
        fill="#273d54"
        pointerEvents="none"
      >
        {label(total)}
      </text>
    );
  });
}

export function ChartXY({
  data,
  chartType,
  xLabel,
  yLabel,
  options,
  additive,
  selected,
  onToggle,
  onClear,
}: ChartXYProps) {
  const holder = useRef<HTMLDivElement>(null);
  const [available, measure] = useState(0);
  useLayoutEffect(() => {
    const element = holder.current;
    if (!element) return;
    const update = () => measure(element.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const legend = options?.legendPosition ?? "bottom";
  const plot = chartLayout(data, chartType, options?.segmentMode ?? "stacked");
  const frame = plotFrame(
    plot,
    chartType === "horizontalBar",
    data.series.length,
    available,
  );
  const selectedCount = selected?.size ?? 0;
  const chartTitle = xLabel + " 기준 " + yLabel;
  const marks = plot.rows.flatMap((row) =>
    row.filter((m): m is PlotMark => m !== null),
  );
  const active = (m: PlotMark) =>
    chartCellKey(data.categoryKeys[m.row], data.seriesKeys[m.series]);
  const visible = marks.filter((m) => selected?.has(active(m))).length;
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      {onToggle ? (
        <div className="flex flex-wrap items-center justify-between gap-1 rounded-md bg-[#eff5fa] px-2.5 py-1.5 text-[11px] text-[#294d6f]">
          <span role="status">
            {selectedCount
              ? selectedCount +
                "개 선택" +
                (visible < selectedCount
                  ? " · 현재 범위 밖 " + (selectedCount - visible) + "개"
                  : "")
              : plot.bars
                ? "막대를 눌러 연결된 항목을 필터링하세요"
                : "점을 눌러 연결된 항목을 필터링하세요"}
          </span>
          <button
            type="button"
            onClick={onClear}
            disabled={!selectedCount}
            className="rounded px-1.5 py-1 font-semibold text-[#175fa5] hover:bg-white disabled:text-[#7d8e9c]"
          >
            선택 해제
          </button>
        </div>
      ) : null}
      <div
        className={
          legend === "right"
            ? "flex flex-col gap-2 sm:flex-row sm:items-start"
            : "flex flex-col gap-2"
        }
      >
        <div ref={holder} className="min-w-0 flex-1">
          {plot.defined === 0 ? (
            <div className="flex h-40 items-center justify-center rounded border border-dashed border-[#d5dce1] text-[11px] text-muted-foreground">
              집계할 데이터가 없습니다.
            </div>
          ) : (
            <div className="max-h-[380px] overflow-auto">
              <svg
                viewBox={"0 0 " + frame.W + " " + frame.H}
                className="mx-auto block"
                style={{
                  width: "100%",
                  maxWidth: frame.W * 1.32,
                  minWidth:
                    available && frame.W > available ? frame.W : undefined,
                }}
                role={onToggle ? "group" : "img"}
                aria-label={chartTitle}
              >
                <Axes
                  frame={frame}
                  plot={plot}
                  data={data}
                  xLabel={xLabel}
                  yLabel={yLabel}
                />
                {chartType === "line" || chartType === "area" ? (
                  <Curves
                    plot={plot}
                    frame={frame}
                    area={chartType === "area"}
                  />
                ) : null}
                {marks.map((m) => {
                  const key = active(m),
                    checked = !!selected?.has(key);
                  const name = [
                    data.categories[m.row],
                    ...(data.segmented ? [data.series[m.series]] : []),
                    label(m.original) +
                      (plot.percentage ? " (" + label(m.value) + "%)" : ""),
                  ].join(" · ");
                  return (
                    <g
                      key={key}
                      role={onToggle ? "button" : undefined}
                      tabIndex={onToggle ? 0 : undefined}
                      aria-pressed={onToggle ? checked : undefined}
                      aria-label={name}
                      className={
                        onToggle
                          ? "cursor-pointer outline-none hover:opacity-100 focus-visible:stroke-[#06213d] focus-visible:stroke-[3]"
                          : undefined
                      }
                      opacity={selectedCount && !checked ? 0.36 : 1}
                      stroke={checked ? "#142d48" : "none"}
                      strokeWidth={2}
                      onClick={onToggle ? () => onToggle(key) : undefined}
                      onKeyDown={
                        onToggle
                          ? (e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                if (!e.repeat) onToggle(key);
                              }
                            }
                          : undefined
                      }
                    >
                      <title>{name}</title>
                      <MarkShape
                        mark={m}
                        frame={frame}
                        plot={plot}
                        labels={options?.showLabels ?? true}
                      />
                    </g>
                  );
                })}
                {additive && options?.showLabels !== false ? (
                  <StackTotals frame={frame} plot={plot} />
                ) : null}
              </svg>
            </div>
          )}
        </div>
        {data.segmented && legend !== "hidden" ? (
          <ul
            aria-label="범례"
            data-position={legend}
            className={
              "flex flex-wrap justify-center gap-x-4 gap-y-1 px-2 " +
              (legend === "top"
                ? "order-first"
                : legend === "right"
                  ? "sm:w-28 sm:flex-col sm:rounded-sm sm:border sm:py-2"
                  : "")
            }
          >
            {data.series.map((s, i) => (
              <li
                key={data.seriesKeys[i]}
                className="flex min-w-0 items-center gap-1.5 text-[11px]"
              >
                <span
                  className="size-2.5 shrink-0 rounded-[2px]"
                  style={{ backgroundColor: colorForIndex(i) }}
                />
                <span className="break-all text-[#404854]">{s}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {plot.percentage ? (
        <div className="text-center text-[10px] text-muted-foreground">
          항목별 절댓값 합계를 100%로 표시합니다.
        </div>
      ) : null}
    </div>
  );
}
