import type {
  AppDefinition,
  AppWidget,
  WidgetConfig,
  ChartOptions,
  SegmentMode,
} from "../lib/app-model";
import { widgetDefinition } from "../lib/widget-catalog";

type Props = {
  definition: AppDefinition;
  widget: AppWidget;
  patch: (changes: Partial<WidgetConfig>) => void;
};

const modes = { stacked: "누적", grouped: "나란히", percentage: "비율" };
const outputs = new Set([
  "objectTable",
  "objectList",
  "metricCard",
  "pivotTable",
  "pieChart",
]);

export function ChartSettings({ definition, widget, patch }: Props) {
  const {
    chartType = "bar",
    seriesProperty,
    objectApiName,
    groupByProperty,
  } = widget.config;
  const options = widget.config.chartOptions ?? {
    segmentMode: "stacked",
    showLabels: true,
    filterWidgetIds: [],
  };
  const update = (changes: Partial<ChartOptions>) =>
    patch({ chartOptions: { ...options, ...changes } });
  const targets = new Set(options.filterWidgetIds);
  const currentPage = definition.pages.find((p) =>
    p.sections.some((s) => s.widgets.some((w) => w.id === widget.id)),
  );
  const available =
    currentPage?.sections
      .flatMap((s) => s.widgets)
      .filter(
        (w) =>
          outputs.has(w.kind) &&
          objectApiName &&
          w.config.objectApiName === objectApiName,
      ) ?? [];
  const unavailable = Array.from(targets).filter(
    (id) => !available.some((w) => w.id === id),
  );
  const toggle = (id: string) => {
    if (!targets.delete(id)) targets.add(id);
    update({ filterWidgetIds: [...targets] });
  };
  const bars = chartType === "bar" || chartType === "horizontalBar";
  return (
    <section
      aria-label="차트 표시 및 선택"
      className="space-y-3 border-t border-[#e1e6eb] pt-3 text-[12px]"
    >
      {bars ? (
        <div>
          <div className="mb-1.5 font-semibold">막대 표시</div>
          <div className="flex rounded-md border p-0.5">
            {(Object.keys(modes) as SegmentMode[]).map((mode) => (
              <button
                type="button"
                key={mode}
                aria-pressed={options.segmentMode === mode}
                onClick={() => update({ segmentMode: mode })}
                className="flex-1 rounded px-1 py-1.5 hover:bg-slate-100 aria-pressed:bg-[#e3f1ff] aria-pressed:font-bold aria-pressed:text-[#215fa0]"
              >
                {modes[mode]}
              </button>
            ))}
          </div>
          {!seriesProperty ? (
            <p className="mt-1 text-[11px] text-muted-foreground">
              두 번째 기준을 고르면 막대를 나누어 볼 수 있습니다.
            </p>
          ) : null}
        </div>
      ) : null}
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={options.showLabels}
          onChange={(e) => update({ showLabels: e.target.checked })}
        />
        값 표시
      </label>
      <label className="flex items-center justify-between gap-2">
        범례 위치
        <select
          aria-label="범례 위치"
          className="rounded border bg-white px-2 py-1.5"
          value={options.legendPosition ?? "bottom"}
          onChange={(e) =>
            update({
              legendPosition: e.target.value as ChartOptions["legendPosition"],
            })
          }
        >
          <option value="top">위</option>
          <option value="bottom">아래</option>
          <option value="right">오른쪽</option>
          <option value="hidden">숨김</option>
        </select>
      </label>
      <fieldset className="space-y-2">
        <legend className="font-semibold">선택한 구간으로 필터링</legend>
        <p className="text-[11px] leading-4 text-muted-foreground">
          같은 페이지에서 차트 선택을 따라갈 표, 목록, 지표 또는 비중 차트를
          고르세요.
        </p>
        {!available.length ? (
          <p className="rounded bg-slate-50 p-2 text-[11px]">
            같은 데이터를 쓰는 화면 요소가 없습니다.
          </p>
        ) : null}
        {available.map((w) => (
          <label className="flex items-center gap-2" key={w.id}>
            <input
              type="checkbox"
              checked={targets.has(w.id)}
              onChange={() => toggle(w.id)}
            />
            <span className="min-w-0 break-words">
              {w.config.title || widgetDefinition(w.kind).label}
            </span>
          </label>
        ))}
        {targets.size && !groupByProperty ? (
          <p role="alert" className="text-amber-800">
            게시하기 전에 묶어서 볼 기준을 고르세요.
          </p>
        ) : null}
        {unavailable.length ? (
          <div role="alert" className="rounded bg-amber-50 p-2 text-amber-900">
            연결할 수 없는 항목 {unavailable.length}개
            <button
              type="button"
              className="ml-2 underline"
              onClick={() =>
                update({
                  filterWidgetIds: options.filterWidgetIds.filter(
                    (id) => !unavailable.includes(id),
                  ),
                })
              }
            >
              연결 해제
            </button>
          </div>
        ) : null}
      </fieldset>
    </section>
  );
}
