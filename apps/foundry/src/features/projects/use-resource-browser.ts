import type {
  CatalogEditRequest,
  ProjectFolder,
  ResourceBrowserSnapshot,
  ResourceProject,
} from "@foundry-lite/sdk";
import {
  idempotencyKey,
  normalizeFoundryLiteError,
  retryWithBackoff,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useBrowserSession } from "@/features/auth/BrowserAuthGate";
import { notifyFavorites } from "@/components/shell/use-shell-resources";
import { isActiveOntologyMissingError } from "@/lib/errors";
import { useScreenQuery } from "@/lib/use-screen-query";
import { useProjectsQuery } from "./use-projects-query";
import {
  buildFolderTree,
  catalogSurfaceKey,
  toCatalogRows,
  toDatasetRows,
  toObjectSetRows,
  toOntologyRows,
  toOsdkAppRows,
  toPipelineBranchRows,
  toSourceRows,
  type ResourceRow,
} from "./resource-model";

export type WorkspaceNav =
  "files" | "catalog" | "references" | "trash" | "cover" | "usage" | "access";
export type FilesScope = "all" | "projects" | "your" | "shared" | "data";
export type Entry = {
  rid: string;
  projectId: string;
  displayName: string;
  updatedAt: string;
  entryType: CatalogEditRequest["entryType"];
  metadata: Record<string, unknown>;
  description?: string | null;
};
export const canEdit = (project?: ResourceProject | null) =>
  project?.role === "owner" || project?.role === "editor";
export const isPersonal = (project: ResourceProject, user: string) =>
  project.metadata.kind === "personal" && project.createdByUserId === user;
export const trashRoot = (meta?: Record<string, unknown>) =>
  typeof meta?.trashedWithFolderId === "string"
    ? meta.trashedWithFolderId
    : null;
export const isPinned = (entry: { metadata?: Record<string, unknown> }) =>
  entry.metadata?.isPinned === true;
export const tagsOf = (entry: { metadata?: Record<string, unknown> }) =>
  Array.isArray(entry.metadata?.tags)
    ? entry.metadata.tags.filter((v): v is string => typeof v === "string")
    : [];
export const coverText = (
  entry?: { metadata: Record<string, unknown> } | null,
) =>
  typeof entry?.metadata.coverMarkdown === "string"
    ? entry.metadata.coverMarkdown
    : "";
export function folderEntry(f: ProjectFolder): Entry {
  return {
    ...f,
    entryType: "folder",
    description:
      typeof f.metadata.description === "string"
        ? f.metadata.description
        : null,
  };
}
export function projectEntry(p: ResourceProject): Entry {
  return { ...p, projectId: p.id, entryType: "project" };
}
export function fileEntry(r: ResourceRow): Entry | null {
  if (!r.projectId || !r.updatedAt || r.origin !== "catalog") return null;
  return {
    rid: r.rid,
    projectId: r.projectId,
    displayName: r.name,
    updatedAt: r.updatedAt,
    entryType: "resource",
    metadata: r.metadata ?? {},
    description: r.description,
  };
}
export function projectHref(
  projectId: string,
  folderId?: string | null,
  rid?: string | null,
  nav: WorkspaceNav = "files",
) {
  const params = new URLSearchParams({ projectId });
  if (folderId) params.set("folderId", folderId);
  if (rid) params.set("rid", rid);
  if (nav !== "files") params.set("view", nav);
  return "/projects?" + params;
}
export function openTarget(row: ResourceRow) {
  if (row.sourceSurface === "project_reference")
    return "/projects?reference=" + encodeURIComponent(row.rid);
  const ref = encodeURIComponent(row.sourceRef ?? row.rid);
  if (row.kind === "dataset" && row.datasetNamespace && row.datasetName)
    return (
      "/datasets?ref=" +
      encodeURIComponent(row.datasetNamespace + "." + row.datasetName)
    );
  if (row.kind === "source") return "/data/connections?source=" + ref;
  if (row.kind === "pipeline_branch") return "/pipelines?branchId=" + ref;
  if (row.kind === "object_type" && row.ontologyApiName)
    return "/objects?objectType=" + encodeURIComponent(row.ontologyApiName);
  if (row.kind === "object_set") return "/objects?objectSet=" + ref;
  if (
    row.kind === "object_exploration" &&
    row.sourceSurface === "object_exploration" &&
    row.sourceRef
  )
    return "/objects?exploration=" + ref;
  if (row.kind === "ontology" || row.kind === "link_type") return "/ontology";
  if (row.kind === "osdk_app") return "/developer";
  if (row.kind === "sql_worksheet" && row.sourceSurface === "sql_worksheet" && row.sourceRef)
    return "/sql-studio?worksheetId=" + ref;
  if (row.sourceSurface === "data_lineage" && row.kind === "data_lineage")
    return "/lineage?graphRid=" + encodeURIComponent(row.rid);
  return null;
}
export function folderPath(id: string | null, folders: ProjectFolder[]) {
  const index = new Map(folders.map((f) => [f.id, f]));
  const seen = new Set<string>();
  const result: ProjectFolder[] = [];
  while (id && !seen.has(id)) {
    const f = index.get(id);
    if (!f) break;
    result.unshift(f);
    seen.add(id);
    id = f.parentFolderId;
  }
  return result;
}

