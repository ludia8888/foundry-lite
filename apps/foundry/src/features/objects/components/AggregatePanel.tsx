import type { ObjectFilter } from "@foundry-lite/sdk";
import type { FoundryLiteOntologyObjectView as View } from "@foundry-lite/sdk/react";
import {
  ArrowDown,
  ArrowUp,
  ChevronsLeftRight,
  GripVertical,
  Link2,
  Plus,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import {
  availableLinks,
  categories,
  defaultCharts,
  makeChart,
} from "../lib/chart-series";
import {
  numericProperties,
  type ChartSpec,
  type FilterPill,
} from "../lib/explorer-model";
import { ChartData } from "./ChartData";
import { LinkDistributionCard } from "./LinkDistributionCard";

type Props = {
  objectView: View;
  objectViewsByApiName: Record<string, View>;
  primary?: ObjectFilter;
  secondary?: ObjectFilter;
  color?: string;
  dataVersion: number;
  charts?: ChartSpec[];
  onChange: (charts: ChartSpec[]) => void;
  onAdd: (pills: FilterPill[]) => void;
  onLink: (
    typeName: string,
    link: string,
    sourceFilter: ObjectFilter | undefined,
    pills: FilterPill[],
  ) => void;
};
const selectStyle =
  "min-w-0 max-w-36 cursor-pointer rounded border-none bg-transparent py-1 pr-1 text-[12px] font-semibold text-[#215db0] hover:bg-[#e5edf5]";
const buttonStyle = "rounded p-1 hover:bg-[#edf0f2] disabled:text-slate-300";

function Settings({
  view,
  chart,
  onChange,
}: {
  view: View;
  chart: ChartSpec;
  onChange: (chart: ChartSpec) => void;
}) {
  const properties = categories(view);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-[#e4e9ed] bg-[#f6f8fa] px-3 py-1.5 text-xs">
      <span>측정</span>
      <select
        className={selectStyle}
        aria-label="측정 방식"
        value={chart.metric ?? "count"}
        onChange={(e) => {
          const metric = e.currentTarget.value;
          onChange({
            ...chart,
            metric,
            stackBy:
              metric === "count" || metric.startsWith("sum:")
                ? chart.stackBy
                : undefined,
          });
        }}
      >
        <option value="count">객체 수</option>
        {numericProperties(view).map((prop) => (
          <optgroup key={prop.apiName} label={prop.displayName}>
            {Object.entries({
              sum: "합계",
              avg: "평균",
              min: "최솟값",
              max: "최댓값",
            }).map(([fn, label]) => (
              <option key={fn} value={fn + ":" + prop.apiName}>
                {label} · {prop.displayName}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <span>그룹 기준</span>
      <select
        className={selectStyle}
        aria-label="그룹 기준"
        value={chart.property}
        onChange={(e) =>
          onChange({
            ...chart,
            property: e.target.value,
            stackBy:
              e.target.value === chart.stackBy ? undefined : chart.stackBy,
          })
        }
      >
        {properties.map((p) => (
          <option key={p.apiName} value={p.apiName}>
            {p.displayName}
          </option>
        ))}
      </select>
      {chart.kind === "bar" &&
        (!chart.metric ||
          chart.metric === "count" ||
          chart.metric.startsWith("sum:")) && (
          <>
            <span>세분화</span>
            <select
              className={selectStyle}
              aria-label="세분화"
              value={chart.stackBy ?? ""}
              onChange={(e) =>
                onChange({ ...chart, stackBy: e.target.value || undefined })
              }
            >
              <option value="">없음</option>
              {properties
                .filter((p) => p.apiName !== chart.property)
                .map((p) => (
                  <option key={p.apiName} value={p.apiName}>
                    {p.displayName}
                  </option>
                ))}
            </select>
          </>
        )}
      {chart.kind !== "linked" && (
        <select
          className={cn(selectStyle, "ml-auto")}
          aria-label="차트 유형"
          value={chart.kind}
          onChange={(e) =>
            onChange({
              ...chart,
              kind: e.target.value === "bar" ? "bar" : "distribution",
              stackBy: undefined,
            })
          }
        >
          <option value="bar">세로 막대</option>
          <option value="distribution">가로 막대</option>
        </select>
      )}
    </div>
  );
}

function ChartPicker({
  view,
  views,
  onAdd,
}: {
  view: View;
  views: Record<string, View>;
  onAdd: (chart: ChartSpec) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const groups = [{ target: view, link: "" }, ...availableLinks(view, views)];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex min-h-28 items-center justify-center gap-1.5 rounded border border-dashed border-[#aebac5] bg-white/50 text-sm font-medium text-[#215db0] hover:border-[#2d72d2] hover:bg-[#edf4fa]"
        >
          <Plus size={16} />
          차트 추가
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-2">
        <input
          aria-label="차트 속성 검색"
          className="mb-2 w-full rounded border p-2 text-sm"
          placeholder="속성 또는 연결된 유형 검색"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="max-h-64 overflow-auto">
          {groups.map(({ target, link }) => (
            <div key={link}>
              <div className="flex items-center gap-1 px-2 py-1 text-xs font-semibold text-muted-foreground">
                {link && <Link2 size={12} />}
                {target.displayName} {link && "· " + link}
              </div>
              {categories(target)
                .filter((p) =>
                  [p.displayName, p.apiName, target.displayName, link]
                    .join(" ")
                    .toLowerCase()
                    .includes(search.toLowerCase()),
                )
                .map((p) => (
                  <button
                    type="button"
                    className="block w-full rounded px-2 py-1.5 text-left text-[13px] hover:bg-accent"
                    key={p.apiName}
                    onClick={() => {
                      const spec = makeChart(
                        p.apiName,
                        link ? "linked" : "distribution",
                      );
                      onAdd(
                        link ? { ...spec, link, target: target.apiName } : spec,
                      );
                      setOpen(false);
                      setSearch("");
                    }}
                  >
                    {p.displayName}
                  </button>
                ))}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function AggregatePanel({
  objectView,
  objectViewsByApiName,
  primary,
  secondary,
  color,
  dataVersion,
  charts,
  onChange,
  onAdd,
  onLink,
}: Props) {
  const defaults = useMemo(
    () => defaultCharts(objectView, objectViewsByApiName),
    [objectView, objectViewsByApiName],
  );
  const layout = charts ?? defaults;
  const [drag, setDrag] = useState<number | null>(null);
  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= layout.length) return;
    const next = [...layout];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
  }
  return (
    <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-2">
      {layout.map((chart, index) => {
        const view = chart.target
          ? objectViewsByApiName[chart.target]
          : objectView;
        const change = (value: ChartSpec) =>
          onChange(layout.map((c, i) => (i === index ? value : c)));
        const remove = () => onChange(layout.filter((_, i) => i !== index));
        if (!view)
          return (
            <button key={chart.id} onClick={remove} className="p-3 text-xs">
              연결할 수 없는 차트 삭제
            </button>
          );
        const label =
          view.properties.find((p) => p.apiName === chart.property)
            ?.displayName ?? chart.property;
        return (
          <section
            key={chart.id}
            aria-label={`${view.displayName} ${label} 차트`}
            className={cn(
              "group min-w-0 overflow-hidden rounded border border-[#d8dfe6] bg-white shadow-[0_1px_2px_rgba(17,20,24,0.04)]",
              chart.wide && "xl:col-span-2",
              drag === index && "opacity-50",
            )}
            onDragOver={(e) => {
              if (drag !== null) e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (drag !== null) move(drag, index);
              setDrag(null);
            }}
          >
            <div className="flex h-10 items-center gap-1 border-b border-[#e4e9ed] px-2 text-[#5f6b7c]">
              <div
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/plain", chart.id);
                  setDrag(index);
                }}
                onDragEnd={() => setDrag(null)}
                className="flex min-w-0 flex-1 cursor-grab items-center gap-1.5 py-2"
              >
                <GripVertical size={14} className="shrink-0 text-slate-400" />
                {chart.link && (
                  <>
                    <Link2 size={14} />
                    <span className="text-xs">{view.displayName}</span>
                    <span>›</span>
                  </>
                )}
                <h3 className="truncate text-[14px] font-bold text-[#1c2127]">
                  {label}
                </h3>
              </div>
              <div className="flex items-center opacity-60 group-focus-within:opacity-100 group-hover:opacity-100">
                <button
                  type="button"
                  className={buttonStyle}
                  aria-label="차트 위로"
                  disabled={!index}
                  onClick={() => move(index, index - 1)}
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  type="button"
                  className={buttonStyle}
                  aria-label="차트 아래로"
                  disabled={index === layout.length - 1}
                  onClick={() => move(index, index + 1)}
                >
                  <ArrowDown size={14} />
                </button>
                <button
                  type="button"
                  className={buttonStyle}
                  title={chart.wide ? "차트 폭 줄이기" : "차트 폭 늘리기"}
                  onClick={() => change({ ...chart, wide: !chart.wide })}
                >
                  <ChevronsLeftRight size={14} />
                </button>
                <button
                  type="button"
                  className={buttonStyle}
                  aria-label="차트 삭제"
                  onClick={remove}
                >
                  <X size={14} />
                </button>
              </div>
            </div>
            <Settings view={view} chart={chart} onChange={change} />
            {chart.kind === "linked" && chart.link ? (
              <LinkDistributionCard
                fromTypeName={objectView.apiName}
                target={view}
                linkApiName={chart.link}
                primary={primary}
                secondary={secondary}
                isComparing={!!color}
                dataVersion={dataVersion}
              >
                {(left, right) => (
                  <ChartData
                    view={view}
                    chart={chart}
                    primary={left}
                    secondary={right}
                    color={color}
                    dataVersion={dataVersion}
                    onSelect={(pills, side) =>
                      onLink(
                        view.apiName,
                        chart.link!,
                        side ? secondary : primary,
                        pills,
                      )
                    }
                  />
                )}
              </LinkDistributionCard>
            ) : (
              <ChartData
                view={view}
                chart={chart}
                primary={primary}
                secondary={secondary}
                color={color}
                dataVersion={dataVersion}
                onSelect={onAdd}
              />
            )}
          </section>
        );
      })}
      <ChartPicker
        view={objectView}
        views={objectViewsByApiName}
        onAdd={(chart) => onChange([...layout, chart])}
      />
    </div>
  );
}
