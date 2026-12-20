import type { ProjectFolder } from "@foundry-lite/sdk";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { X } from "lucide-react";
import { ErrorState } from "@/components/shared/ErrorState";
import { LoadingState } from "@/components/shared/LoadingState";
import { Button } from "@/components/ui/button";
import {
  CatalogCreateDialog,
  type CatalogCreateMode,
} from "./CatalogCreateDialog";
import {
  MoveEntryDialog,
  TrashFolderDialog,
  type LocationChange,
} from "./CatalogLocationDialogs";
import { EntryEditor } from "./EntryEditor";
import { FilesLanding, FilesTabs } from "./FilesLanding";
import { PermissionPanel } from "./PermissionPanel";
import { ResolveReference } from "./ResolveReference";
import { ProjectDashboard } from "./ProjectDashboard";
import { ResourceDetailDrawer } from "./ResourceDetailDrawer";
import type { FileItem } from "./ResourceTable";
import type { ResourceRow } from "./resource-model";
import {
  fileEntry,
  isPinned,
  openTarget,
  projectHref,
  useResourceBrowser,
  type Entry,
  type FilesScope,
  type WorkspaceNav,
} from "./use-resource-browser";

function filesScope(value: string | null): FilesScope {
  return value === "projects" ||
    value === "your" ||
    value === "shared" ||
    value === "data"
    ? value
    : "all";
}
function area(value: string | null): WorkspaceNav {
  return value === "cover" ||
    value === "usage" ||
    value === "catalog" ||
    value === "references" ||
    value === "access" ||
    value === "trash"
    ? value
    : "files";
}

