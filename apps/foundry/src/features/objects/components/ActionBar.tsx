import type { FoundryLiteOntologyActionView } from "@foundry-lite/sdk/react";
import {
  BarChart3,
  ChevronDown,
  Database,
  LayoutGrid,
  Menu,
  SlidersHorizontal,
  Radio,
  RotateCw,
  Undo2,
  Redo2,
} from "lucide-react";
import { useState, type ComponentPropsWithRef } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { SelectionMenu } from "./SelectionMenu";

export type ExploreViewTab = "explore" | "results";

interface ActionBarProps {
  resultCount: number | null;
  onLayout: (mode: "default" | "one" | "two") => void;
  isCustomized: boolean;
  viewTab: ExploreViewTab;
  onViewTabChange: (tab: ExploreViewTab) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  actions: FoundryLiteOntologyActionView[];
  ontologyVersion?: string;
  onReloadCatalog: () => void;
  sqlOpen: boolean;
  onAnalyze?: () => void;
  onRunAction: (action: FoundryLiteOntologyActionView) => void;
  onSaveList: () => void;
  selectedCount: number;
  onExportCsv: () => void;
  canExport: boolean;
  isLive: boolean;
  onLiveChange: (isLive: boolean) => void;
  isStreaming: boolean;
  liveSummary: string | null;
  onRefresh: () => void;
}

function OutlineMenuButton({
  label,
  ...props
}: { label: string } & ComponentPropsWithRef<"button">) {
  return (
    <button
      type="button"
      className="flex h-8 items-center gap-1.5 rounded border border-[#c5cdd4] bg-white px-3 text-[13px] font-medium text-[#1c2127] hover:bg-[#f6f8fa]"
      {...props}
    >
      {label}
      <ChevronDown className="size-3.5 text-[#5f6b7c] max-[380px]:hidden" />
    </button>
  );
}

