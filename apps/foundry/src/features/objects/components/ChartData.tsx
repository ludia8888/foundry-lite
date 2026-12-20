import type { ObjectFilter } from "@foundry-lite/sdk";
import {
  useFoundryLiteClient,
  type FoundryLiteOntologyObjectView as View,
} from "@foundry-lite/sdk/react";

import { ErrorState } from "@/components/shared/ErrorState";
import { LoadingState } from "@/components/shared/LoadingState";
import { useScreenQuery } from "@/lib/use-screen-query";

import {
  metricRequest,
  seriesFor,
  chartPill,
  type ChartSlice,
} from "../lib/chart-series";
import type { ChartSpec, FilterPill } from "../lib/explorer-model";
import { DistributionRows } from "./DistributionRows";
import { StackedBarCard } from "./StackedBarCard";

type ChartDataProps = {
  view: View;
  chart: ChartSpec;
  primary?: ObjectFilter;
  secondary?: ObjectFilter;
  color?: string;
  dataVersion: number;
  onSelect: (pills: FilterPill[], side: number) => void;
};

function useSeries(
  view: View,
  chart: ChartSpec,
  where: ObjectFilter | undefined,
  version: number,
  enabled: boolean,
) {
  const client = useFoundryLiteClient();
  const groupBy = chart.stackBy
    ? [chart.property, chart.stackBy]
    : [chart.property];
  const request = {
    select: metricRequest(chart.metric),
    groupBy,
    filter: where,
  };
  return useScreenQuery(
    ["chart", view.apiName, request, version],
    () => client.objects.generic.aggregate(view.apiName, request),
    { enabled },
  );
}

export function ChartData({
  view,
  chart,
  primary,
  secondary,
  color,
  dataVersion,
  onSelect,
}: ChartDataProps) {
  const left = useSeries(view, chart, primary, dataVersion, true);
  const right = useSeries(view, chart, secondary, dataVersion, !!color);
  if (left.error)
    return (
      <ErrorState error={left.error} className="m-3" onRetry={left.reload} />
    );
  if (right.error)
    return (
      <ErrorState error={right.error} className="m-3" onRetry={right.reload} />
    );
  if (left.isLoading || right.isLoading)
    return <LoadingState rowCount={4} className="p-4" />;
  const series = seriesFor(
    chart,
    left.data?.groups ?? [],
    right.data?.groups ?? [],
  );
  const Values = chart.kind === "bar" ? StackedBarCard : DistributionRows;
  function select(part: ChartSlice, side: number) {
    const field = chartPill(view, chart.property, part.raw);
    const stack = chart.stackBy
      ? chartPill(view, chart.stackBy, part.split)
      : null;
    if (field) onSelect(stack ? [field, stack] : [field], side);
  }
  return (
    <>
      {series.length ? (
        <Values
          series={series}
          property={chart.property}
          color={color}
          onSelect={select}
        />
      ) : (
        <p className="p-6 text-center text-xs text-muted-foreground">
          선택한 조건에 맞는 객체가 없습니다.
        </p>
      )}
      <div className="flex justify-between border-t border-[#eef1f4] px-4 py-1.5 text-[11px] text-muted-foreground">
        <span>
          {series.length}개 그룹 ·{" "}
          {chart.kind === "linked"
            ? "선택하면 연결된 객체 열기"
            : "선택하면 필터 추가"}
        </span>
        <details>
          <summary className="cursor-pointer list-none text-[#5f6b7c]">
            집계 정보
          </summary>
          <span className="font-mono">objects.generic.aggregate</span>
        </details>
      </div>
    </>
  );
}
