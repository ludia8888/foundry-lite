import { Cable, Waypoints } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams, useLocation } from "react-router";

import { EmptyState } from "@/components/shared/EmptyState";
import { ErrorState } from "@/components/shared/ErrorState";
import { LoadingState } from "@/components/shared/LoadingState";
import { Button } from "@/components/ui/button";
import {
  LineageBottomDock,
  type BottomDockTab,
} from "@/features/lineage/LineageBottomDock";
import { LineageCanvas } from "@/features/lineage/LineageCanvas";
import {
  LineageRightPanel,
  type RightPanelTab,
} from "@/features/lineage/LineageRightPanel";
import { LineageToolbar } from "@/features/lineage/LineageToolbar";
import { LineageTopBar } from "@/features/lineage/LineageTopBar";
import {
  buildLineageGraphModel,
  datasetNodeId,
  runTypeFromRunId,
  type LineageGraphModel,
  type LineageGraphSource,
} from "@/features/lineage/lineage-model";
import type { SelectedRunRef } from "@/features/lineage/lineage-selection";
import { useLineageDatasetExplorer } from "@/features/lineage/use-lineage-dataset-explorer";
import { useLineageGraphSource } from "@/features/lineage/use-lineage-graph";
import { useLineageRunList } from "@/features/lineage/use-lineage-runs";

import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import type { LineageGraphFile } from "@foundry-lite/sdk";
import { useScreenQuery } from "@/lib/use-screen-query";
import { useGraphView } from "./graph-session";

const tabs = new Set<string>([
  "preview",
  "history",
  "logic",
  "health",
  "timeline",
  "sql",
]);
function requestedTab(value: string | null): BottomDockTab | null {
  return value && tabs.has(value) ? (value as BottomDockTab) : null;
}

export default function LineagePage() {
  const [params] = useSearchParams();
  const location = useLocation();
  const rid = params.get("graphRid");
  return rid ? (
    <OpenFile key={JSON.stringify([rid, location.key])} rid={rid} />
  ) : (
    <ExplorePage />
  );
}
function OpenFile({ rid }: { rid: string }) {
  const client = useFoundryLiteClient();
  const query = useScreenQuery(["lineage", "file", rid], () =>
    client.operations.lineage.getFile(rid),
  );
  if (query.error)
    return (
      <div className="space-y-3 p-6 text-sm">
        <h1 className="font-semibold">이 그래프를 열 수 없습니다</h1>
        <p className="text-xs text-slate-600">
          파일이 휴지통에 있거나 프로젝트 또는 원본 데이터에 접근할 수 없습니다.
        </p>
        <div className="flex items-center gap-3">
          <Button size="sm" onClick={() => void query.reload()}>
            다시 확인
          </Button>
          <Link to="/projects" className="text-xs text-primary underline">
            파일 목록으로 돌아가기
          </Link>
        </div>
      </div>
    );
  if (!query.data)
    return (
      <div className="p-6">
        <LoadingState rowCount={6} />
      </div>
    );
  return <ExplorePage file={query.data} />;
}
function ExplorePage({ file }: { file?: LineageGraphFile }) {
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const branch = file ? file.document.branch : params.get("branch") || "main";
  const version = file
    ? (file.document.pinnedVersionId ?? undefined)
    : params.get("versionId") || undefined;
  const source = useLineageGraphSource(branch, version);
  const runs = useLineageRunList(100);
  const model = useMemo(
    () =>
      source.data ? buildLineageGraphModel(source.data, runs.runRows) : null,
    [source.data, runs.runRows],
  );
  const ref = file ? null : params.get("ref");
  if (source.error)
    return (
      <div className="p-6">
        <ErrorState error={source.error} onRetry={() => void source.reload()} />
        <Link className="mt-4 inline-block text-xs text-primary" to="/lineage">
          기본 그래프로 돌아가기
        </Link>
      </div>
    );
  if (!source.data || !model || runs.isLoading)
    return (
      <div className="p-6">
        <LoadingState rowCount={8} />
      </div>
    );
  if (!model.nodes.length)
    return (
      <div className="flex h-full flex-1 items-center justify-center bg-canvas p-6">
        <EmptyState
          icon={Waypoints}
          title="리니지에 표시할 리소스가 없습니다"
          description="데이터 연결에서 소스를 등록하고 첫 동기화를 실행하면 그래프가 그려집니다."
          action={
            <Button size="sm" asChild>
              <Link to="/data/connections">
                <Cable className="size-3.5" />
                데이터 연결로 이동
              </Link>
            </Button>
          }
        />
      </div>
    );
  return (
    <GraphWorkspace
      key={JSON.stringify([branch, version, ref, hash, params.get("tab")])}
      model={model}
      source={source.data}
      graphSource={source}
      runList={runs}
      focus={ref ? datasetNodeId(ref) : null}
      file={file}
      fragment={file ? "" : hash}
      tab={file ? file.document.tab : requestedTab(params.get("tab"))}
    />
  );
}

