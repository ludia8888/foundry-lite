import type { LineageDataset as Dataset } from "@foundry-lite/sdk";
import type {
  FoundryLiteDatasetExplorerState,
  FoundryLiteOperationsRunListState,
} from "@foundry-lite/sdk/react";
import {
  Activity,
  ChartNoAxesGantt,
  ChevronsDown,
  ChevronsUp,
  History,
  Code2,
  Table2,
  SquareTerminal,
  type LucideIcon,
} from "lucide-react";

import { lazy } from "react";
import { LineageLogicTab } from "./LineageLogicTab";
import type { LineageGraphNode, LineageGraphModel } from "./lineage-model";
import { BuildTimelineTab } from "@/features/lineage/BuildTimelineTab";
import { DataHealthTab } from "@/features/lineage/DataHealthTab";
import { HistoryTab } from "@/features/lineage/HistoryTab";
import { PreviewTab } from "@/features/lineage/PreviewTab";
import type { SelectedRunRef } from "@/features/lineage/lineage-selection";
import { cn } from "@/lib/utils";

const SqlConsole = lazy(() =>
  import("@/features/sql-studio/SqlConsole").then((m) => ({
    default: m.SqlConsole,
  })),
);

export type BottomDockTab =
  | "preview"
  | "history"
  | "logic"
  | "health"
  | "timeline"
  | "sql";

const TAB_DEFS: { id: BottomDockTab; label: string; icon: LucideIcon }[] = [
  { id: "preview", label: "미리보기", icon: Table2 },
  { id: "sql", label: "SQL 콘솔", icon: SquareTerminal },
  { id: "history", label: "히스토리", icon: History },
  { id: "logic", label: "코드", icon: Code2 },
  { id: "health", label: "데이터 상태", icon: Activity },
  { id: "timeline", label: "빌드 타임라인", icon: ChartNoAxesGantt },
];

interface LineageBottomDockProps {
  node: LineageGraphNode | null;
  model: LineageGraphModel | null;
  onSelectNode: (id: string) => void;
  activeTab: BottomDockTab;
  isOpen: boolean;
  explorer: FoundryLiteDatasetExplorerState;
  runList: FoundryLiteOperationsRunListState;
  datasets: Dataset[];
  selectedRun: SelectedRunRef | null;
  onChangeTab: (tab: BottomDockTab) => void;
  onToggleOpen: () => void;
  onSelectRun: (run: SelectedRunRef) => void;
}

/** 하단 접이식 탭 도크: 미리보기 / 히스토리 / 데이터 상태 / 빌드 타임라인 (스크린샷 재현). */
export function LineageBottomDock({
  node,
  model,
  onSelectNode,
  activeTab,
  isOpen,
  explorer,
  runList,
  datasets,
  selectedRun,
  onChangeTab,
  onToggleOpen,
  onSelectRun,
}: LineageBottomDockProps) {
  return (
    <div className="shrink-0 border-t bg-card">
      <div className="flex h-9 items-center overflow-x-auto">
        {TAB_DEFS.map((tab) => {
          const isActive = isOpen && activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                onChangeTab(tab.id);
                if (!isOpen) onToggleOpen();
              }}
              className={cn(
                "flex h-full shrink-0 items-center gap-1.5 border-r px-3 text-xs",
                isActive
                  ? "-mt-px border-t-2 border-t-primary bg-background font-semibold text-primary"
                  : "text-muted-foreground hover:bg-muted/60",
              )}
            >
              <tab.icon className="size-3.5" />
              {tab.label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={onToggleOpen}
          aria-label={isOpen ? "하단 패널 접기" : "하단 패널 펼치기"}
          title={isOpen ? "패널 접기" : "패널 펼치기"}
          className="ml-auto flex h-full items-center px-3 text-muted-foreground hover:bg-muted/60"
        >
          {isOpen ? (
            <ChevronsDown className="size-4" />
          ) : (
            <ChevronsUp className="size-4" />
          )}
        </button>
      </div>

      {isOpen ? (
        <div
          className={
            activeTab === "sql"
              ? "h-[clamp(200px,38dvh,460px)]"
              : "h-[clamp(160px,30dvh,360px)] overflow-auto border-t p-2"
          }
        >
          {activeTab === "sql" &&
            (node?.kind === "dataset" &&
            node.datasetRef &&
            node.latestVersion?.id ? (
              <SqlConsole
                key={node.latestVersion.id}
                source={node.datasetRef}
                version={node.latestVersion.id}
                onClose={onToggleOpen}
              />
            ) : (
              <p className="p-4 text-xs text-muted-foreground">
                조회할 데이터셋을 그래프에서 선택하세요.
              </p>
            ))}
          {activeTab === "preview" ? <PreviewTab explorer={explorer} /> : null}
          {activeTab === "history" ? (
            <HistoryTab
              runList={runList}
              datasets={datasets}
              selectedRun={selectedRun}
              onSelectRun={onSelectRun}
            />
          ) : null}
          {activeTab === "logic" && (
            <LineageLogicTab
              key={node?.latestVersion?.id}
              node={node}
              model={model}
              onSelectNode={onSelectNode}
              onSelectRun={onSelectRun}
            />
          )}
          {activeTab === "health" ? (
            <DataHealthTab explorer={explorer} onSelectRun={onSelectRun} />
          ) : null}
          {activeTab === "timeline" ? (
            <BuildTimelineTab
              runList={runList}
              datasets={datasets}
              onSelectRun={onSelectRun}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