const EMPTY: ResourceBrowserSnapshot = { projects: [], folders: [], items: [] };

function useWorkspaceRows(
  enable: boolean,
  snapshot: ResourceBrowserSnapshot,
  scopeKey: string,
) {
  const client = useFoundryLiteClient();
  const opts = { enabled: enable };
  const datasets = useScreenQuery(
    ["files", scopeKey, "datasets"],
    () => client.datasets.list(),
    opts,
  );
  const sources = useScreenQuery(
    ["files", scopeKey, "sources"],
    () => client.sources.list(),
    opts,
  );
  const branches = useScreenQuery(
    ["files", scopeKey, "pipelines"],
    () => client.pipelines.branches.list({ limit: 100 }),
    opts,
  );
  const catalog = useScreenQuery(
    ["files", scopeKey, "ontology"],
    () => client.ontology.catalog(),
    opts,
  );
  const sets = useScreenQuery(
    ["files", scopeKey, "object-sets"],
    () => client.objectSets.summaries(),
    opts,
  );
  const apps = useScreenQuery(
    ["files", scopeKey, "developer"],
    () => client.developerConsole.osdkApplications.list(),
    opts,
  );
  const all = [datasets, sources, branches, catalog, sets, apps];
  const names = [
    "데이터셋",
    "소스",
    "파이프라인",
    "온톨로지",
    "객체 세트",
    "개발자 앱",
  ];
  const errors = all.flatMap((r, i) =>
    r.error && !isActiveOntologyMissingError(r.error) ? [names[i]] : [],
  );
  const rows = useMemo(() => {
    if (!enable) return [];
    const seen = new Set(snapshot.items.map(catalogSurfaceKey));
    return [
      ...toDatasetRows(datasets.data ?? []),
      ...toSourceRows(sources.data ?? []),
      ...toPipelineBranchRows(branches.data?.items ?? []),
      ...(catalog.data ? toOntologyRows(catalog.data) : []),
      ...toObjectSetRows(sets.data?.items ?? []),
      ...toOsdkAppRows(apps.data ?? []),
    ].filter((row) => !row.surfaceKey || !seen.has(row.surfaceKey));
  }, [
    enable,
    snapshot,
    datasets.data,
    sources.data,
    branches.data,
    catalog.data,
    sets.data,
    apps.data,
  ]);
  return {
    rows,
    errors,
    reload: () =>
      enable ? Promise.all(all.map((s) => s.reload())) : Promise.resolve(),
    busy: all.some((q) => q.isLoading || q.isRefreshing),
  };
}

