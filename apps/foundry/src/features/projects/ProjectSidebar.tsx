import {
  Briefcase,
  ChevronDown,
  ChevronRight,
  FolderClosed,
  FolderPlus,
  Library,
  Link2,
  Trash2,
  FileText,
  ChartColumn,
  ChartNetwork,
  Users,
  Files,
} from "lucide-react";
import { useState, Fragment } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { FolderNode } from "./resource-model";
import {
  canEdit,
  type ResourceBrowserState,
  type WorkspaceNav,
  trashRoot,
} from "./use-resource-browser";
interface FolderRowProps {
  node: FolderNode;
  depth: number;
  selectedFolderId: string | null;
  onSelectFolder: (folderId: string | null) => void;
}

function FolderRow({
  node,
  depth,
  selectedFolderId,
  onSelectFolder,
}: FolderRowProps) {
  const [isExpanded, setIsExpanded] = useState(true);
  const hasChildren = node.children.length > 0;
  const isSelected = selectedFolderId === node.id;
  const Chevron = isExpanded ? ChevronDown : ChevronRight;

  return (
    <div>
      <div
        className={cn(
          "flex h-7 items-center gap-1 rounded pr-2 text-[12px] hover:bg-muted/60",
          isSelected && "bg-accent font-medium hover:bg-accent",
        )}
        style={{ paddingLeft: `${8 + depth * 14}px` }}
      >
        {hasChildren ? (
          <button
            type="button"
            aria-label={isExpanded ? "폴더 접기" : "폴더 펼치기"}
            className="flex size-4 shrink-0 items-center justify-center text-muted-foreground"
            onClick={(event) => {
              event.stopPropagation();
              setIsExpanded((previous) => !previous);
            }}
          >
            <Chevron className="size-3.5" />
          </button>
        ) : (
          <span className="size-4 shrink-0" />
        )}
        <button
          type="button"
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-1 text-left"
          onClick={() => onSelectFolder(node.id)}
        >
          <FolderClosed className="size-3.5 shrink-0 text-warning" />
          <span className="min-w-0 flex-1 truncate">{node.label}</span>
          <span className="font-mono text-[11px] text-muted-foreground">
            {node.count}
          </span>
        </button>
      </div>
      {hasChildren && isExpanded
        ? node.children.map((child) => (
            <FolderRow
              key={child.id}
              node={child}
              depth={depth + 1}
              selectedFolderId={selectedFolderId}
              onSelectFolder={onSelectFolder}
            />
          ))
        : null}
    </div>
  );
}

type SideProps = {
  browser: ResourceBrowserState;
  folderId: string | null;
  nav: WorkspaceNav;
  go: (nav: WorkspaceNav, folder?: string | null) => void;
  chooseProject: (id: string) => void;
  create: () => void;
  share: () => void;
};
export function ProjectSidebar({
  browser,
  nav,
  folderId,
  go,
  chooseProject,
  create,
  share,
}: SideProps) {
  const active = browser.activeProject;
  if (!active) return null;
  const trashCount =
    browser.trashedRows.filter((f) => !trashRoot(f.metadata)).length +
    browser.folders.filter(
      (f) => f.status === "trashed" && !trashRoot(f.metadata),
    ).length;
  const sections: [WorkspaceNav, string, typeof Files, number?][] = [
    ["cover", "표지", FileText],
    ["files", "파일", Files, browser.rows.length],
    ["catalog", "프로젝트 카탈로그", Library, browser.rows.length],
    [
      "references",
      "참조",
      Link2,
      browser.rows.filter((r) => r.sourceSurface === "project_reference")
        .length,
    ],
    ["trash", "휴지통", Trash2, trashCount],
    ["usage", "프로젝트 사용 현황", ChartColumn],
  ];
  if (active.role === "owner")
    sections.push(["access", "접근 권한 그래프", ChartNetwork]);
  return (
    <aside
      aria-label="프로젝트 탐색"
      className="flex w-[218px] shrink-0 flex-col gap-3 overflow-y-auto border-r bg-white p-2.5 text-xs"
    >
      <Select value={active.id} onValueChange={chooseProject}>
        <SelectTrigger
          aria-label="프로젝트 선택"
          className="h-8 w-full text-xs"
        >
          <Briefcase className="size-3.5 text-muted-foreground" />
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {browser.projects
            .filter((p) => p.role !== "discoverer")
            .map((project) => (
              <SelectItem key={project.id} value={project.id}>
                {project.displayName}
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
      {active.description && (
        <p className="line-clamp-4 px-1 text-[11px] leading-relaxed text-slate-600">
          {active.description}
        </p>
      )}
      <nav className="space-y-0.5 border-y py-2">
        {sections.map(([id, label, Icon, count]) => (
          <Fragment key={id}>
            {id === "cover" && (
              <p className="px-2 pb-1 font-semibold text-slate-700">미리보기</p>
            )}
            {id === "files" && (
              <p className="mt-2 border-t px-2 pt-3 pb-1 font-semibold text-slate-700">
                프로젝트
              </p>
            )}
            {id === "usage" && <div className="mt-1.5 border-t pt-1.5" />}
            <button
              type="button"
              className={cn(
                "flex h-8 w-full items-center gap-2 rounded-sm px-2 text-left hover:bg-slate-100",
                nav === id &&
                  "bg-blue-50 font-medium text-blue-700 hover:bg-blue-50",
              )}
              aria-current={nav === id ? "page" : undefined}
              onClick={() => go(id)}
            >
              <Icon className="size-3.5" />
              {label}
              {count !== undefined && (
                <span className="ml-auto text-[11px] tabular-nums">
                  {count}
                </span>
              )}
            </button>
          </Fragment>
        ))}
        <button
          className="flex h-8 w-full items-center gap-2 rounded-sm px-2 text-left hover:bg-slate-100"
          type="button"
          onClick={share}
        >
          <Users className="size-3.5" />
          프로젝트 권한
        </button>
      </nav>
      <div className="flex items-center justify-between px-1 text-[11px]">
        <h2 className="font-semibold">폴더</h2>
        {canEdit(active) && (
          <button
            type="button"
            onClick={create}
            className="inline-flex items-center gap-1 text-slate-600 hover:text-primary"
          >
            <FolderPlus className="size-3.5" />새 폴더
          </button>
        )}
      </div>
      <div className="space-y-1">
        {browser.tree.map((n) => (
          <FolderRow
            key={n.id}
            node={n}
            selectedFolderId={folderId}
            depth={0}
            onSelectFolder={(id) => go("files", id)}
          />
        ))}
        {!browser.tree.length && (
          <p className="px-1 text-[11px] text-muted-foreground">
            아직 폴더가 없습니다.
          </p>
        )}
      </div>
    </aside>
  );
}
