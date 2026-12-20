import { TrainedModelLibrary } from "./components/TrainedModelLibrary";
import type { PipelineRun } from "@foundry-lite/sdk";
import { GitBranch } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { EmptyState } from "@/components/shared/EmptyState";
import { ErrorState } from "@/components/shared/ErrorState";
import { LoadingState } from "@/components/shared/LoadingState";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { BottomDock } from "./components/BottomDock";
import { BranchCreateDialog } from "./components/BranchCreateDialog";
import { BuilderToolbar, type BuilderView } from "./components/BuilderToolbar";
import { datasetPort, type StepRequest } from "./connected-step";
import { ConnectedStepDialog } from "./components/ConnectedStepDialog";
import { CanvasToolbar } from "./components/CanvasToolbar";
import { NodeInspector } from "./components/NodeInspector";
import { PipelineCapabilityCatalog, useCatalogNavigation } from "./components/PipelineCapabilityCatalog";
import { PipelineNodeConfigurationBoard } from "./components/PipelineNodeConfigurationBoard";
import {
  PipelineFlowCanvas,
  type CanvasFocusSignal,
  type CanvasInteractionMode,
} from "./components/PipelineFlowCanvas";
import { PipelineOutputsTab } from "./components/PipelineOutputsTab";
import { PreviewPanel } from "./components/PreviewPanel";
import { ProposalsPanel } from "./components/ProposalsPanel";
import { ProposeDialog } from "./components/ProposeDialog";
import { RunsPanel } from "./components/RunsPanel";
import {
  asText,
  importedTrainedModelRefs,
  isDedicatedConfigurationNode,
  isOutputNode,
  nodeLabel,
  trainedModelUsageNodeIds,
} from "./pipeline-model";
import { usePipelineActions } from "./use-pipeline-actions";
import { usePipelineWorkbench } from "./use-pipeline-workbench";
import { useSearchParams } from "react-router";

/** Pipeline Builder: 편집(그래프) / 제안(리뷰+diff) / 히스토리(버전·배포·run) 문서 탭 구조. */
export default function PipelinesPage() {
  const [params] = useSearchParams();
  const target = params.get("branchId") || null;
  return <PipelineWorkspace key={target} initialBranchId={target} />;
}

