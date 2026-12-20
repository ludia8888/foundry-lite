import type {
  ProjectGrant,
  ProjectRole,
  ResourceProject,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import {
  ReactFlow,
  Controls,
  Handle,
  Position,
  Background,
  type Node,
  type NodeProps,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Briefcase,
  ChartNetwork,
  ChevronLeft,
  ChevronRight,
  Copy,
  File,
  FolderOpen,
  Maximize,
  RefreshCw,
  Search,
  ShieldCheck,
  UserRound,
  Users,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { useBrowserSession } from "@/features/auth/BrowserAuthGate";
import { ErrorState } from "@/components/shared/ErrorState";
import { LoadingState } from "@/components/shared/LoadingState";
import { Button } from "@/components/ui/button";
import { useScreenQuery } from "@/lib/use-screen-query";
import { cn } from "@/lib/utils";
import { projectHref, type ResourceBrowserState } from "./use-resource-browser";

const roles: Record<ProjectRole, string> = {
  owner: "소유자",
  editor: "편집자",
  viewer: "뷰어",
  discoverer: "목록만 보기",
};
const rights: Record<ProjectRole, string> = {
  owner: "파일을 편집하고 프로젝트의 공유 권한을 관리합니다.",
  editor: "프로젝트에서 파일과 폴더를 만들고 수정할 수 있습니다.",
  viewer: "프로젝트의 파일과 폴더를 볼 수 있습니다.",
  discoverer: "프로젝트 목록에 이름이 표시되며 파일 목록은 보이지 않습니다.",
};
const types = {
  project: ["프로젝트", Briefcase, "bg-[#dff2bd]", "bg-[#c5e49a]"],
  user: ["사용자", UserRound, "bg-[#cce5ff]", "bg-[#a5cef7]"],
  role: ["역할", ShieldCheck, "bg-[#ffd29a]", "bg-[#ffb756]"],
  group: ["그룹", Users, "bg-slate-100", "bg-slate-200"],
  file: ["파일", File, "bg-[#d1e9ee]", "bg-[#abdae3]"],
} as const;
type Entity = {
  key: string;
  id: string;
  name: string;
  type: keyof typeof types;
  relation: string;
  hint: string;
  included?: boolean;
  href?: string;
};
type DisplayNode = Node<{ entity: Entity; focus: boolean }, "entity">;

function Box({ data }: NodeProps<DisplayNode>) {
  const { entity, focus } = data;
  const [title, Icon, background, strip] = types[entity.type];
  return (
    <div
      className={cn(
        "w-48 rounded-[3px] border border-slate-600/30 text-center text-slate-900 shadow-sm",
        background,
        focus && "ring-2 ring-blue-600 ring-offset-2",
      )}
    >
      <Handle type="target" position={Position.Left} className="opacity-0" />
      <button
        type="button"
        className="w-full rounded-[3px]"
        aria-pressed={focus}
        aria-label={title + " " + entity.name}
      >
        <span
          className={cn(
            "block rounded-t-[3px] py-0.5 text-[10px] font-semibold",
            strip,
          )}
        >
          {title}
          {entity.included && " · 내 권한"}
        </span>
        <span
          title={entity.name}
          className="flex h-9 items-center justify-center gap-2 px-3 text-[13px] font-medium"
        >
          <Icon className="size-4 shrink-0" />
          <span className="truncate">{entity.name}</span>
        </span>
      </button>
      <Handle type="source" position={Position.Right} className="opacity-0" />
    </div>
  );
}
const nodeTypes = { entity: Box };

function grantNode(
  g: ProjectGrant,
  userId: string,
  sessionRoles: readonly string[],
): Entity {
  const group = g.principalType === "group";
  const included =
    g.principalType === "user"
      ? g.principalId === userId
      : g.principalType === "role" && sessionRoles.includes(g.principalId);
  return {
    key: "grant:" + g.id,
    id: g.principalId,
    type: g.principalType,
    name: g.principalId,
    relation: group ? "적용 대기" : roles[g.role],
    included,
    hint: group
      ? "현재 그룹 구성원을 확인할 수 없어 이 권한은 적용되지 않습니다."
      : (g.principalType === "role"
          ? "이 역할을 가진 사용자에게 적용됩니다. "
          : "직접 부여한 권한입니다. ") + rights[g.role],
  };
}

function layout(root: Entity, items: Entity[], selected: string) {
  const row = 90;
  const nodes: DisplayNode[] = [root, ...items].map((entity, i) => ({
    id: entity.key,
    type: "entity",
    ariaLabel: types[entity.type][0] + " " + entity.name,
    data: { entity, focus: selected === entity.key },
    position:
      i === 0
        ? { x: 0, y: (row * Math.max(0, items.length - 1)) / 2 }
        : { x: 415, y: row * (i - 1) },
  }));
  const edges: Edge[] = items.map((item) => ({
    id: "edge:" + item.key,
    source: root.key,
    target: item.key,
    label: item.relation,
    type: "straight",
    style: {
      strokeWidth: 1.5,
      stroke: selected === item.key ? "#1a62be" : "#8498a8",
      strokeDasharray: item.type === "group" ? "4 4" : undefined,
    },
    labelBgPadding: [5, 3],
    labelStyle: { fontSize: 11, fill: "#34495e" },
    labelBgStyle: { fill: "#f0f3f5" },
  }));
  return { nodes, edges };
}

function AccessDetails({
  entity,
  share,
}: {
  entity: Entity;
  share: () => void;
}) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(entity.id);
      toast.success("식별자를 복사했습니다.");
    } catch {
      toast.error("클립보드 권한을 확인해 주세요.");
    }
  }
  return (
    <section
      aria-label="선택한 연결 정보"
      className="flex shrink-0 flex-wrap items-center gap-2 border-t bg-white px-3 py-2 text-xs"
    >
      <div className="min-w-0 flex-1">
        <h3 className="truncate font-semibold">
          {entity.name} · {entity.relation}
        </h3>
        <p className="mt-1 leading-relaxed text-slate-600">{entity.hint}</p>
      </div>
      <Button
        variant="outline"
        size="sm"
        className="h-7 gap-1 text-xs"
        onClick={() => void copy()}
      >
        <Copy className="size-3" />
        ID 복사
      </Button>
      {entity.href ? (
        <Link
          to={entity.href}
          className="inline-flex h-7 items-center gap-1 rounded border px-2"
        >
          <FolderOpen className="size-3" />
          파일 보기
        </Link>
      ) : (
        <Button size="sm" className="h-7 gap-1 text-xs" onClick={share}>
          <Users className="size-3" />
          권한 관리
        </Button>
      )}
    </section>
  );
}

