import { useMemo, useState } from "react";
import { Box, Database, Plus, Search, Table2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { GraphView } from "./graph-session";

export function SearchPanel({
  view,
  onSelectNode,
}: {
  view: GraphView;
  onSelectNode: (id: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("all");
  const [onlyVisible, setOnlyVisible] = useState(false);
  const [byName, setByName] = useState(true);
  const nodes = onlyVisible ? view.visible.nodes : view.model.nodes;
  const words = search.trim().toLowerCase().split(/\s+/);
  const results = useMemo(() => {
    const matches = nodes.filter((node) => {
      if (kind !== "all" && kind !== node.kind) return false;
      const terms = [
        node.label,
        node.detail,
        node.datasetRef,
        node.ownerTeam,
        ...node.columns,
      ]
        .join(" ")
        .toLowerCase();
      return words.every((part) => terms.includes(part));
    });
    return byName
      ? matches.sort((a, b) => a.label.localeCompare(b.label))
      : matches;
  }, [nodes, kind, words, byName]);
  const ids = results.map((n) => n.id);
  return (
    <div className="flex min-h-0 flex-1 flex-col text-xs">
      <div className="space-y-2 border-b p-3">
        <h2 className="font-semibold">리소스 찾기</h2>
        <label className="flex items-center gap-1.5 rounded border bg-background px-2 py-1.5 focus-within:border-primary">
          <Search className="size-3.5 text-muted-foreground" />
          <input
            autoFocus
            className="w-full min-w-0 outline-none"
            placeholder="이름, 소유 팀, 컬럼 검색"
            aria-label="리소스 찾기"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <div className="flex gap-2">
          <select
            aria-label="리소스 종류"
            className="min-w-0 flex-1 rounded-sm border px-1.5 py-1"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            <option value="all">모든 유형</option>
            <option value="dataset">데이터셋</option>
            <option value="data_source">데이터 소스</option>
            <option value="object_type">객체 유형</option>
          </select>
          <select
            aria-label="검색 정렬"
            className="rounded-sm border px-1.5 py-1"
            value={byName ? "name" : "original"}
            onChange={(e) => setByName(e.target.value === "name")}
          >
            <option value="name">이름순</option>
            <option value="original">그래프 순서</option>
          </select>
        </div>
        <label className="flex items-center gap-1.5 text-[11px]">
          <input
            type="checkbox"
            checked={onlyVisible}
            onChange={(e) => setOnlyVisible(e.target.checked)}
          />
          현재 그래프에서만 찾기
        </label>
        <div className="flex items-center justify-between gap-1">
          <span className="text-muted-foreground">결과 {results.length}개</span>
          <Button
            size="sm"
            variant="outline"
            className="h-6 gap-1 px-2 text-xs"
            disabled={!ids.length}
            onClick={() => {
              view.add(ids, ids);
            }}
          >
            <Plus className="size-3" />
            결과 모두 선택
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {results.map((node) => {
          const Icon =
            node.kind === "dataset"
              ? Table2
              : node.kind === "data_source"
                ? Database
                : Box;
          const fields = node.columns.filter((name) =>
            words.some((w) => w && name.toLowerCase().includes(w)),
          );
          const visible = view.state.ids.includes(node.id);
          return (
            <button
              key={node.id}
              type="button"
              className="flex w-full items-start gap-2 rounded px-2 py-2 text-left hover:bg-muted"
              onClick={() => {
                onSelectNode(node.id);
                view.fit();
              }}
            >
              <Icon className="mt-0.5 size-3.5 shrink-0 text-slate-500" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-[11.5px]">
                  {node.label}
                </span>
                <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
                  {fields.length
                    ? fields.join(", ")
                    : (node.ownerTeam ?? node.detail)}
                </span>
              </span>
              {visible ? (
                <span className="text-[10px] text-muted-foreground">
                  표시 중
                </span>
              ) : (
                <Plus className="size-3.5 text-primary" />
              )}
            </button>
          );
        })}
        {!results.length && (
          <p className="p-2 text-muted-foreground">
            조건에 맞는 리소스가 없습니다.
          </p>
        )}
      </div>
    </div>
  );
}