function PipelineWorkspace({ initialBranchId }: { initialBranchId: string | null }) {
  const workbench = usePipelineWorkbench(initialBranchId);
  const [activeView, setActiveView] = useState<BuilderView>("edit");
  const [interactionMode, setInteractionMode] =
    useState<CanvasInteractionMode>("pan");
  const catalogNavigation = useCatalogNavigation();
  const [modelLibraryOpen, setModelLibraryOpen] = useState(false);
  const [isCatalogOpen, setIsCatalogOpen] = useState(false);
  const [step, setStep] = useState<StepRequest | null>(null);
  const stepSource = workbench.doc?.nodes.find((node) => node.id === step?.sourceId);
  const [isBranchDialogOpen, setIsBranchDialogOpen] = useState(false);
  const [isProposeDialogOpen, setIsProposeDialogOpen] = useState(false);
  const [lastRun, setLastRun] = useState<PipelineRun | null>(null);
  const [focusSignal, setFocusSignal] = useState<CanvasFocusSignal | null>(
    null,
  );

  const actions = usePipelineActions({
    onGraphSaved: (branch) => {
      if (workbench.handleGraphSaved(branch)) void workbench.graphQuery.reload();
    },
    onBranchCreated: (branch) => {
      void workbench.builder.reload();
      workbench.handleSelectBranch(branch.id);
    },
    onProposalChanged: () => {
      void workbench.builder.reload();
      setActiveView("proposals");
    },
    onVersionChanged: () => setActiveView("history"),
    onRunChanged: (run) => {
      setLastRun(run);
      setActiveView("history");
    },
  });

  const [saveTarget, setSaveTarget] = useState<string | null>(null);
  const activeSaveError = saveTarget === workbench.branchId && workbench.isDirty
    ? actions.saveGraph.error
    : null;
  const refreshGraph = workbench.graphQuery.reload;
  useEffect(() => {
    if (activeSaveError?.status === 409) void refreshGraph();
  }, [activeSaveError, refreshGraph]);

  const handleSave = useCallback(() => {
    const graph = workbench.buildGraphForSave();
    const expectedFingerprint = workbench.syncedFingerprint;
    if (!graph || !workbench.branchId || !expectedFingerprint || workbench.hasNewerGraph) return;
    setSaveTarget(workbench.branchId);
    void actions.saveGraph.execute({
      branchId: workbench.branchId,
      graph,
      expectedFingerprint,
    });
  }, [actions.saveGraph, workbench]);

  const handleRebase = useCallback(() => {
    const expectedFingerprint = asText(workbench.branch?.graphFingerprint);
    if (!workbench.branchId || !expectedFingerprint) return;
    void actions.rebaseBranch.execute({
      branchId: workbench.branchId,
      expectedFingerprint,
    });
  }, [actions.rebaseBranch, workbench.branch?.graphFingerprint, workbench.branchId]);

  const validNodeCount = useMemo(() => {
    const nodeCount = workbench.doc?.nodes.length ?? 0;
    const errorNodeCount = Object.keys(workbench.nodeIssues).length;
    return Math.max(nodeCount - errorNodeCount, 0);
  }, [workbench.doc, workbench.nodeIssues]);
  const testedFingerprint = asText(
    actions.runBranchTests.result?.graphFingerprint,
  );
  const testedBranchId = asText(actions.runBranchTests.result?.branchId);
  const currentFingerprint = asText(workbench.branch?.graphFingerprint);
  const testState = useMemo(() => {
    const result = actions.runBranchTests.result;
    if (!result) return "missing" as const;
    if (
      testedBranchId !== workbench.branchId ||
      testedFingerprint !== currentFingerprint
    )
      return "stale" as const;
    return result.status === "passed" ? ("passed" as const) : ("failed" as const);
  }, [
    actions.runBranchTests.result,
    currentFingerprint,
    testedBranchId,
    testedFingerprint,
    workbench.branchId,
  ]);
  const canPropose =
    Boolean(workbench.branchId) &&
    !workbench.isDirty &&
    testState === "passed";

  const handleRunTests = useCallback(() => {
    if (!workbench.branchId) return;
    void actions.runBranchTests.execute({ branchId: workbench.branchId });
  }, [actions.runBranchTests, workbench.branchId]);

  const outputNodes = useMemo(
    () =>
      (workbench.doc?.nodes ?? []).filter(
        (node) => isOutputNode(node),
      ),
    [workbench.doc],
  );
  const previewGraph = useMemo(
    () => workbench.buildGraphForSave(),
    [workbench.buildGraphForSave],
  );
  const trainedModelUsageByRef = useMemo(() => {
    const refs = importedTrainedModelRefs(workbench.doc);
    return Object.fromEntries(
      refs.map((modelRef) => [
        modelRef,
        trainedModelUsageNodeIds(workbench.doc, modelRef),
      ]),
    );
  }, [workbench.doc]);

  const handleFocusOutputNode = useCallback(
    (nodeId: string) => {
      workbench.setSelectedNodeId(nodeId);
      setFocusSignal((prev) => ({ nodeId, seq: (prev?.seq ?? 0) + 1 }));
    },
    [workbench],
  );
  const handleViewChange = useCallback((view: BuilderView) => {
    setIsCatalogOpen(false);
    setActiveView(view);
  }, []);

  if (workbench.builder.isLoading) {
    return (
      <div className="space-y-3 p-4">
        <LoadingState rowCount={2} />
        <LoadingState rowCount={6} className="opacity-60" />
      </div>
    );
  }
  if (workbench.builder.error) {
    return (
      <div className="p-4">
        <ErrorState
          error={workbench.builder.error}
          onRetry={() => void workbench.builder.reload()}
        />
      </div>
    );
  }

  const proposals = workbench.builder.data?.proposals ?? [];
  const hasBranches = workbench.branches.length > 0;

  return (
    <div className="pipeline-builder-workspace flex h-full flex-col overflow-hidden">
      {modelLibraryOpen && workbench.branch && workbench.doc ? (
        <TrainedModelLibrary
          key={workbench.branch.id}
          branchName={workbench.branch.name}
          imported={importedTrainedModelRefs(workbench.doc)}
          usage={trainedModelUsageByRef}
          onImport={workbench.handleImportTrainedModel}
          onRemove={workbench.handleRemoveTrainedModel}
          add={workbench.addImportedModel}
          close={() => setModelLibraryOpen(false)}
        />
      ) : null}
      {step && stepSource && workbench.doc && workbench.branch ? (
        <ConnectedStepDialog
          key={workbench.branch.id + ":" + step.sourceId + ":" + step.kind}
          request={step}
          branchId={workbench.branch.id}
          pipelineId={workbench.branch.pipelineId}
          graph={workbench.doc}
          source={stepSource}
          descriptors={workbench.nodeDescriptors}
          positions={workbench.positions}
          apply={workbench.applyConnectedStep}
          cancel={() => setStep(null)}
        />
      ) : null}
      <BuilderToolbar
        branches={workbench.branches}
        branchId={workbench.branchId}
        branch={workbench.branch}
        validation={workbench.validation}
        validNodeCount={validNodeCount}
        proposalCount={proposals.length}
        activeView={activeView}
        isDirty={workbench.isDirty}
        isSaving={actions.saveGraph.isRunning}
        isSaveStale={workbench.hasNewerGraph}
        isProposing={actions.propose.isRunning}
        isTesting={actions.runBranchTests.isRunning}
        testState={testState}
        canPropose={canPropose}
        canUndo={workbench.canUndo}
        canRedo={workbench.canRedo}
        isBaseStale={workbench.diff?.baseStale === true}
        isProtected={workbench.branch?.protection.requiresProposal === true}
        isRebasing={actions.rebaseBranch.isRunning}
        onUndo={workbench.handleUndo}
        onRedo={workbench.handleRedo}
        onViewChange={handleViewChange}
        onSelectBranch={workbench.handleSelectBranch}
        onCreateBranch={() => setIsBranchDialogOpen(true)}
        onRebase={handleRebase}
        onSave={handleSave}
        onRunTests={handleRunTests}
        onPropose={() => setIsProposeDialogOpen(true)}
      />

      {actions.runBranchTests.error ? (
        <div className="border-b px-3 py-2">
          <ErrorState
            error={actions.runBranchTests.error}
            onRetry={handleRunTests}
          />
        </div>
      ) : null}
      {actions.runBranchTests.result ? (
        <div
          aria-label="작업 테스트 결과"
          aria-live="polite"
          className={cn(
            "border-b px-3 py-1.5 text-[11px]",
            testState === "passed"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : testState === "failed"
                ? "border-red-200 bg-red-50 text-red-800"
                : "border-amber-200 bg-amber-50 text-amber-900",
          )}
          role="status"
        >
          {testState === "passed"
            ? `제안 준비 완료 · 저장된 작업 테스트 ${String(actions.runBranchTests.result.testCount ?? 0)}개 통과`
            : testState === "failed"
              ? `제안 전 수정 필요 · 실패 ${String((actions.runBranchTests.result.failures as unknown[] | undefined)?.length ?? 0)}건`
              : "저장된 작업이 바뀌었습니다 · 다시 테스트하면 제안할 수 있습니다"}
        </div>
      ) : null}

      {workbench.hasNewerGraph ? (
        <div role="alert" className="flex items-center gap-3 border-b border-amber-300 bg-amber-50 px-3 py-2 text-xs">
          <span>서버에 다른 변경이 있습니다. 이 창의 초안은 보관되어 있으며 이전 내용으로 덮어쓸 수 없습니다.</span>
          <a className="ml-auto underline" href={"/pipelines?branchId=" + encodeURIComponent(workbench.branchId ?? "")} target="_blank" rel="noopener noreferrer">최신 버전 보기</a>
          <Button type="button" size="sm" variant="outline" onClick={() => {
            if (window.confirm("이 창의 미저장 변경을 버리고 서버의 그래프를 열까요?")) workbench.discardDraft();
          }}>초안 버리고 최신 버전 열기</Button>
        </div>
      ) : null}
      {activeSaveError && !workbench.hasNewerGraph ? (
        <div className="border-b px-3 py-2">
          <ErrorState error={activeSaveError} onRetry={handleSave} />
        </div>
      ) : null}
      {actions.rebaseBranch.error ? (
        <div className="border-b px-3 py-2">
          <ErrorState
            error={actions.rebaseBranch.error}
            onRetry={handleRebase}
          />
        </div>
      ) : null}

      {!hasBranches ? (
        <div className="flex flex-1 items-center justify-center p-6">
          <EmptyState
            icon={GitBranch}
            title="파이프라인 브랜치가 없습니다"
            description="브랜치를 만들면 그래프 편집, 검증, 제안 리뷰, 실행까지 이어지는 파이프라인 작업을 시작할 수 있습니다."
            action={
              <Button
                size="sm"
                className="text-[12px]"
                onClick={() => setIsBranchDialogOpen(true)}
              >
                첫 브랜치 만들기
              </Button>
            }
          />
        </div>
      ) : (
        <>
          {activeView === "edit" ? (
            <>
              {workbench.graphQuery.error ? (
                <div className="p-4">
                  <ErrorState
                    error={workbench.graphQuery.error}
                    onRetry={() => void workbench.graphQuery.reload()}
                  />
                </div>
              ) : workbench.graphQuery.isLoading || !workbench.doc ? (
                <LoadingState rowCount={5} className="p-4" />
              ) : isCatalogOpen ? (
                <PipelineCapabilityCatalog
                  view={catalogNavigation}
                  hasOutputNode={workbench.doc.nodes.some(
                    (node) => isOutputNode(node),
                  )}
                  contextLabel={
                    workbench.selectedNode
                      ? nodeLabel(workbench.selectedNode)
                      : "파이프라인 그래프"
                  }
                  importedTrainedModelRefs={importedTrainedModelRefs(
                    workbench.doc,
                  )}
                  trainedModelUsageByRef={trainedModelUsageByRef}
                  onImportTrainedModel={workbench.handleImportTrainedModel}
                  onRemoveTrainedModel={workbench.handleRemoveTrainedModel}
                  onAddDescriptor={workbench.handleAddDescriptorNode}
                  onClose={() => setIsCatalogOpen(false)}
                />
              ) : isDedicatedConfigurationNode(workbench.selectedNode) &&
                workbench.selectedNode ? (
                <div className="flex min-h-0 flex-1 flex-col">
                  <PipelineNodeConfigurationBoard
                    key={workbench.selectedNode.id}
                    node={workbench.selectedNode}
                    branchId={workbench.branchId}
                    graph={previewGraph}
                    isGraphDirty={workbench.isDirty}
                    onApply={workbench.handleUpdateNodeData}
                    onClose={() => workbench.setSelectedNodeId(null)}
                  />
                  {![
                    "transform.use_llm",
                    "transform.trained_model",
                  ].includes(workbench.selectedNode.descriptorId) ? (
                    <BottomDock>
                      <PreviewPanel
                        branchId={workbench.branchId}
                        graph={previewGraph}
                        node={workbench.selectedNode}
                        isGraphDirty={workbench.isDirty}
                      />
                    </BottomDock>
                  ) : null}
                </div>
              ) : (
                <>
                  <CanvasToolbar
                    key={workbench.branch?.id}
                    datasets={workbench.datasetsQuery.data ?? []}
                    isDatasetsLoading={workbench.datasetsQuery.isLoading}
                    canApplyConditions={Boolean(workbench.selectedNodeIds.length === 1 && workbench.selectedNode && datasetPort(workbench.selectedNode))}
                    hasSelection={workbench.selectedNodeIds.length > 0}
                    interactionMode={interactionMode}
                    onChangeInteractionMode={setInteractionMode}
                    onSelectAll={workbench.handleSelectAllNodes}
                    onRemoveSelection={() =>
                      workbench.handleDeleteNodes(workbench.selectedNodeIds)
                    }
                    datasetError={workbench.datasetsQuery.error}
                    reloadDatasets={() => void workbench.datasetsQuery.reload()}
                    onAddDatasets={workbench.handleAddDatasetNodes}
                    onAddTransform={(type) => {
                      const source = workbench.selectedNode;
                      if ((type === "filter" || type === "split") && source && datasetPort(source)) {
                        setStep({kind: type, sourceId: source.id});
                      } else workbench.handleAddTransformNode(type);
                    }}
                    onAutoLayout={workbench.handleAutoLayout}
                    onOpenCatalog={() => setIsCatalogOpen(true)}
                    onOpenModels={() => setModelLibraryOpen(true)}
                  />
                  <div className="flex min-h-0 flex-1">
                    <div className="relative min-w-0 flex-1">
                      {workbench.connectionIssue ? (
                        <div className="absolute top-2 left-1/2 z-20 max-w-xl -translate-x-1/2 border border-[#D9822B] bg-[#FFF4E8] px-3 py-2 text-[11px] text-[#7A4314] shadow-sm">
                          {workbench.connectionIssue}
                        </div>
                      ) : null}
                      {workbench.doc.nodes.length === 0 ? (
                        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
                          <div className="pointer-events-auto">
                            <EmptyState
                              title="빈 그래프입니다"
                              description="좌상단 '데이터셋 추가'로 소스 노드를 놓고, 변환과 출력을 연결하세요."
                              className="bg-card/90"
                            />
                          </div>
                        </div>
                      ) : null}
                      <PipelineFlowCanvas
                        onChooseStep={setStep}
                        graph={workbench.doc}
                        positions={workbench.positions}
                        selectedNodeIds={workbench.selectedNodeIds}
                        interactionMode={interactionMode}
                        nodeIssues={workbench.nodeIssues}
                        focusSignal={focusSignal}
                        onChangeSelection={workbench.setSelectedNodeIds}
                        onMoveNode={workbench.handleMoveNode}
                        onConnectNodes={workbench.handleConnectNodes}
                        onDeleteNodes={workbench.handleDeleteNodes}
                        onDeleteEdges={workbench.handleDeleteEdges}
                        onInsertTransform={workbench.handleInsertNodeBetween}
                      />
                    </div>
                    {workbench.selectedNode ? (
                      <NodeInspector
                        node={workbench.selectedNode}
                        issues={
                          workbench.nodeIssues[workbench.selectedNode.id] ?? []
                        }
                        onUpdateNodeData={workbench.handleUpdateNodeData}
                        onClose={() => workbench.setSelectedNodeId(null)}
                      />
                    ) : null}
                    <PipelineOutputsTab
                      key={workbench.branchId}
                      graphNodes={workbench.doc.nodes}
                      outputNodes={outputNodes}
                      selectedNodeIds={workbench.selectedNodeIds}
                      onFocusNode={handleFocusOutputNode}
                      onAddOutput={() => setIsCatalogOpen(true)}
                    />
                  </div>
                  <BottomDock>
                    <PreviewPanel
                      branchId={workbench.branchId}
                      graph={previewGraph}
                      node={workbench.selectedNode}
                      isGraphDirty={workbench.isDirty}
                    />
                  </BottomDock>
                </>
              )}
            </>
          ) : null}

          {activeView === "proposals" ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <ProposalsPanel proposals={proposals} actions={actions} />
            </div>
          ) : null}

          {activeView === "history" ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <RunsPanel
                pipelineId={asText(workbench.branch?.pipelineId)}
                actions={actions}
                lastRun={lastRun}
              />
            </div>
          ) : null}
        </>
      )}

      <BranchCreateDialog
        isOpen={isBranchDialogOpen}
        onOpenChange={setIsBranchDialogOpen}
        actions={actions}
        defaultPipelineId={asText(workbench.branch?.pipelineId) ?? undefined}
      />
      <ProposeDialog
        isOpen={isProposeDialogOpen}
        onOpenChange={setIsProposeDialogOpen}
        branchId={workbench.branchId}
        actions={actions}
      />
    </div>
  );
}