const PAGE = 8;
export function ProjectAccessGraph({
  project,
  browser,
  share,
  revision,
}: {
  project: ResourceProject;
  browser: ResourceBrowserState;
  share: () => void;
  revision: number;
}) {
  const { context } = useBrowserSession();
  const client = useFoundryLiteClient();
  const owned = project.role === "owner";
  const grants = useScreenQuery(
    [
      "access-graph",
      context.tenantId,
      context.userId,
      context.roles,
      project.id,
      revision,
    ],
    () => client.resources.projects.listGrants(project.id),
    { enabled: owned },
  );
  const [tab, switchTab] = useState<"grants" | "files">("grants");
  const [term, search] = useState("");
  const [page, changePage] = useState(0);
  const [selected, select] = useState("project");
  const [fit, reset] = useState(0);
  const view = useMemo(() => {
    const root: Entity = {
      key: "project",
      id: project.rid,
      name: project.displayName,
      type: "project",
      relation: "프로젝트",
      hint: "프로젝트의 권한과 파일이 연결되는 경로를 확인합니다. 원본 데이터의 열람 권한은 별도로 적용됩니다.",
    };
    const rows: Entity[] =
      tab === "grants"
        ? (grants.data ?? []).map((g) =>
            grantNode(g, context.userId ?? "", context.roles ?? []),
          )
        : browser.rows.map((row) => ({
            key: row.rid,
            id: row.rid,
            type: "file",
            name: row.name,
            relation: "권한 상속",
            hint: "이 파일의 목록과 설명은 프로젝트의 권한을 따릅니다. 원본 권한에 따라 실제 데이터 접근은 달라질 수 있습니다.",
            href: projectHref(project.id, row.folderId, row.rid),
          }));
    const matches = rows.filter((r) =>
      (r.name + " " + r.relation + " " + types[r.type][0])
        .toLowerCase()
        .includes(term.trim().toLowerCase()),
    );
    const pages = Math.max(1, Math.ceil(matches.length / PAGE));
    const index = Math.min(page, pages - 1);
    const visible = matches.slice(index * PAGE, index * PAGE + PAGE);
    const current = visible.find((n) => n.key === selected) ?? root;
    return {
      current,
      ...layout(root, visible, current.key),
      pages,
      index,
      count: matches.length,
    };
  }, [
    project,
    grants.data,
    context.userId,
    context.roles,
    browser.rows,
    term,
    tab,
    page,
    selected,
  ]);
  if (!owned)
    return (
      <p className="p-5 text-xs">
        프로젝트 소유자만 전체 접근 권한 그래프를 열 수 있습니다.
      </p>
    );
  if (grants.error)
    return (
      <ErrorState error={grants.error} onRetry={() => void grants.reload()} />
    );
  if (grants.isLoading) return <LoadingState rowCount={6} />;
  function jump(n: number) {
    changePage(n);
    select("project");
  }
  return (
    <section
      aria-label="접근 권한 그래프"
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-sm border bg-[#f0f3f5]"
    >
      <header className="flex flex-wrap items-center gap-1.5 border-b bg-white p-2 text-xs">
        <h2 className="mr-1 flex items-center gap-1.5 font-semibold">
          <ChartNetwork className="size-4" />
          접근 권한 그래프
        </h2>
        {(["grants", "files"] as const).map((t) => (
          <Button
            key={t}
            size="sm"
            variant={tab === t ? "secondary" : "ghost"}
            className="h-7 text-xs"
            aria-pressed={t === tab}
            onClick={() => {
              switchTab(t);
              search("");
              jump(0);
            }}
          >
            {t === "grants" ? "사용자 및 역할" : "연결된 파일"}
          </Button>
        ))}
        <label className="ml-auto flex h-7 items-center gap-1 rounded-sm border px-2">
          <Search className="size-3 text-slate-500" />
          <input
            aria-label="권한 그래프에서 찾기"
            placeholder="이름 또는 권한 검색"
            className="w-32 outline-none"
            value={term}
            onChange={(e) => {
              search(e.target.value);
              jump(0);
            }}
          />
        </label>
        <button
          aria-label="그래프 재배치"
          className="p-1 hover:bg-slate-100"
          onClick={() => reset((f) => f + 1)}
        >
          <Maximize className="size-3.5" />
        </button>
        <button
          aria-label="권한 목록 새로고침"
          className="p-1 hover:bg-slate-100"
          onClick={() => void grants.reload()}
        >
          <RefreshCw className="size-3.5" />
        </button>
      </header>
      <div className="relative min-h-0 flex-1">
        {view.count === 0 ? (
          <p className="p-5 text-center text-xs text-slate-500">
            표시할 연결이 없습니다.
          </p>
        ) : (
          <ReactFlow<DisplayNode>
            key={[tab, fit, view.index, view.count].join(":")}
            nodes={view.nodes}
            edges={view.edges}
            nodeTypes={nodeTypes}
            nodesConnectable={false}
            nodesDraggable={false}
            fitView
            fitViewOptions={{ padding: 0.2, maxZoom: 1.1 }}
            minZoom={0.25}
            maxZoom={2.5}
            onNodeClick={(_, node) => select(node.id)}
            onPaneClick={() => select("project")}
            nodesFocusable={false}
          >
            <Background color="#c8d2d9" gap={18} size={0.8} />
            <Controls showInteractive={false} />
          </ReactFlow>
        )}
        <div className="absolute right-3 top-2 flex items-center gap-2 rounded-sm border bg-white/90 p-1.5 text-[11px]">
          {view.count}개
          {view.pages > 1 && (
            <>
              <button
                aria-label="이전 연결"
                disabled={!view.index}
                onClick={() => jump(view.index - 1)}
              >
                <ChevronLeft className="size-3" />
              </button>
              {view.index + 1} / {view.pages}
              <button
                aria-label="다음 연결"
                disabled={view.index + 1 >= view.pages}
                onClick={() => jump(view.index + 1)}
              >
                <ChevronRight className="size-3" />
              </button>
            </>
          )}
        </div>
      </div>
      <AccessDetails entity={view.current} share={share} />
    </section>
  );
}
