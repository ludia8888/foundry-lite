import { useState } from "react";
import { useExplorationSql } from "./hooks/use-exploration-sql";
import { ExplorationSqlDock } from "./components/ExplorationSqlDock";
import { SaveExploration } from "./components/SaveExploration";
import { ExplorationHistory } from "./components/ExplorationHistory";
import { useCheckedObjects } from "./hooks/use-checked-objects";
import { captureLayout } from "./lib/saved-exploration";
import { EmptyState } from "@/components/shared/EmptyState";
import { ErrorState } from "@/components/shared/ErrorState";
import { LoadingState } from "@/components/shared/LoadingState";
import {
  OntologyRequiredState,
  isActiveOntologyMissingError,
} from "@/components/shared/OntologyRequiredState";

import { ExplorerHome } from "./components/ExplorerHome";
import { ActionBar } from "./components/ActionBar";
import { ComparisonBar } from "./components/ComparisonBar";
import { ActionTargetPicker } from "./components/ActionTargetPicker";
import { ShareExploration } from "./components/ShareExploration";
import { defaultCharts } from "./lib/chart-series";
import { AggregatePanel } from "./components/AggregatePanel";
import { ExplorationTabBar } from "./components/ExplorationTabBar";
import { FilterChipBar } from "./components/FilterChipBar";
import { ObjectDetailView } from "./components/ObjectDetailView";
import { ObjectSetDialog } from "./components/ObjectSetDialog";
import { ResultsRail } from "./components/ResultsRail";
import { ResultsTable } from "./components/ResultsTable";
import { downloadObjectsCsv } from "./lib/export-csv";
import { parseObjectFilterToPills } from "./lib/explorer-model";
import { useExplorerSession } from "./hooks/use-explorer-session";

