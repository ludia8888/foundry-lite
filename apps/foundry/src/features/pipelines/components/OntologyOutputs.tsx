import { useState } from "react";
import { Link } from "react-router";
import {
  ArrowLeft,
  Box,
  ExternalLink,
  GitBranch,
  Plus,
  RefreshCw,
} from "lucide-react";
import {
  useFoundryLiteProvidedOntologyExplorer,
  useFoundryLiteProvidedOntologyBranch,
  useFoundryLiteProvidedOntologyBranches,
  useFoundryLiteProvidedOntologyBranchMutations,
} from "@foundry-lite/sdk/react";
import { ontologyUrl } from "@/features/ontology/lib/catalog-search";
import {
  objectTypeDatasources,
  parseDefinitionText,
} from "@/features/ontology/lib/object-type-draft";
import { nodeDataOf, type PipelineCanvasNode } from "../pipeline-model";
import { PipelineObjectMapping } from "./PipelineObjectMapping";

const input =
  "mt-1 h-7 w-full min-w-0 rounded-sm border bg-background px-1.5 text-xs font-normal";
const action =
  "flex items-center justify-center gap-1 rounded-sm border bg-background px-2 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50";
function branchUrl(id: string) {
  return (
    "/ontology?" + new URLSearchParams({ branchId: id, section: "objectTypes" })
  );
}
function datasetsInGraph(nodes: readonly PipelineCanvasNode[]) {
  const refs = new Map<string, string>();
  for (const node of nodes) {
    const data = nodeDataOf(node);
    const ref =
      node.descriptorId === "output.dataset"
        ? data.outputDatasetRef
        : node.descriptorId === "source.dataset"
          ? data.datasetRef
          : null;
    if (typeof ref === "string" && ref.split(".").length === 2)
      refs.set(ref, node.kind === "source" ? "입력" : "출력");
  }
  return refs;
}

