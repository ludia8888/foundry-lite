import type { WidgetKind } from "../../lib/app-model";
import { ActionFormWidget, ButtonGroupWidget } from "./ActionWidgets";
import {
  AipChatbotWidget,
  DividerWidget,
  MarkdownWidget,
  SectionHeaderWidget,
} from "./ContentWidgets";
import {
  LinksWidget,
  ObjectDetailWidget,
  ObjectLinksWidget,
  ObjectListWidget,
  ObjectSetTitleWidget,
  ObjectTableWidget,
} from "./DisplayWidgets";
import {
  FilterListWidget,
  ObjectDropdownWidget,
  SearchBarWidget,
  StringSelectorWidget,
} from "./InputWidgets";
import {
  BarChartWidget,
  MetricCardWidget,
  PieChartWidget,
  TimelineWidget,
} from "./VizWidgets";
import {
  CalendarWidget,
  KanbanWidget,
  PivotTableWidget,
  StatusTrackerWidget,
} from "./OperationalWidgets";
import { usePageObjects } from "../page-objects";
import { WidgetDataState, type WidgetRuntimeProps } from "./widget-kit";

type WidgetComponent = (props: WidgetRuntimeProps) => React.ReactNode;

export const WIDGET_RENDERERS: Record<WidgetKind, WidgetComponent> = {
  objectTable: ObjectTableWidget,
  objectList: ObjectListWidget,
  objectDetail: ObjectDetailWidget,
  objectSetTitle: ObjectSetTitleWidget,
  links: LinksWidget,
  objectLinks: ObjectLinksWidget,
  metricCard: MetricCardWidget,
  barChart: BarChartWidget,
  pieChart: PieChartWidget,
  timeline: TimelineWidget,
  kanban: KanbanWidget,
  calendar: CalendarWidget,
  statusTracker: StatusTrackerWidget,
  pivotTable: PivotTableWidget,
  filterList: FilterListWidget,
  objectDropdown: ObjectDropdownWidget,
  searchBar: SearchBarWidget,
  stringSelector: StringSelectorWidget,
  buttonGroup: ButtonGroupWidget,
  actionForm: ActionFormWidget,
  markdown: MarkdownWidget,
  sectionHeader: SectionHeaderWidget,
  divider: DividerWidget,
  aipChatbot: AipChatbotWidget,
};

export function WidgetRenderer(props: WidgetRuntimeProps) {
  const { kind, config } = props.widget;
  const isDisplayOnly = [
    "divider",
    "sectionHeader",
    "markdown",
    "aipChatbot",
    "searchBar",
  ].includes(kind);
  const source = usePageObjects(
    isDisplayOnly ? null : (config.objectApiName ?? null),
  );
  const Component = WIDGET_RENDERERS[kind];
  if (!Component) return null;
  if (source.isLoading || source.error) {
    return (
      <WidgetDataState
        isLoading={source.isLoading}
        error={source.error}
        isEmpty={false}
        onRetry={source.reload}
      />
    );
  }
  return <Component {...props} />;
}
