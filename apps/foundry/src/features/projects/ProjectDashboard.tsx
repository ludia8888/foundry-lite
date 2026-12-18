import type { ProjectFolder, ResourceProject } from "@foundry-lite/sdk";
import {
  ChevronRight,
  Folder,
  FolderInput,
  FolderPlus,
  PanelLeft,
  PenLine,
  Pin,
  RefreshCw,
  Search,
  Share2,
  Star,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ProjectCover, ProjectSummary } from "./ProjectInfo";
import { ReferenceButton } from "./ReferenceButton";
import { ProjectAccessGraph } from "./ProjectAccessGraph";
import { ProjectSidebar } from "./ProjectSidebar";
import { Documentation } from "./EntryEditor";
import {
  FileGlyph,
  ResourceTable,
  display,
  type FileItem,
  matches,
  typeOf,
} from "./ResourceTable";
import {
  canEdit,
  coverText,
  folderPath,
  isPinned,
  folderEntry,
  projectEntry,
  projectHref,
  type Entry,
  type ResourceBrowserState,
  type WorkspaceNav,
} from "./use-resource-browser";

export type ProjectDashboardProps = Props;
type Props = {
  browser: ResourceBrowserState;
  accessRevision: number;
  project: ResourceProject;
  folder: ProjectFolder | null;
  nav: WorkspaceNav;
  go: (nav: WorkspaceNav, folder?: string | null) => void;
  chooseProject: (id: string) => void;
  create: () => void;
  share: () => void;
  edit: (entry: Entry) => void;
  move: (folder: ProjectFolder) => void;
  trash: (folder: ProjectFolder) => void;
  selected: string | null;
  select: (item: FileItem) => void;
  open: (item: FileItem) => void;
};
const titles: Record<WorkspaceNav, string> = {
  files: "파일",
  catalog: "프로젝트 카탈로그",
  references: "참조",
  trash: "휴지통",
  cover: "표지",
  usage: "프로젝트 사용 현황",
  access: "접근 권한 그래프",
};
function DashboardHeader(props: Props & { toggleSidebar: () => void }) {
  const { browser, project, folder, nav, share, edit, toggleSidebar } = props;
  const path = folderPath(folder?.id ?? null, browser.folders);
  return (
    <header className="flex h-10 shrink-0 items-center gap-1.5 border-b bg-white px-2.5 text-xs">
      <Button
        size="icon"
        variant="ghost"
        className="size-7"
        aria-label="탐색 패널 전환"
        onClick={toggleSidebar}
      >
        <PanelLeft className="size-3.5" />
      </Button>
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto whitespace-nowrap">
        <Link to="/projects" className="text-slate-600 hover:underline">
          전체 파일
        </Link>
        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
        <Link
          to={projectHref(project.id)}
          className="font-semibold hover:text-primary"
        >
          {project.displayName}
        </Link>
        {path.map((f) => (
          <Link
            key={f.id}
            className="inline-flex items-center gap-1 hover:text-primary"
            to={projectHref(project.id, f.id)}
          >
            <ChevronRight className="size-3.5 text-muted-foreground" />
            {f.displayName}
          </Link>
        ))}
        {nav !== "files" && (
          <>
            <ChevronRight className="size-3.5 text-muted-foreground" />
            {titles[nav]}
          </>
        )}
      </div>
      {canEdit(project) && (
        <Button
          size="sm"
          variant="ghost"
          aria-label="프로젝트 편집"
          className="h-7 px-2"
          onClick={() => edit(projectEntry(project))}
        >
          <PenLine className="size-3.5" />
          <span className="hidden xl:inline">프로젝트 편집</span>
        </Button>
      )}
      <Button
        size="sm"
        variant="ghost"
        aria-label="새로고침"
        className="h-7 px-2"
        disabled={browser.query.isRefreshing}
        onClick={() => void browser.reloadAll()}
      >
        <RefreshCw
          className={cn(
            "size-3.5",
            browser.query.isRefreshing && "animate-spin",
          )}
        />
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={
          !browser.canSyncCatalog || browser.pendingRids.has(project.id)
        }
        title={
          browser.canSyncCatalog
            ? "관리자 카탈로그 동기화"
            : "관리자 권한이 필요합니다."
        }
        className="hidden h-7 px-2 text-[11px] md:inline-flex"
        onClick={() => void browser.syncCatalog(project.id)}
      >
        카탈로그 동기화
      </Button>
      <Button
        size="sm"
        variant="outline"
        className="h-7 gap-1 px-2 text-xs"
        onClick={share}
      >
        <Share2 className="size-3.5" />
        공유
      </Button>
    </header>
  );
}
function Pinned({
  items,
  select,
}: {
  items: FileItem[];
  select: (item: FileItem) => void;
}) {
  return (
    <section className="flex h-9 shrink-0 items-center gap-2 overflow-x-auto rounded-[3px] border bg-white px-2.5 text-[11.5px] whitespace-nowrap">
      <Pin className="size-3.5 shrink-0 fill-slate-600 text-slate-600" />
      <h2 className="font-semibold">고정됨</h2>
      {items.length ? (
        items.map((item) => (
          <button
            type="button"
            className="inline-flex max-w-52 shrink-0 items-center gap-1.5 rounded-sm border bg-slate-50 px-2 py-1 text-left hover:border-blue-400"
            key={display(item).rid}
            onClick={() => select(item)}
          >
            <FileGlyph item={item} />
            <span className="truncate">{display(item).displayName}</span>
          </button>
        ))
      ) : (
        <p className="text-muted-foreground">
          중요한 파일이나 폴더를 여기에 고정할 수 있습니다.
        </p>
      )}
      <span className="ml-auto text-muted-foreground">{items.length}개</span>
    </section>
  );
}
function FolderBar({ folder, project, browser, edit, trash, move }: Props) {
  if (!folder) return null;
  return (
    <section className="shrink-0 rounded-sm border bg-white px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        <Folder className="size-4 fill-amber-300 text-amber-600" />
        <h2 className="min-w-0 flex-1 truncate font-semibold">
          {folder.displayName}
        </h2>
        {canEdit(project) && (
          <>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 gap-1 px-2 text-[11px]"
              onClick={() => edit(folderEntry(folder))}
            >
              <PenLine className="size-3" />
              폴더 편집
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 gap-1 px-2 text-[11px]"
              onClick={() =>
                void browser.edit(folderEntry(folder), {
                  isPinned: !isPinned(folder),
                })
              }
            >
              <Pin className="size-3" />
              {isPinned(folder) ? "고정 해제" : "폴더 고정"}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 gap-1 px-2 text-[11px]"
              onClick={() => move(folder)}
            >
              <FolderInput className="size-3" />
              폴더 이동
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 gap-1 px-2 text-[11px] text-red-700"
              onClick={() => trash(folder)}
            >
              <Trash2 className="size-3" />
              폴더 휴지통으로
            </Button>
          </>
        )}
      </div>
      {typeof folder.metadata.description === "string" &&
        folder.metadata.description && (
          <p className="mt-1 text-muted-foreground">
            {folder.metadata.description}
          </p>
        )}
      {coverText(folder) && (
        <div className="mt-2 max-h-40 overflow-y-auto border-t pt-2">
          <Documentation text={coverText(folder)} />
        </div>
      )}
    </section>
  );
}
function FolderFiles(props: Props) {
  const {
    browser,
    folder,
    project,
    nav,
    create,
    select,
    selected,
    open,
    edit,
  } = props;
  const [keyword, setKeyword] = useState("");
  const [star, toggleStar] = useState(false);
  const [kind, filter] = useState("");
  const trash = nav === "trash";
  const files: FileItem[] = (trash ? browser.trashedRows : browser.rows).map(
    (row) => ({ type: "resource", row }),
  );
  const dirs: FileItem[] = browser.folders
    .filter((f) => (trash ? f.status === "trashed" : f.status === "active"))
    .map((folder) => ({ type: "folder", folder }));
  const references = nav === "references";
  const all = references
    ? files.filter(
        (item) =>
          item.type === "resource" &&
          item.row.sourceSurface === "project_reference",
      )
    : [...dirs, ...files];
  const pinned = all.filter((i) => isPinned(display(i)));
  const inside = all.filter(
    (i) =>
      nav !== "files" ||
      (i.type === "folder"
        ? i.folder.parentFolderId
        : i.type === "resource"
          ? i.row.folderId
          : null) === (folder?.id ?? null),
  );
  const shown = inside.filter(
    (i) =>
      matches(i, keyword) &&
      (!kind || typeOf(i) === kind) &&
      (!star || (i.type === "resource" && i.row.isFavorite)),
  );
  return (
    <>
      {!trash && !folder && !references && (
        <Pinned items={pinned} select={select} />
      )}
      {references && (
        <p className="rounded-sm border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-slate-700">
          다른 프로젝트의 파일과 작업 공간의 데이터셋을 연결합니다. 참조를
          휴지통에 보내도 원본은 유지됩니다.
        </p>
      )}
      <FolderBar {...props} />
      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        <h2 className="mr-2 text-[13px] font-semibold">{titles[nav]}</h2>
        <span className="text-[11px] text-muted-foreground">
          {shown.length}개
        </span>
        <span className="flex-1" />
        <label className="flex h-7 items-center gap-1 rounded-[3px] border bg-white px-2">
          <Search className="size-3.5 text-slate-500" />
          <input
            value={keyword}
            className="w-36 bg-transparent text-xs outline-none"
            placeholder="이름 또는 RID 검색"
            onChange={(e) => setKeyword(e.target.value)}
          />
        </label>
        <select
          aria-label="파일 유형"
          value={kind}
          className="h-7 max-w-36 rounded-[3px] border bg-white px-1.5 text-xs"
          onChange={(e) => filter(e.target.value)}
        >
          <option value="">타입 전체</option>
          {[...new Set(inside.map(typeOf))].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
        {!trash && (
          <Button
            size="sm"
            aria-label="즐겨찾기만"
            aria-pressed={star}
            className="h-7 px-2"
            variant="outline"
            onClick={() => toggleStar(!star)}
          >
            <Star
              className={cn(
                "size-3.5",
                star && "fill-amber-400 text-amber-700",
              )}
            />
          </Button>
        )}
        {!trash && canEdit(project) && (
          <ReferenceButton browser={browser} initialFolder={folder?.id} />
        )}
        {!trash && !references && canEdit(project) && (
          <Button
            type="button"
            size="sm"
            className="h-7 gap-1 rounded-[3px] bg-emerald-700 px-2.5 text-xs text-white hover:bg-emerald-800"
            onClick={create}
          >
            <FolderPlus className="size-3.5" />새 폴더
          </Button>
        )}
      </div>
      <ResourceTable
        items={shown}
        browser={browser}
        selected={selected}
        isTrash={trash}
        onSelect={select}
        onOpen={open}
        onEditFolder={trash ? undefined : (f) => edit(folderEntry(f))}
      />
    </>
  );
}

export function ProjectDashboard(props: Props) {
  const [show, toggle] = useState(() => window.innerWidth >= 768);
  const {
    browser,
    project,
    nav,
    chooseProject,
    folder,
    go,
    create,
    share,
    edit,
  } = props;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <DashboardHeader {...props} toggleSidebar={() => toggle(!show)} />
      <div className="relative flex min-h-0 flex-1">
        {show && (
          <div className="absolute inset-y-0 left-0 z-10 flex shadow-md md:static md:shadow-none">
            <ProjectSidebar
              browser={browser}
              nav={nav}
              folderId={folder?.id ?? null}
              go={(view, id) => {
                go(view, id);
                if (window.innerWidth < 768) toggle(false);
              }}
              chooseProject={chooseProject}
              create={create}
              share={share}
            />
          </div>
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 bg-[#f6f8fa] p-3">
          {nav === "access" ? (
            <ProjectAccessGraph
              browser={browser}
              project={project}
              share={share}
              revision={props.accessRevision}
            />
          ) : nav === "cover" ? (
            <ProjectCover project={project} edit={edit} />
          ) : nav === "usage" ? (
            <ProjectSummary browser={browser} />
          ) : (
            <FolderFiles key={nav + "-" + (folder?.id ?? "")} {...props} />
          )}
        </div>
      </div>
    </div>
  );
}