/** 액션 바 (3행): undo/redo + 레이아웃 + 결과 카운트 필 + 탐색/결과 탭 + 액션·열기·내보내기. */
export function ActionBar({
  resultCount,
  onLayout,
  isCustomized,
  viewTab,
  onViewTabChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  actions,
  ontologyVersion,
  onReloadCatalog,
  sqlOpen,
  onAnalyze,
  onRunAction,
  selectedCount,
  onSaveList,
  onExportCsv,
  canExport,
  isLive,
  onLiveChange,
  isStreaming,
  liveSummary,
  onRefresh,
}: ActionBarProps) {
  const [tools, toggleTools] = useState(false);
  return (
    <div className="relative flex shrink-0 items-center gap-1 border-b border-[#d5dce1] bg-white px-2 whitespace-nowrap max-lg:flex-wrap max-lg:py-1 lg:h-10">
      <span className="flex h-7 items-center lg:order-2 rounded border border-[#accdea] bg-[#edf4fa] px-3 text-[13px] font-semibold text-[#215db0]">
        {resultCount == null
          ? "집계 중"
          : resultCount.toLocaleString("ko-KR") + "개 결과"}
      </span>
      <div className="pointer-events-none flex h-8 lg:order-3 flex-1 items-stretch justify-center gap-4 lg:h-full lg:gap-5">
        {(
          [
            { id: "explore", label: "탐색", icon: BarChart3 },
            { id: "results", label: "결과", icon: Menu },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onViewTabChange(tab.id)}
            className={cn(
              "pointer-events-auto relative flex items-center gap-1.5 text-[14px]",
              viewTab === tab.id
                ? "font-semibold text-[#215db0]"
                : "font-medium text-[#1c2127] hover:text-[#215db0]",
            )}
          >
            <tab.icon className="size-4" />
            {tab.label}
            {viewTab === tab.id ? (
              <span className="absolute inset-x-0 bottom-0 h-[3px] rounded-t bg-[#2d72d2]" />
            ) : null}
          </button>
        ))}
      </div>
      <button
        type="button"
        aria-label="탐색 도구"
        aria-expanded={tools}
        className={cn(
          "rounded p-2 sm:hidden",
          tools || isLive ? "bg-blue-50 text-blue-700" : "text-slate-600",
        )}
        onClick={() => toggleTools(!tools)}
      >
        <SlidersHorizontal size={15} />
      </button>
      <div className="flex min-w-0 items-center gap-1 max-lg:flex-wrap max-lg:order-last max-lg:basis-full lg:contents max-lg:[&>*]:shrink-0">
        <div className={cn("contents", !tools && "max-sm:hidden")}>
          <button
            type="button"
            aria-label="필터 되돌리기"
            disabled={!canUndo}
            className="flex size-8 items-center justify-center rounded text-[#404854] hover:bg-[#f0f3f5] disabled:text-[#c5cdd4]"
            onClick={onUndo}
          >
            <Undo2 className="size-4" />
          </button>
          <button
            type="button"
            aria-label="필터 다시 실행"
            disabled={!canRedo}
            className="flex size-8 items-center justify-center rounded text-[#404854] hover:bg-[#f0f3f5] disabled:text-[#c5cdd4]"
            onClick={onRedo}
          >
            <Redo2 className="size-4" />
          </button>
          <span className="mx-1 h-5 w-px bg-[#d5dce1]" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex h-8 items-center gap-1.5 rounded px-2 text-[13px] text-[#1c2127] hover:bg-[#f0f3f5]"
              >
                <LayoutGrid className="size-4 text-[#5f6b7c]" />
                레이아웃{" "}
                <span className="font-semibold">
                  {isCustomized ? "사용자 지정" : "기본"}
                </span>
                <ChevronDown className="size-3.5 text-[#5f6b7c]" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuLabel className="text-xs">
                레이아웃
              </DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => onLayout("one")}>
                한 열로 정렬
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onLayout("two")}>
                두 열로 정렬
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onLayout("default")}>
                기본 차트 복원
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="mx-1 h-5 w-px bg-[#d5dce1]" />
        </div>
        <div className="relative z-10 ml-auto flex items-center gap-2 max-lg:[&>button]:px-2 lg:order-4 max-sm:justify-between max-sm:w-full max-sm:flex-wrap max-sm:gap-1">
          <label
            className={cn(
              "flex items-center gap-1.5 text-[11px] text-muted-foreground",
              !tools && "max-sm:hidden",
            )}
          >
            <Radio
              className={cn(
                "size-3.5",
                isStreaming && "animate-pulse text-success",
              )}
            />
            실시간
            <Switch
              checked={isLive}
              onCheckedChange={onLiveChange}
              aria-label="실시간 구독"
            />
          </label>
          {liveSummary ? (
            <span
              className={cn(
                "font-mono text-[10px] text-muted-foreground",
                !tools && "max-sm:hidden",
              )}
            >
              {liveSummary}
            </span>
          ) : null}
          <button
            type="button"
            aria-label="결과 새로고침"
            className="flex size-8 items-center justify-center rounded text-[#404854] hover:bg-[#f0f3f5]"
            onClick={onRefresh}
          >
            <RotateCw className="size-4" />
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <OutlineMenuButton
                label="액션"
                disabled={!canExport || (!selectedCount && !resultCount)}
              />
            </DropdownMenuTrigger>
            <SelectionMenu
              actions={actions}
              version={ontologyVersion}
              onReload={onReloadCatalog}
              count={selectedCount || resultCount || 0}
              selected={!!selectedCount}
              onSelect={onRunAction}
              onSaveList={onSaveList}
            />
          </DropdownMenu>
          {onAnalyze && (
            <button
              className={cn(
                "inline-flex h-8 shrink-0 items-center gap-1.5 rounded border px-2 text-xs font-medium hover:bg-blue-50",
                sqlOpen
                  ? "border-blue-400 bg-blue-50 text-blue-800"
                  : "border-[#bcc5ce] text-[#293742]",
              )}
              type="button"
              aria-controls={sqlOpen ? "explorer-sql-panel" : undefined}
              aria-expanded={sqlOpen}
              onClick={onAnalyze}
            >
              <Database size={13} className="text-[#2d72d2]" /> SQL로 분석
            </button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <OutlineMenuButton label="내보내기" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                disabled={!canExport}
                className="text-xs"
                onSelect={onExportCsv}
              >
                CSV 다운로드 (현재 페이지)
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </div>
  );
}