function useCatalogActions(
  snapshot: ResourceBrowserSnapshot,
  reload: () => Promise<void>,
  user: string,
) {
  const client = useFoundryLiteClient();
  const running = useRef(new Set<string>());
  const [pendingRids, setPending] = useState<ReadonlySet<string>>(new Set());
  async function run(
    rid: string,
    action: string,
    write: (options: { idempotencyKey: string }) => Promise<unknown>,
    done: string | null,
  ) {
    if (running.current.has(rid)) return false;
    running.current.add(rid);
    setPending(new Set(running.current));
    const options = {
      idempotencyKey: idempotencyKey(
        "resources." + action,
        encodeURIComponent(rid),
      ),
    };
    try {
      await retryWithBackoff(() => write(options));
      await reload();
      notifyFavorites();
      if (done) toast.success(done, { position: "bottom-center" });
      return true;
    } catch (caught) {
      const error = normalizeFoundryLiteError(caught);
      if (error.status === 409 || error.status === 403) await reload();
      toast.error(
        error.status === 409
          ? "다른 변경이 반영됐습니다. 최신 내용을 확인해 주세요."
          : error.status === 403
            ? "이 작업을 수행할 권한이 없습니다."
            : error.message,
        { description: error.requestId ?? undefined },
      );
      return false;
    } finally {
      running.current.delete(rid);
      setPending(new Set(running.current));
    }
  }
  function toggleFavorite(rid: string) {
    const was = snapshot.items.find((row) => row.rid === rid)?.isFavorite;
    return run(
      rid,
      "favorite",
      (opts) =>
        was
          ? client.resources.favorites.delete(rid, opts)
          : client.resources.favorites.set(rid, opts),
      null,
    );
  }
  function changeStatus(rid: string, restore: boolean) {
    return run(
      rid,
      restore ? "restore" : "trash",
      (opts) =>
        restore
          ? client.resources.items.restore(rid, opts)
          : client.resources.items.trash(rid, opts),
      restore
        ? "파일을 원래 위치에 복원했습니다."
        : "파일을 휴지통으로 옮겼습니다.",
    );
  }
  function folderStatus(folder: ProjectFolder, restore: boolean) {
    return run(
      folder.rid,
      restore ? "restore-folder" : "trash-folder",
      (opts) =>
        restore
          ? client.resources.folders.restore(folder.projectId, folder.id, opts)
          : client.resources.folders.trash(folder.projectId, folder.id, opts),
      restore
        ? "폴더와 함께 이동한 파일을 복원했습니다."
        : "폴더와 내용을 휴지통으로 옮겼습니다.",
    );
  }
  function moveFolder(folder: ProjectFolder, parentFolderId: string | null) {
    return run(
      folder.rid,
      "move-folder",
      (opts) =>
        client.resources.folders.move(
          folder.projectId,
          folder.id,
          { parentFolderId },
          opts,
        ),
      "폴더를 이동했습니다.",
    );
  }
  function moveFile(rid: string, folderId: string | null, projectId?: string) {
    const destination =
      projectId ?? snapshot.items.find((row) => row.rid === rid)?.projectId;
    if (!destination) return Promise.resolve(false);
    return run(
      rid,
      "move",
      (opts) =>
        client.resources.items.move(
          rid,
          { projectId: destination, folderId },
          opts,
        ),
      "파일을 이동했습니다.",
    );
  }
  function edit(entry: Entry, patch: Partial<CatalogEditRequest>) {
    const payload = {
      ...patch,
      expectedUpdatedAt: entry.updatedAt,
      entryType: entry.entryType,
    };
    return run(
      entry.rid,
      "edit",
      (opts) =>
        client.resources.projects.editEntry(
          entry.projectId,
          entry.rid,
          payload,
          opts,
        ),
      "변경 사항을 저장했습니다.",
    );
  }
  function syncCatalog(projectId: string) {
    return run(
      projectId,
      "reconcile",
      (opts) => client.resources.admin.reconcile({ projectId }, opts),
      "프로젝트 카탈로그를 동기화했습니다.",
    );
  }
  async function createPersonal() {
    const existing = snapshot.projects.find(
      (p) => p.metadata.kind === "personal" && p.createdByUserId === user,
    );
    if (existing) return existing.id;
    let id: string | null = null;
    const success = await run(
      "personal",
      "personal",
      async (opts) => {
        const created = await client.resources.projects.create(
          { displayName: "내 파일", metadata: { kind: "personal" } },
          opts,
        );
        id = created.id;
      },
      "개인 파일 공간을 만들었습니다.",
    );
    return success ? id : null;
  }
  return {
    pendingRids,
    toggleFavorite,
    createPersonal,
    moveToTrash: (rid: string) => changeStatus(rid, false),
    restoreFromTrash: (rid: string) => changeStatus(rid, true),
    folderStatus,
    moveFolder,
    moveFile,
    edit,
    syncCatalog,
  };
}

export function useResourceBrowser(
  projectId: string | null,
  scope: FilesScope,
) {
  const client = useFoundryLiteClient();
  const { context } = useBrowserSession();
  const user = context.userId ?? "";
  const key = JSON.stringify([context.tenantId, user, context.roles]);
  const query = useProjectsQuery(["files", "browser", key], () =>
    client.resources.items.browse({ includeTrashed: true }),
  );
  const snapshot = query.data ?? EMPTY;
  const workspace = useWorkspaceRows(
    !projectId && (scope === "all" || scope === "data"),
    snapshot,
    key,
  );
  const activeProject =
    snapshot.projects.find((p) => p.id === projectId) ?? null;
  const roles = new Map(snapshot.projects.map((p) => [p.id, p]));
  const folders = snapshot.folders.filter((f) => f.projectId === projectId);
  const allRows = useMemo(
    () =>
      toCatalogRows(
        snapshot.items,
        new Map(snapshot.folders.map((f) => [f.id, f])),
      ),
    [snapshot],
  );
  const rows = allRows.filter((r) => r.projectId === projectId && !r.isTrashed);
  const trashedRows = allRows.filter(
    (r) => r.projectId === projectId && r.isTrashed,
  );
  const actions = useCatalogActions(snapshot, query.reload, user);
  const canSyncCatalog = context.roles?.includes("admin") ?? false;
  const reloadAll = async () => {
    await Promise.all([query.reload(), workspace.reload()]);
  };
  return {
    snapshot,
    query,
    user,
    roles,
    activeProject,
    projects: snapshot.projects,
    folders,
    allRows,
    rows,
    trashedRows,
    tree: buildFolderTree(folders, rows),
    workspace,
    canSyncCatalog,
    reloadAll,
    ...actions,
  };
}
export type ResourceBrowserState = ReturnType<typeof useResourceBrowser>;