type WorkspaceProps = {
  file?: LineageGraphFile;
  model: LineageGraphModel;
  source: LineageGraphSource;
  graphSource: ReturnType<typeof useLineageGraphSource>;
  runList: ReturnType<typeof useLineageRunList>;
  focus: string | null;
  fragment: string;
  tab: BottomDockTab | null;
};
function GraphWorkspace({
  file,
  model,
  source,
  graphSource,
  runList,
  focus,
  fragment,
  tab,
}: WorkspaceProps) {
  const view = useGraphView(model, focus, fragment, file?.document.state);
  const [selectedRun, setSelectedRun] = useState<SelectedRunRef | null>(null);
  const [rightTab, setRightTab] = useState<RightPanelTab>("detail");
  const [isRightPanelOpen, setIsRightPanelOpen] = useState(
    () => !!view.state.selected.length,
  );
  const [bottomTab, setBottomTab] = useState<BottomDockTab>(tab ?? "history");
  const [isBottomOpen, setIsBottomOpen] = useState(!!tab);
  const selectedNode =
    view.state.selected.length === 1
      ? (model.nodesById.get(view.state.selected[0]) ?? null)
      : null;
  const explorer = useLineageDatasetExplorer({
    namespace: selectedNode?.namespace ?? null,
    name:
      selectedNode?.name && selectedNode.kind === "dataset"
        ? selectedNode.name
        : null,
    version: selectedNode?.latestVersion?.id,
    previewLimit: 300,
    includePreview: isBottomOpen && bottomTab === "preview",
    includeHealth:
      (isBottomOpen && bottomTab === "health") ||
      (isRightPanelOpen && rightTab === "quality"),
  });

  function select(ids: string[]) {
    view.choose(ids);
    if (ids.length) {
      if (rightTab === "search" || rightTab === "schedule" || ids.length > 1)
        setRightTab("detail");
      if (!isRightPanelOpen) setIsRightPanelOpen(true);
    }
  }
  function handleSelectNode(id: string | null) {
    select(id ? [id] : []);
  }
  const handleSelectRunFromGraph = (runId: string | null) => {
    if (!runId) return;
    setSelectedRun({ runType: runTypeFromRunId(runId), runId });
    setRightTab("runs");
    setIsRightPanelOpen(true);
  };

  const handleSelectRun = (run: SelectedRunRef | null) => {
    setSelectedRun(run);
    if (run) {
      setRightTab("runs");
      setIsRightPanelOpen(true);
    }
  };

  const handleMutated = () => {
    void runList.reload();
    void graphSource.reload();
    void explorer.reload();
  };

  return (
    <div className="flex h-full min-w-0 flex-col">
      <LineageTopBar
        file={file}
        view={view}
        source={source}
        refreshing={graphSource.isRefreshing || runList.isRefreshing}
        onReload={handleMutated}
        onSelect={select}
        tab={isBottomOpen ? bottomTab : null}
      />
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <LineageToolbar
            view={view}
            onOpenSearch={() => {
              setRightTab("search");
              setIsRightPanelOpen(true);
            }}
          />
          {focus && !model.nodesById.has(focus) && (
            <p
              role="status"
              className="border-b bg-amber-50 px-3 py-1.5 text-xs"
            >
              요청한 데이터셋을 현재 그래프에서 찾을 수 없습니다.
            </p>
          )}
          {runList.error && (
            <p
              role="status"
              className="border-b bg-amber-50 px-3 py-1.5 text-xs"
            >
              실행 이력을 불러오지 못해 소스와 객체 연결이 일부 표시되지
              않습니다.
            </p>
          )}
          <div className="min-h-0 min-w-0 flex-1">
            <LineageCanvas
              view={view}
              onSelectNodes={select}
              onSelectRun={handleSelectRunFromGraph}
            />
          </div>
        </div>
        <LineageRightPanel
          view={view}
          selectedNode={selectedNode}
          selectedRun={selectedRun}
          activeTab={rightTab}
          isPanelOpen={isRightPanelOpen}
          explorer={explorer}
          runList={runList}
          onChangeTab={setRightTab}
          onTogglePanel={() => setIsRightPanelOpen((previous) => !previous)}
          onSelectNode={handleSelectNode}
          onSelectRun={handleSelectRun}
          onMutated={handleMutated}
        />
      </div>

      <LineageBottomDock
        node={selectedNode}
        model={model}
        onSelectNode={handleSelectNode}
        activeTab={bottomTab}
        isOpen={isBottomOpen}
        explorer={explorer}
        runList={runList}
        datasets={source.datasets}
        selectedRun={selectedRun}
        onChangeTab={setBottomTab}
        onToggleOpen={() => setIsBottomOpen((previous) => !previous)}
        onSelectRun={handleSelectRun}
      />
    </div>
  );
}