export default function ProjectsPage() {
  const [params] = useSearchParams();
  const rid = params.get("reference");
  return rid ? <ResolveReference key={rid} rid={rid} /> : <FileBrowser />;
}
function FileBrowser() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const loc = useLocation();
  const projectId = params.get("projectId");
  const scope = filesScope(params.get("scope"));
  const nav = area(params.get("view"));
  const browser = useResourceBrowser(projectId, scope);
  const project = browser.activeProject;
  const requestedFolder = nav === "files" ? params.get("folderId") : null;
  const folder =
    browser.folders.find(
      (f) => f.id === requestedFolder && f.status === "active",
    ) ?? null;
  const [picked, setPicked] = useState<{
    path: string;
    rid: string | null;
    kind?: ResourceRow["kind"];
  } | null>(null);
  const [create, setCreate] = useState<CatalogCreateMode | null>(null);
  const [editor, edit] = useState<Entry | null>(null);
  const [transfer, move] = useState<LocationChange | null>(null);
  const [trashing, trash] = useState<ProjectFolder | null>(null);
  const [sharing, share] = useState(false);
  const [accessRevision, refreshAccess] = useState(0);
  const [created, setCreated] = useState<{
    mode: CatalogCreateMode;
    id: string;
  } | null>(null);
  const path = loc.pathname + loc.search;
  const chosen = picked?.path === path ? picked.rid : params.get("rid");
  const kind = picked?.path === path ? picked.kind : null;
  const selected =
    [...browser.allRows, ...browser.workspace.rows].find(
      (row) =>
        row.rid === chosen &&
        (!kind || row.kind === kind) &&
        (!projectId || row.projectId === projectId),
    ) ?? null;
  const rowProject = selected?.projectId
    ? (browser.roles.get(selected.projectId) ?? null)
    : null;
  const entry = selected ? fileEntry(selected) : null;
  const busy = browser.pendingRids;
  const lookup = params.get("lookup");

  useEffect(() => {
    share(false);
    edit(null);
    move(null);
    trash(null);
    setPicked(null);
  }, [path]);
  useEffect(() => {
    if (!lookup || !browser.query.data) return;
    const known = browser.query.data;
    const project = known.projects.find((p) => p.rid === lookup);
    const folder = known.folders.find((f) => f.rid === lookup);
    const file = known.items.find((r) => r.rid === lookup);
    if (project) navigate(projectHref(project.id), { replace: true });
    else if (folder)
      navigate(
        projectHref(
          folder.projectId,
          folder.status === "active" ? folder.id : null,
          null,
          folder.status === "active" ? "files" : "trash",
        ),
        { replace: true },
      );
    else if (file)
      navigate(
        projectHref(
          file.projectId,
          file.folderId,
          file.rid,
          file.status === "active" ? "files" : "trash",
        ),
        { replace: true },
      );
  }, [lookup, browser.query.data, navigate]);

  const chooseProject = (id: string) => navigate(projectHref(id));
  const go = (view: WorkspaceNav, folderId?: string | null) => {
    if (projectId) navigate(projectHref(projectId, folderId, null, view));
    share(false);
    setPicked(null);
  };
  const close = () => {
    setPicked({ path, rid: null });
    if (params.has("rid")) {
      const next = new URLSearchParams(params);
      next.delete("rid");
      navigate(
        { pathname: loc.pathname, search: next.toString() },
        { replace: true },
      );
    }
  };
  const changeStatus = async (rid: string, shouldRestore: boolean) => {
    close();
    const ok = shouldRestore
      ? await browser.restoreFromTrash(rid)
      : await browser.moveToTrash(rid);
    if (!ok)
      setPicked((current) =>
        current?.path === path && current.rid === null
          ? { path, rid }
          : current,
      );
  };
  const select = (item: FileItem) => {
    if (item.type === "project") {
      chooseProject(item.project.id);
      return;
    }
    if (item.type === "folder") {
      if (item.folder.status === "active")
        navigate(projectHref(item.folder.projectId, item.folder.id));
      return;
    }
    const row = item.row;
    share(false);
    setPicked({ path, rid: row.rid, kind: row.kind });
  };
  const open = (item: FileItem) => {
    const to =
      item.type === "resource" && !item.row.isTrashed
        ? openTarget(item.row)
        : null;
    if (to) navigate(to);
    else select(item);
  };
  const afterCreate = () => {
    setCreate(null);
    if (created?.mode === "project") chooseProject(created.id);
    setCreated(null);
  };
  if (browser.query.isLoading)
    return (
      <div className="p-5">
        <LoadingState rowCount={9} />
      </div>
    );
  if (browser.query.error)
    return (
      <div className="p-5">
        <ErrorState
          error={browser.query.error}
          onRetry={() => void browser.reloadAll()}
        />
      </div>
    );
  if (
    (projectId &&
      (!project ||
        project.role === "discoverer" ||
        (requestedFolder && !folder))) ||
    lookup
  )
    return (
      <div className="p-6 text-sm">
        <h1 className="font-semibold">
          {lookup
            ? "항목을 찾을 수 없습니다"
            : requestedFolder && project
              ? "폴더를 열 수 없습니다"
              : "프로젝트를 열 수 없습니다"}
        </h1>
        <p className="my-2 text-xs text-muted-foreground">
          현재 접근 권한과 항목의 위치를 확인해 주세요.
        </p>
        <Link
          className="text-xs text-primary hover:underline"
          to={
            project && project.role !== "discoverer"
              ? projectHref(project.id)
              : "/projects"
          }
        >
          목록으로 돌아가기
        </Link>
      </div>
    );

  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden">
      {!project && <FilesTabs scope={scope} />}
      <div className="relative flex min-h-0 min-w-0 flex-1">
        {project ? (
          <ProjectDashboard
            key={project.id}
            accessRevision={accessRevision}
            browser={browser}
            project={project}
            folder={folder}
            nav={nav}
            go={go}
            chooseProject={chooseProject}
            create={() => setCreate("folder")}
            share={() => {
              setPicked({ path, rid: null });
              share(true);
            }}
            edit={edit}
            move={(target) => move({ kind: "folder", folder: target })}
            trash={trash}
            selected={chosen}
            select={select}
            open={open}
          />
        ) : (
          <FilesLanding
            key={scope}
            browser={browser}
            scope={scope}
            onCreate={() => setCreate("project")}
            selected={chosen}
            onSelect={select}
            onOpen={open}
            onPersonal={() =>
              void browser.createPersonal().then((id) => {
                if (id) chooseProject(id);
              })
            }
          />
        )}
        {project && sharing ? (
          <aside className="absolute inset-y-0 right-0 z-20 w-[min(21rem,92vw)] shrink-0 overflow-y-auto border-l bg-white p-3 shadow-lg lg:static lg:shadow-none">
            <header className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold">프로젝트 공유</h2>
              <Button
                size="icon"
                variant="ghost"
                className="size-6"
                aria-label="공유 닫기"
                onClick={() => {
                  share(false);
                  close();
                }}
              >
                <X className="size-4" />
              </Button>
            </header>
            <PermissionPanel
              key={project.id}
              project={project}
              onChanged={() => {
                refreshAccess((v) => v + 1);
                void browser.query.reload();
              }}
            />
          </aside>
        ) : selected ? (
          <ResourceDetailDrawer
            browser={browser}
            key={selected.rid}
            row={selected}
            project={rowProject}
            folders={browser.snapshot.folders.filter(
              (f) => f.projectId === selected.projectId,
            )}
            isPending={busy.has(selected.rid)}
            onToggleFavorite={(rid) => void browser.toggleFavorite(rid)}
            onMoveToTrash={(rid) => void changeStatus(rid, false)}
            onRestore={(rid) => void changeStatus(rid, true)}
            onMoveToFolder={(rid, folderId) =>
              void browser.moveFile(rid, folderId).then((ok) => {
                if (ok && project && nav === "files")
                  navigate(projectHref(project.id, folderId, rid));
              })
            }
            onClose={close}
            onChanged={() => void browser.query.reload()}
            onEdit={() => edit(entry)}
            onPin={() => {
              if (entry)
                void browser.edit(entry, { isPinned: !isPinned(entry) });
            }}
            onTransfer={() => move({ kind: "file", row: selected })}
          />
        ) : null}
      </div>
      <CatalogCreateDialog
        mode={create}
        activeProject={project}
        folders={browser.folders}
        initialFolderId={folder?.id}
        onClose={afterCreate}
        onCreated={(result) => {
          setCreated(result);
          void browser.query.reload();
        }}
      />
      {editor && (
        <EntryEditor
          entry={editor}
          browser={browser}
          onClose={() => edit(null)}
        />
      )}
      {transfer && (
        <MoveEntryDialog
          browser={browser}
          target={transfer}
          onClose={() => move(null)}
          onDone={() => {
            move(null);
            if (transfer.kind === "file") close();
          }}
        />
      )}
      {trashing && (
        <TrashFolderDialog
          browser={browser}
          folder={trashing}
          onClose={() => trash(null)}
          onDone={() => {
            trash(null);
            go("files", trashing.parentFolderId);
          }}
        />
      )}
    </div>
  );
}
