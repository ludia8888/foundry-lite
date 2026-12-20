import type {
  DatasetLineageGraph,
  LineageGraphFile,
  LineageGraphDocument,
} from "@foundry-lite/sdk";
import {
  ChevronDown,
  GitBranch,
  Keyboard,
  RefreshCw,
  Waypoints,
  X,
} from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { SavedGraph, routeFor, sharePath } from "./SavedGraph";
import type { GraphView } from "./graph-session";
import { datasetNodeId } from "./lineage-model";

type TopProps = {
  view: GraphView;
  source: DatasetLineageGraph;
  onReload: () => void;
  refreshing: boolean;
  onSelect: (ids: string[]) => void;
  tab: LineageGraphDocument["tab"];
  file?: LineageGraphFile;
};
function BranchChoice({
  source,
  view,
  tab,
}: Pick<TopProps, "source" | "view" | "tab">) {
  const [branch, change] = useState(source.branch);
  const [open, show] = useState(false);
  const navigate = useNavigate();
  const others = new Set([
    "main",
    source.branch,
    ...source.datasets.flatMap((d) => (d.version ? [d.version.branch] : [])),
  ]);
  function goto(br: string) {
    const path = sharePath(
      { title: "", branch: br, version: null, state: view.state },
      tab,
    );
    navigate(path ?? routeFor(br, null, tab));
    show(false);
  }
  return (
    <>
      <Popover open={open} onOpenChange={show}>
        <PopoverTrigger asChild>
          <Button
            size="sm"
            variant="outline"
            aria-label="브랜치 설정"
            className="h-7 max-w-44 min-w-24 gap-1.5 px-2"
          >
            <GitBranch className="size-3.5" />
            <span className="min-w-0 truncate">{source.branch}</span>
            <ChevronDown className="ml-auto size-3" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="space-y-2 p-3 text-xs">
          <p className="font-semibold">브랜치 설정</p>
          <form
            className="flex gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (branch.trim()) goto(branch.trim());
            }}
          >
            <input
              className="min-w-0 flex-1 rounded-sm border px-2"
              aria-label="브랜치 이름"
              value={branch}
              maxLength={128}
              onChange={(e) => change(e.target.value)}
            />
            <Button type="submit" size="sm" disabled={!branch.trim()}>
              적용
            </Button>
          </form>
          {[...others].map((b) => (
            <button
              className="block w-full truncate rounded-sm p-1 text-left hover:bg-muted"
              type="button"
              key={b}
              onClick={() => goto(b)}
            >
              {b}
            </button>
          ))}
          <p className="text-muted-foreground">
            선택한 브랜치에 버전이 없으면 main을 사용합니다. 브랜치를 바꾸면
            버전 고정이 풀립니다.
          </p>
        </PopoverContent>
      </Popover>
      {source.pinnedVersionId && (
        <Button
          variant="outline"
          size="sm"
          className="h-7 px-2 text-amber-800"
          onClick={() => goto(source.branch)}
        >
          버전 고정 해제
          <X className="size-3" />
        </Button>
      )}
    </>
  );
}
export function LineageTopBar({
  file,
  view,
  source,
  onReload,
  refreshing,
  onSelect,
  tab,
}: TopProps) {
  const selected = view.state.selected;
  const selectedId = selected.length === 1 ? selected[0] : "";
  return (
    <div className="flex h-11 shrink-0 items-center gap-1.5 overflow-x-auto border-b bg-card px-2.5 whitespace-nowrap">
      <Waypoints className="mr-1 size-4 shrink-0 text-primary" />
      <h1 className="mr-1.5 shrink-0 text-[13px] font-semibold">
        {file ? (
          <span
            title={file.resource.displayName}
            className="block max-w-52 truncate"
          >
            {file.resource.displayName}
          </span>
        ) : (
          "데이터 리니지"
        )}
      </h1>
      {file && !file.canEdit && (
        <span className="rounded-sm bg-amber-50 px-1.5 py-1 text-[11px] text-amber-900">
          {file.hiddenNodeCount
            ? "숨겨진 항목 " + file.hiddenNodeCount + "개 · "
            : ""}
          읽기 전용
        </span>
      )}
      <select
        aria-label="데이터셋 찾아가기"
        className="h-7 w-32 shrink-0 rounded-[3px] border px-2 text-xs lg:w-48"
        value={
          selectedId && view.model.nodesById.get(selectedId)?.kind === "dataset"
            ? selectedId
            : ""
        }
        onChange={(e) => {
          if (e.target.value) onSelect([e.target.value]);
        }}
      >
        <option value="">데이터셋 찾아가기…</option>
        {source.datasets.map((d) => {
          const ref = d.namespace + "." + d.name;
          const id = datasetNodeId(ref);
          return (
            <option key={id} value={id}>
              {ref}
            </option>
          );
        })}
      </select>
      <span className="hidden text-[11px] text-muted-foreground md:inline">
        {view.state.ids.length} / {view.model.nodes.length}개 노드
        {source.isLimited ? " · 일부만 조회" : ""}
      </span>
      <span className="flex-1" />
      <BranchChoice source={source} view={view} tab={tab} />
      <Popover>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            title="키보드 단축키"
            aria-label="키보드 단축키"
          >
            <Keyboard className="size-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-64 p-3 text-xs leading-6">
          <b>키보드 단축키</b>
          {[
            ["여러 노드 선택", "⌘ / Ctrl + 클릭"],
            ["영역 선택", "Shift + 드래그"],
            ["화면에서 제거", "Delete"],
            ["되돌리기", "⌘ / Ctrl + Z"],
            ["다시 실행", "⌘ / Ctrl + ⇧ Z"],
            ["저장 및 열기", "⌘ / Ctrl + S"],
          ].map(([label, keys]) => (
            <div className="flex justify-between" key={keys}>
              <span>{label}</span>
              <kbd className="text-muted-foreground">{keys}</kbd>
            </div>
          ))}
        </PopoverContent>
      </Popover>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-7"
        disabled={refreshing}
        aria-label="계보 새로고침"
        title="계보 새로고침"
        onClick={onReload}
      >
        <RefreshCw
          className={refreshing ? "size-3.5 animate-spin" : "size-3.5"}
        />
      </Button>
      <SavedGraph file={file} source={source} view={view} tab={tab} />
    </div>
  );
}
