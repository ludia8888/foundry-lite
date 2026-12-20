import type {
  FoundryLiteOntologyActionView,
  FoundryLiteOntologyObjectView,
} from "@foundry-lite/sdk/react";
import {
  AlertTriangle,
  Inbox,
  LayoutGrid,
  LoaderCircle,
  LockKeyhole,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { chartMatches } from "../../lib/aggregate";
import type { AppWidget, VariableFilter } from "../../lib/app-model";
import {
  applyRuntimeFilters,
  applyVariableFilters,
  useRuntimeState,
} from "../../lib/runtime-state";
import { usePageObjects } from "../page-objects";
import { useWorkshopRuntimeDefinition } from "../runtime-application-context";

/**
 * 모든 런타임 위젯 렌더러가 받는 공통 props.
 * 같은 앱 페이지 안에서는 한 객체 조회를 공유하고 위젯별 필터는 따로 적용한다.
 * 선택/필터/검색은 useRuntimeState/useRuntimeDispatch 컨텍스트로 공유한다.
 */
export type WidgetRuntimeProps = {
  widget: AppWidget;
  ontologyVersion?: string;
  objectViewsByApiName: Record<string, FoundryLiteOntologyObjectView>;
  actionViews: readonly FoundryLiteOntologyActionView[];
};

/** Resolve one page snapshot, then apply each widget's own filter variables. */
export function useWidgetObjects(
  objectApiName: string | null,
  variableFilters?: readonly VariableFilter[],
  widgetId?: string,
) {
  const source = usePageObjects(objectApiName);
  const state = useRuntimeState();
  const filtered = applyRuntimeFilters(source.allObjects, state);
  const objects = applyVariableFilters(
    filtered,
    variableFilters,
    state.variables,
  );
  const charts = widgetId
    ? Array.from(state.chartFilters.values()).filter(
        (filter) =>
          filter.objectApiName === objectApiName &&
          filter.targets.includes(widgetId),
      )
    : [];
  if (!charts.length) return { ...source, objects };
  return {
    ...source,
    objects: objects.filter((object) =>
      charts.every((filter) => chartMatches(object, filter)),
    ),
  };
}

export function objectViewFor(
  props: WidgetRuntimeProps,
  objectApiName: string | null,
): FoundryLiteOntologyObjectView | null {
  if (!objectApiName) return null;
  return props.objectViewsByApiName[objectApiName] ?? null;
}

export function actionViewFor(
  props: WidgetRuntimeProps,
  actionApiName: string | null | undefined,
): FoundryLiteOntologyActionView | null {
  if (!actionApiName) return null;
  return (
    props.actionViews.find((view) => view.apiName === actionApiName) ?? null
  );
}

/** 위젯 카드 프레임: 제목 헤더 + 본문. compact/borderless 옵션. */
export function WidgetFrame({
  title,
  subtitle,
  actions,
  children,
  className,
  bodyClassName,
  borderless,
}: {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  borderless?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex min-h-0 flex-col overflow-hidden rounded-2xl bg-white",
        !borderless &&
          "border border-[var(--workshop-line,#d5dce1)] shadow-[0_16px_42px_-36px_rgba(15,23,42,.65)]",
        className,
      )}
    >
      {title || actions ? (
        <div className="flex min-h-12 shrink-0 items-center gap-2 border-b border-[var(--workshop-line,#e4e9ed)] px-4 py-3">
          <span className="min-w-0 flex-1 truncate text-[13px] font-bold tracking-[-.01em] text-[var(--workshop-ink,#1c2127)]">
            {title}
          </span>
          {subtitle ? (
            <span className="shrink-0 text-[10px] font-medium text-muted-foreground">
              {subtitle}
            </span>
          ) : null}
          {actions}
        </div>
      ) : null}
      <div className={cn("min-h-0 flex-1", bodyClassName)}>{children}</div>
    </div>
  );
}

/** 데이터 미바인딩/빈 상태 안내 (Palantir식 중앙 아이콘 + 라벨 + 힌트). */
export function WidgetPlaceholder({
  label,
  hint,
  icon: Icon = LayoutGrid,
}: {
  label: string;
  hint?: string;
  icon?: LucideIcon;
}) {
  return (
    <div className="flex h-full min-h-[140px] flex-col items-center justify-center gap-2.5 p-6 text-center">
      <span className="flex size-11 items-center justify-center rounded-2xl bg-[var(--workshop-subtle,#eef1f4)] text-[#8b97a8]">
        <Icon className="size-5" />
      </span>
      <p className="text-[13px] font-bold text-[#475569]">{label}</p>
      {hint ? (
        <p className="max-w-[300px] text-[12px] leading-5 text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function WidgetDataState({
  isLoading,
  error,
  isEmpty,
  onRetry,
}: {
  isLoading: boolean;
  error: unknown;
  isEmpty: boolean;
  onRetry?: () => void;
}) {
  const definition = useWorkshopRuntimeDefinition();
  const copy = definition.presentation.feedback;
  if (isLoading)
    return (
      <WidgetPlaceholder
        icon={LoaderCircle}
        label={copy.loadingTitle}
        hint={copy.loadingDescription}
      />
    );
  if (error) {
    const isForbidden =
      typeof error === "object" &&
      error !== null &&
      "status" in error &&
      (error as { status?: number }).status === 403;
    return (
      <div className="relative">
        <WidgetPlaceholder
          icon={isForbidden ? LockKeyhole : AlertTriangle}
          label={isForbidden ? copy.forbiddenTitle : copy.errorTitle}
          hint={isForbidden ? copy.forbiddenDescription : copy.errorDescription}
        />
        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-xl bg-[var(--workshop-accent)] px-4 py-2 text-[12px] font-bold text-white"
          >
            다시 시도
          </button>
        ) : null}
      </div>
    );
  }
  if (isEmpty)
    return (
      <WidgetPlaceholder
        icon={Inbox}
        label={copy.emptyTitle}
        hint={copy.emptyDescription}
      />
    );
  return null;
}