export default function ObjectExplorerPage() {
  const {
    returnHome,
    startFromHome,
    savedOnly,
    isOpening,
    openFile,
    fileMatchesTab,
    explorations,
    activeExplorationId,
    viewTab,
    setViewTab,
    setSortByExplorationId,
    setPageCursor,
    onPrevPage,
    pageIndex,
    detailStack,
    setDetailStack,
    isObjectSetOpen,
    setIsObjectSetOpen,
    pendingAction,
    setPendingAction,
    isLive,
    setIsLive,
    dataVersion,
    activeExploration,
    pills,
    appliedSearch,
    sort,
    activeDetail,
    workspace,
    activeView,
    result,
    objectQuery,
    where,
    compare,
    handleSelectExploration,
    openResultDetail,
    handleOpenExploration,
    openLink,
    handleCloseExploration,
    updateActiveExploration,
    applySnapshot,
    handleUndo,
    handleRedo,
    handleObjectsChanged,
    live,
    liveSummary,
    changeComparison,
    badLink,
    setBadLink,
  } = useExplorerSession();
  const checked = useCheckedObjects(activeExplorationId, where, result.ready);
  const sql = useExplorationSql(activeExplorationId, activeView?.apiName);
  const [saveTab, showSave] = useState<{ tab: string; list: boolean } | null>(
    null,
  );
  const file = openFile.file;
  if (workspace.isLoading && !workspace.catalog) {
    return (
      <div className="p-4">
        <LoadingState rowCount={8} />
      </div>
    );
  }
  if (
    workspace.error &&
    !workspace.catalog &&
    isActiveOntologyMissingError(workspace.error)
  ) {
    return (
      <div className="p-4">
        <OntologyRequiredState />
      </div>
    );
  }
  if (workspace.error && !workspace.catalog) {
    return (
      <div className="p-4">
        <ErrorState
          error={workspace.error}
          onRetry={() => void workspace.reload()}
        />
      </div>
    );
  }
  if (workspace.catalog && workspace.objectViews.length === 0) {
    return (
      <div className="p-4">
        <EmptyState
          title="온톨로지에 객체 타입이 없습니다"
          description="온톨로지 매니저에서 객체 타입을 정의하면 이 화면에서 탐색할 수 있습니다."
        />
      </div>
    );
  }

  const explorationName =
    file?.exploration.name ??
    (activeView ? `${activeView.displayName} 탐색` : "");
  const originView = activeExploration?.linkOrigin
    ? (workspace.objectViewsByApiName[
        activeExploration.linkOrigin.fromTypeName
      ] ?? null)
    : null;
  if (badLink || openFile.invalid || openFile.query.error)
    return (
      <div className="m-6 rounded border bg-white p-6 text-sm">
        {openFile.requested
          ? "저장한 탐색이나 목록을 열 수 없습니다. 링크와 파일·데이터 권한을 확인하세요."
          : "해당 객체 유형이나 공유 조건을 확인할 수 없습니다."}{" "}
        <a href="/objects" className="text-primary underline">
          기본 탐색 열기
        </a>
      </div>
    );

  if (!fileMatchesTab)
    return (
      <div className="p-4">
        <LoadingState rowCount={6} />
      </div>
    );
  const tabs = (
    <ExplorationTabBar
      objectViews={workspace.objectViews}
      explorations={explorations}
      activeExplorationId={activeExplorationId}
      onSelectExploration={handleSelectExploration}
      onOpenExploration={(typeName) => handleOpenExploration(typeName)}
      onCloseExploration={(id) => {
        sql.remove(id);
        checked.forget(id);
        handleCloseExploration(id);
      }}
      onOpenObjectSets={() =>
        activeExploration && !activeExploration.detailTarget
          ? setIsObjectSetOpen(true)
          : returnHome(true)
      }
      onHome={() => returnHome()}
    />
  );
  if (!activeExploration)
    return (
      <div className="flex h-full min-h-0 min-w-0 overflow-x-auto flex-col">
        {tabs}
        {isOpening || !workspace.catalog ? (
          <LoadingState rowCount={6} />
        ) : (
          <ExplorerHome
            key={savedOnly ? "lists" : "home"}
            catalog={workspace.catalog}
            savedOnly={savedOnly}
            onStart={startFromHome}
            reload={workspace.reload}
          />
        )}
      </div>
    );
  return (
    <div className="flex h-full min-h-0 min-w-0 overflow-x-auto flex-col">
      {tabs}
      {!activeExploration.detailTarget && (
        <FilterChipBar
          detailVisible={!!activeDetail}
          key={activeExplorationId}
          share={
            activeExploration ? (
              <>
                {file && (
                  <ExplorationHistory
                    key={file.exploration.id + ":" + file.version}
                    file={file}
                  />
                )}
                <ShareExploration current={activeExploration} />
              </>
            ) : null
          }
          savedName={activeExploration?.savedScope?.name}
          onClearScope={() =>
            updateActiveExploration((current) => ({
              ...current,
              savedScope: undefined,
            }))
          }
          onHome={() => returnHome()}
          objectView={activeView}
          explorationName={explorationName}
          linkOrigin={activeExploration?.linkOrigin ?? null}
          originView={originView}
          pills={pills}
          appliedSearch={appliedSearch}
          onAddPill={(pill) => applySnapshot([...pills, pill], appliedSearch)}
          onRemovePill={(pillId) =>
            applySnapshot(
              pills.filter((pill) => pill.id !== pillId),
              appliedSearch,
            )
          }
          onClearAll={() => applySnapshot([], "")}
          onApplySearch={(text) => applySnapshot(pills, text)}
          onOpenOrigin={(typeName) => {
            const existing = explorations.find(
              (exploration) =>
                exploration.id === activeExploration?.linkOrigin?.originId,
            );
            if (existing) handleSelectExploration(existing.id);
            else if (activeExploration?.linkOrigin) {
              const { sourceFilter } = activeExploration.linkOrigin;
              if (!sourceFilter) handleOpenExploration(typeName);
              else {
                const restored = parseObjectFilterToPills(sourceFilter);
                if (restored) handleOpenExploration(typeName, null, restored);
                else setBadLink(true);
              }
            }
          }}
          canSave={result.ready && !objectQuery.isLoading && !objectQuery.error}
          onOpenSaveObjectSet={() => {
            if (result.ready && activeExplorationId)
              showSave({ tab: activeExplorationId, list: false });
          }}
        />
      )}
      {activeDetail ? (
        <ObjectDetailView
          objectRef={activeDetail}
          objectView={
            workspace.objectViewsByApiName[activeDetail.objectType] ?? null
          }
          canGoBack={detailStack.length > 1}
          onBack={() => setDetailStack((previous) => previous.slice(0, -1))}
          onClose={() =>
            activeExploration.detailTarget
              ? handleCloseExploration(activeExploration.id)
              : setDetailStack([])
          }
          onOpenLinked={(ref) =>
            setDetailStack((previous) => [...previous, ref])
          }
          onObjectsChanged={handleObjectsChanged}
        />
      ) : (
        <>
          {activeView && activeExploration && (
            <ComparisonBar
              key={activeExploration.id}
              view={activeView}
              current={activeExploration}
              leftCount={result.left.data}
              rightCount={result.right.data}
              onChange={changeComparison}
            />
          )}
          <ActionBar
            isCustomized={activeExploration?.charts !== undefined}
            onLayout={(mode) => {
              if (activeView)
                updateActiveExploration((current) => ({
                  ...current,
                  charts:
                    mode === "default"
                      ? undefined
                      : (
                          current.charts ??
                          defaultCharts(
                            activeView,
                            workspace.objectViewsByApiName,
                          )
                        ).map((c) => ({ ...c, wide: mode === "one" })),
                }));
            }}
            resultCount={result.total}
            viewTab={viewTab}
            onViewTabChange={setViewTab}
            canUndo={(activeExploration?.historyIndex ?? 0) > 0}
            canRedo={
              activeExploration !== null &&
              activeExploration.historyIndex <
                activeExploration.history.length - 1
            }
            onUndo={handleUndo}
            onRedo={handleRedo}
            actions={activeView?.actions ?? []}
            onAnalyze={sql.canOpen ? sql.toggle : undefined}
            sqlOpen={sql.opened}
            ontologyVersion={workspace.catalog?.ontologyVersionId}
            onReloadCatalog={() => void workspace.reload()}
            onRunAction={(action) => {
              setIsLive(false);
              setPendingAction(action);
            }}
            selectedCount={checked.ids.size}
            onSaveList={() =>
              showSave({ tab: activeExploration.id, list: true })
            }
            onExportCsv={() => {
              if (activeView) downloadObjectsCsv(objectQuery.items, activeView);
            }}
            canExport={
              activeView !== null &&
              result.ready &&
              !objectQuery.isLoading &&
              !objectQuery.error &&
              objectQuery.items.length > 0
            }
            isLive={isLive}
            onLiveChange={setIsLive}
            isStreaming={live.isStreaming}
            liveSummary={liveSummary}
            onRefresh={handleObjectsChanged}
          />
          {live.error ? (
            <ErrorState error={live.error} className="m-3 mb-0" />
          ) : null}
          {result.left.error && (
            <ErrorState
              error={result.left.error}
              onRetry={result.left.reload}
              className="m-3"
            />
          )}
          {result.right.error && (
            <ErrorState
              error={result.right.error}
              onRetry={result.right.reload}
              className="m-3"
            />
          )}
          {result.issue?.error ? (
            <ErrorState
              error={result.issue.error}
              onRetry={result.issue.reload}
              className="m-3"
            />
          ) : !activeView || !result.ready ? (
            <div className="p-4">
              <LoadingState rowCount={6} />
            </div>
          ) : viewTab === "explore" ? (
            <div className="min-h-0 flex-1 overflow-auto bg-[#f6f8fa]">
              <div className="mx-auto flex max-w-[1500px] flex-col items-start gap-3 p-3 lg:flex-row">
                <div className="w-full min-w-0 flex-1">
                  <AggregatePanel
                    objectView={activeView}
                    objectViewsByApiName={workspace.objectViewsByApiName}
                    primary={result.primary}
                    secondary={result.secondary}
                    color={compare?.color}
                    charts={activeExploration?.charts}
                    onChange={(charts) =>
                      updateActiveExploration((current) => ({
                        ...current,
                        charts,
                      }))
                    }
                    onLink={openLink}
                    onAdd={(added) =>
                      applySnapshot(
                        [
                          ...pills.filter(
                            (p) =>
                              !added.some(
                                (a) =>
                                  a.property === p.property &&
                                  a.op === p.op &&
                                  a.value === p.value,
                              ),
                          ),
                          ...added,
                        ],
                        appliedSearch,
                      )
                    }
                    dataVersion={dataVersion}
                  />
                </div>
                <ResultsRail
                  resultCount={result.total}
                  color={
                    compare
                      ? compare.side === "primary"
                        ? "#377CB8"
                        : compare.color
                      : undefined
                  }
                  objectView={activeView}
                  objects={objectQuery.items}
                  isLoading={objectQuery.isLoading}
                  error={objectQuery.error}
                  onRetry={handleObjectsChanged}
                  selectedObjectId={null}
                  sort={sort}
                  onSortChange={(nextSort) => {
                    if (!activeExplorationId) return;
                    setSortByExplorationId((previous) => ({
                      ...previous,
                      [activeExplorationId]: nextSort,
                    }));
                    setPageCursor(null);
                  }}
                  onOpenObject={(ref) => setDetailStack([ref])}
                  onShowAllResults={() => setViewTab("results")}
                  onOpenLinkedType={(typeName, linkApiName) =>
                    openLink(typeName, linkApiName, where)
                  }
                />
              </div>
            </div>
          ) : (
            <div className="min-h-0 min-w-0 flex-1 overflow-hidden bg-[#f6f8fa] p-2 md:p-3">
              <ResultsTable
                hidden={activeExploration.hiddenProperties ?? []}
                setHidden={(hiddenProperties) =>
                  updateActiveExploration((current) => ({
                    ...current,
                    hiddenProperties,
                  }))
                }
                checked={checked}
                objectView={activeView}
                objects={objectQuery.items}
                isLoading={objectQuery.isLoading}
                error={objectQuery.error}
                onRetry={handleObjectsChanged}
                preview={{
                  view: activeView,
                  where,
                  revision: dataVersion,
                  version: workspace.catalog?.ontologyVersionId,
                  onOpen: openResultDetail,
                  onReload: handleObjectsChanged,
                  onCatalog: () => void workspace.reload(),
                  onAction: () => setIsLive(false),
                }}
                nextCursor={objectQuery.nextCursor}
                key={activeExplorationId}
                pageIndex={pageIndex}
                onPrevPage={onPrevPage}
                total={result.total}
                sort={sort}
                onSortChange={(nextSort) => {
                  if (activeExplorationId)
                    setSortByExplorationId((p) => ({
                      ...p,
                      [activeExplorationId]: nextSort,
                    }));
                  setPageCursor(null);
                }}
                onNextPage={() => setPageCursor(objectQuery.nextCursor)}
                onFirstPage={() => setPageCursor(null)}
                onObjectsChanged={handleObjectsChanged}
              />
            </div>
          )}
          {activeView && sql.opened && (
            <ExplorationSqlDock
              key={activeExplorationId}
              source={activeView.apiName}
              close={sql.toggle}
              preview={sql.preview}
            />
          )}
        </>
      )}
      {saveTab?.tab === activeExploration.id && activeView && result.ready && (
        <SaveExploration
          key={activeExploration.id}
          objectType={activeView.apiName}
          layout={captureLayout(activeExploration, viewTab, sort)}
          opened={file}
          where={where}
          total={result.total}
          selected={checked.ids}
          startAsList={saveTab.list}
          close={() => showSave(null)}
        />
      )}
      <ObjectSetDialog
        objectView={activeView}
        pills={pills}
        where={where}
        objects={objectQuery.items}
        isOpen={isObjectSetOpen}
        onOpenChange={setIsObjectSetOpen}
        onOpenScope={(scope) => {
          if (activeView)
            handleOpenExploration(activeView.apiName, null, [], scope);
        }}
        onApplyPills={(nextPills) => applySnapshot(nextPills, appliedSearch)}
      />
      {pendingAction && activeView && (
        <ActionTargetPicker
          key={activeExploration.id + ":" + pendingAction.apiName}
          view={activeView}
          action={pendingAction}
          version={workspace.catalog?.ontologyVersionId}
          ids={checked.ids}
          where={where}
          total={result.total}
          onClose={() => setPendingAction(null)}
          onChanged={() => {
            checked.clear();
            void workspace.reload();
            handleObjectsChanged();
          }}
        />
      )}
    </div>
  );
}
