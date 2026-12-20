import { useEffect, useRef } from "react";
import type { FoundryLiteOntologyObjectView } from "@foundry-lite/sdk/react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { ExplorationMenu } from "./ExplorationMenu";
import { CirclePlus, Search, X } from "lucide-react";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import { objectTypeIconClass, type Exploration } from "../lib/explorer-model";

interface ExplorationTabBarProps {
  objectViews: FoundryLiteOntologyObjectView[];
  explorations: Exploration[];
  activeExplorationId: string | null;
  onSelectExploration: (explorationId: string) => void;
  onOpenExploration: (typeName: string) => void;
  onCloseExploration: (explorationId: string) => void;
  onOpenObjectSets: () => void;
  onHome: () => void;
}

function TypeIcon({
  apiName,
  className,
}: {
  apiName: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "flex size-[18px] shrink-0 items-center justify-center rounded-[3px] text-[10px] font-bold text-white",
        objectTypeIconClass(apiName),
        className,
      )}
    >
      {apiName.slice(0, 1).toUpperCase()}
    </span>
  );
}

function TypePickerContent({
  objectViews,
  onOpenExploration,
}: {
  objectViews: FoundryLiteOntologyObjectView[];
  onOpenExploration: (typeName: string) => void;
}) {
  return (
    <>
      <div className="section-label px-2 py-1.5">객체 타입 선택</div>
      {objectViews.length === 0 ? (
        <div className="px-2 py-2 text-xs text-muted-foreground">
          온톨로지에 객체 타입이 없습니다.
        </div>
      ) : (
        objectViews.map((view) => (
          <PopoverPrimitive.Close asChild key={view.apiName}>
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-accent"
              onClick={() => onOpenExploration(view.apiName)}
            >
              <TypeIcon apiName={view.apiName} />
              <span className="flex-1 truncate">{view.displayName}</span>
              <span className="font-mono text-[10px] text-muted-foreground">
                속성 {view.propertyCount}
              </span>
            </button>
          </PopoverPrimitive.Close>
        ))
      )}
    </>
  );
}

/** 최상단 브라우저식 탐색 탭바: 탭별 독립 탐색 + 새 탐색 + 우측 [탐색][목록] 버튼. */
export function ExplorationTabBar({
  objectViews,
  explorations,
  activeExplorationId,
  onSelectExploration,
  onOpenExploration,
  onCloseExploration,
  onOpenObjectSets,
  onHome,
}: ExplorationTabBarProps) {
  const activeTab = useRef<HTMLDivElement>(null);
  useEffect(() => {
    activeTab.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeExplorationId]);
  const viewsByApiName = new Map(
    objectViews.map((view) => [view.apiName, view]),
  );

  return (
    <div className="flex h-10 min-w-0 shrink-0 items-stretch whitespace-nowrap border-b border-[#d5dce1] bg-[#ecf1f5]">
      <button
        type="button"
        aria-label="탐색 시작 화면"
        aria-pressed={!activeExplorationId}
        onClick={onHome}
        className="flex shrink-0 items-center gap-2 border-r px-2 sm:px-3 text-xs font-medium hover:bg-slate-200 aria-pressed:bg-white"
      >
        <Search size={15} className="text-violet-600" />
        <span className="hidden sm:inline">홈</span>
      </button>
      <div className="flex min-w-0 items-stretch overflow-x-auto">
        {explorations.map((exploration) => {
          const view = viewsByApiName.get(exploration.typeName);
          const isActive = exploration.id === activeExplorationId;
          return (
            <div
              key={exploration.id}
              ref={isActive ? activeTab : null}
              className={cn(
                "flex shrink-0 max-w-full items-center gap-1 sm:gap-2 border-r border-[#d5dce1] pr-1.5 pl-2 sm:pl-3",
                isActive
                  ? "-mb-px bg-white"
                  : "text-[#404854] hover:bg-[#e2e9ee]",
              )}
            >
              <button
                type="button"
                className="flex min-w-0 items-center gap-2"
                aria-pressed={isActive}
                title={
                  exploration.detailTarget?.objectId ??
                  exploration.file?.name ??
                  exploration.typeName
                }
                onClick={() => onSelectExploration(exploration.id)}
              >
                <TypeIcon apiName={exploration.typeName} />
                <span
                  className={cn(
                    "max-w-40 truncate text-[13px]",
                    isActive ? "font-semibold text-[#1c2127]" : "font-medium",
                  )}
                >
                  {exploration.detailTarget?.objectId ??
                    exploration.file?.name ??
                    (view?.displayName ?? exploration.typeName) + " 탐색"}
                </span>
              </button>
              <button
                type="button"
                aria-label="탐색 탭 닫기"
                className="rounded p-0.5 text-[#5f6b7c] hover:bg-[#dce3e8] hover:text-foreground"
                onClick={() => onCloseExploration(exploration.id)}
              >
                <X className="size-3.5" />
              </button>
            </div>
          );
        })}
      </div>
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="새 탐색"
            title="새 탐색"
            className="flex shrink-0 items-center gap-2 border-r border-[#d5dce1] px-2 sm:px-3 text-[13px] font-medium text-[#404854] hover:bg-[#e2e9ee]"
          >
            <CirclePlus className="size-4 text-[#5f6b7c]" />
            <span className="hidden sm:inline">새 탐색</span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-60 p-1">
          <TypePickerContent
            objectViews={objectViews}
            onOpenExploration={onOpenExploration}
          />
        </PopoverContent>
      </Popover>
      <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2 px-1 sm:px-2">
        <ExplorationMenu kind="exploration" />
        <ExplorationMenu kind="list" openLegacy={onOpenObjectSets} />
      </div>
    </div>
  );
}