export function OntologyOutputs({
  nodes,
  plane,
}: {
  nodes: readonly PipelineCanvasNode[];
  plane: "objects" | "links";
}) {
  const graph = datasetsInGraph(nodes);
  const explorer = useFoundryLiteProvidedOntologyExplorer();
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState("");
  const [search, setSearch] = useState("");
  const [saved, setSaved] = useState<{ id: string; name: string } | null>(null);
  const objects =
    explorer.catalog?.objectTypes.filter((o) =>
      objectTypeDatasources(o.backing).some(
        (s) => s.dataset && graph.has(s.dataset),
      ),
    ) ?? [];
  const lookup = new Set(objects.map((o) => o.apiName));
  const linked = plane === "links";
  const items = linked
    ? (explorer.catalog?.linkTypes ?? [])
        .filter(
          (l) => lookup.has(l.fromObjectType) || lookup.has(l.toObjectType),
        )
        .map((l) => ({
          name: l.displayName,
          api: l.apiName,
          caption: l.fromObjectType + " → " + l.toObjectType,
          url: ontologyUrl({ kind: "linkType", apiName: l.apiName }),
        }))
    : objects.map((o) => ({
        name: o.displayName,
        api: o.apiName,
        caption: objectTypeDatasources(o.backing)
          .filter((s) => s.dataset && graph.has(s.dataset))
          .map((s) => s.dataset)
          .join(", "),
        url: ontologyUrl({ kind: "objectType", apiName: o.apiName }),
      }));
  const matches = items.filter((i) =>
    (i.api + " " + i.name + " " + i.caption)
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const source = graph.has(selected)
    ? selected
    : (graph.keys().next().value ?? "");
  if (!linked && editing)
    return (
      <div className="space-y-2.5 p-3 text-xs">
        <button
          type="button"
          className="flex items-center gap-1 font-medium"
          onClick={() => setEditing(false)}
        >
          <ArrowLeft size={14} />
          객체 타입 목록
        </button>
        <label className="block font-medium">
          연결할 데이터셋
          <select
            className={input}
            aria-label="연결할 데이터셋"
            value={source}
            onChange={(e) => setSelected(e.target.value)}
          >
            {[...graph].map(([ref, kind]) => (
              <option key={ref} value={ref}>
                {kind} · {ref}
              </option>
            ))}
          </select>
        </label>
        <p className="text-[11px] leading-4 text-muted-foreground">
          등록된 표의 현재 열을 사용합니다. 미리보기나 아직 실행하지 않은 변경은
          포함되지 않습니다.
        </p>
        {source && (
          <BranchTarget
            key={source}
            source={source}
            done={(id, name) => {
              setSaved({ id, name });
              setEditing(false);
            }}
          />
        )}
      </div>
    );
  return (
    <div className="space-y-2.5 p-3 text-xs">
      <div className="flex items-center justify-between">
        <strong>
          {linked ? "연결된 링크 타입" : "연결된 객체 타입"} · {items.length}
        </strong>
        <button
          type="button"
          aria-label="온톨로지 새로고침"
          onClick={() => void explorer.reload()}
        >
          <RefreshCw size={13} />
        </button>
      </div>
      {!linked && (
        <button
          type="button"
          className={action + " w-full text-primary"}
          disabled={!graph.size}
          onClick={() => setEditing(true)}
        >
          <Plus size={14} />
          객체 타입 추가
        </button>
      )}
      {!linked && saved && (
        <Link
          className="block break-words rounded border border-green-200 bg-green-50 p-2 text-green-900"
          to={branchUrl(saved.id)}
          target="_blank"
          rel="noopener noreferrer"
        >
          {saved.name} 초안 저장됨 · 변경 내용 열기{" "}
          <ExternalLink className="inline" size={11} />
        </Link>
      )}
      {explorer.error ? (
        <p role="alert">
          온톨로지에 접근할 수 없습니다. 권한을 확인한 뒤 새로고침하세요.
        </p>
      ) : explorer.isLoading ? (
        <p>온톨로지 읽는 중…</p>
      ) : !graph.size ? (
        <p>먼저 데이터셋을 추가하세요.</p>
      ) : (
        <>
          <p className="text-[11px] leading-4 text-muted-foreground">
            이 그래프의 데이터셋과 연결된 현재 온톨로지입니다. 검토 중인 초안은
            별도로 관리합니다.
          </p>
          {!!items.length && (
            <input
              type="search"
              className={input}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="이름 검색"
              aria-label="온톨로지 출력 검색"
            />
          )}
          {!matches.length && (
            <p className="py-4 text-center text-muted-foreground">
              {search ? "검색 결과가 없습니다." : "연결된 항목이 없습니다."}
            </p>
          )}
          {matches.map((item) => (
            <Link
              key={item.api}
              target="_blank"
              rel="noopener noreferrer"
              to={item.url}
              className="flex items-start gap-2 rounded-sm border p-2 hover:bg-muted"
            >
              {linked ? (
                <GitBranch size={15} />
              ) : (
                <Box size={15} className="text-primary" />
              )}
              <div className="min-w-0 flex-1 break-words">
                <strong>{item.name}</strong>{" "}
                {item.api !== item.name && (
                  <span className="text-muted-foreground">{item.api}</span>
                )}
                <div className="mt-1 text-[11px]">{item.caption}</div>
              </div>
              <ExternalLink size={12} />
            </Link>
          ))}
        </>
      )}
    </div>
  );
}

function BranchTarget({
  source,
  done,
}: {
  source: string;
  done: (id: string, name: string) => void;
}) {
  const branches = useFoundryLiteProvidedOntologyBranches({
    status: "open",
    pageSize: 50,
  });
  const [id, select] = useState("");
  const [name, rename] = useState("");
  const { create } = useFoundryLiteProvidedOntologyBranchMutations();
  const detail = useFoundryLiteProvidedOntologyBranch(id || null);
  const branch = detail.branch?.id === id ? detail.branch : null;
  const definition = branch && parseDefinitionText(branch.yamlText);
  const baseline = branch && parseDefinitionText(branch.baseYamlText);
  const names = new Set(
    Array.isArray(baseline?.objectTypes)
      ? baseline.objectTypes.map((o) => o?.apiName)
      : [],
  );
  const drafts =
    Array.isArray(definition?.objectTypes) &&
    Array.isArray(baseline?.objectTypes)
      ? definition.objectTypes.filter(
          (o) =>
            typeof o?.apiName === "string" &&
            !names.has(o.apiName) &&
            objectTypeDatasources(o.backing).some((d) => d.dataset === source),
        )
      : [];
  async function createTarget() {
    const result = await create.execute({ name: name.trim() });
    if (!result) return;
    select(result.id);
    rename("");
    void branches.reload();
  }
  if (branches.error)
    return (
      <button className={action} onClick={() => void branches.reload()}>
        온톨로지 브랜치 다시 불러오기
      </button>
    );
  return (
    <>
      <label className="block font-medium">
        온톨로지 브랜치
        <select
          className={input}
          aria-label="온톨로지 브랜치"
          disabled={create.isRunning}
          value={id}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">새 브랜치 만들기</option>
          {id && !branches.items.some((b) => b.id === id) && (
            <option value={id}>{branch?.name ?? "불러오는 중…"}</option>
          )}
          {branches.items.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </label>
      {branch && !detail.error && drafts.length > 0 && (
        <div className="rounded-sm border bg-muted/40 p-2">
          <p className="mb-1 font-medium">이 표로 만든 브랜치 초안</p>
          <Link
            to={branchUrl(id)}
            target="_blank"
            rel="noopener noreferrer"
            className="break-all text-primary"
          >
            {drafts.map((d) => d.apiName).join(", ")}{" "}
            <ExternalLink className="inline" size={12} />
          </Link>
        </div>
      )}
      {branches.hasNextPage && (
        <button
          className={action}
          disabled={branches.isLoadingMore}
          onClick={() => void branches.loadMore()}
        >
          브랜치 더 보기
        </button>
      )}
      {!id ? (
        <>
          <input
            aria-label="새 온톨로지 브랜치 이름"
            className={input}
            placeholder="검토용 브랜치 이름"
            value={name}
            disabled={create.isRunning}
            onChange={(e) => rename(e.target.value)}
          />
          <button
            type="button"
            className={action + " w-full"}
            disabled={!name.trim() || create.isRunning}
            onClick={() => void createTarget()}
          >
            온톨로지 브랜치 만들기
          </button>
          {create.error && (
            <p role="alert">
              브랜치를 만들지 못했습니다. 이름과 권한을 확인하세요.
            </p>
          )}
        </>
      ) : detail.error ? (
        <button className={action} onClick={() => void detail.refetch()}>
          브랜치 다시 읽기
        </button>
      ) : !branch ? (
        <p>브랜치 읽는 중…</p>
      ) : branch.status !== "open" ||
        branch.baseStale ||
        !definition ||
        !Array.isArray(definition.objectTypes) ? (
        <p role="alert">
          이 초안은 여기서 편집할 수 없습니다.{" "}
          <Link
            className="text-primary"
            to={branchUrl(id)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Ontology Manager에서 확인
          </Link>
        </p>
      ) : (
        <PipelineObjectMapping
          key={id}
          source={source}
          branch={branch}
          reload={() => void detail.refetch()}
          done={done}
        />
      )}
    </>
  );
}
