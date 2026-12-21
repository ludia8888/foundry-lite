import {
  AppWindow,
  Bot,
  PanelsTopLeft,
  ArrowDown,
  ArrowUp,
  Folder,
  Pin,
  Briefcase,
  ChevronRight,
  Box,
  Boxes,
  Cable,
  GitBranch,
  Layers,
  Link2,
  Package,
  RotateCcw,
  Star,
  Table2,
  FileCode2,
  Waypoints,
} from "lucide-react";
import { useState } from "react";
import type { StatusIntent } from "@/components/shared/StatusPill";
import { cn } from "@/lib/utils";

import type { ResourceKind, ResourceRow } from "./resource-model";
import { RESOURCE_KIND_META } from "./resource-model";
import type { ProjectFolder, ResourceProject } from "@foundry-lite/sdk";
import {
  tagsOf,
  isPinned,
  canEdit,
  trashRoot,
  type ResourceBrowserState,
} from "./use-resource-browser";

const KIND_ICONS: Record<ResourceKind, typeof Table2> = {
  object_exploration: Layers,
  aip_draft: PanelsTopLeft,
  aip_publication: Bot,
  sql_worksheet: FileCode2,
  data_lineage: Waypoints,
  dataset: Table2,
  dataset_link: Table2,
  file_reference: Link2,
  source: Cable,
  pipeline_branch: GitBranch,
  object_type: Box,
  link_type: Link2,
  object_set: Layers,
  osdk_app: AppWindow,
  ontology: Boxes,
  registered: Package,
};

/** 리소스 종류별 아이콘 컬러 (Compass 리소스 아이콘 관례). */
const KIND_ICON_COLOR: Record<ResourceKind, string> = {
  object_exploration: "text-[#7961db]",
  aip_draft: "text-[#7961db]",
  aip_publication: "text-[#7961db]",
  sql_worksheet: "text-[#087f8c]",
  data_lineage: "text-[#7961db]",
  dataset: "text-[#2D72D2]",
  dataset_link: "text-[#2D72D2]",
  file_reference: "text-[#008075]",
  source: "text-[#C87619]",
  pipeline_branch: "text-[#0F9960]",
  object_type: "text-[#7961DB]",
  link_type: "text-[#7961DB]",
  object_set: "text-[#2D72D2]",
  osdk_app: "text-[#00847A]",
  ontology: "text-[#7961DB]",
  registered: "text-[#5F6B7C]",
};

const STATUS_INTENTS: Record<string, StatusIntent> = {
  active: "success",
  open: "info",
  disabled: "warning",
  archived: "neutral",
  trashed: "danger",
};

export function resourceStatusIntent(status: string | null): StatusIntent {
  if (!status) return "neutral";
  return STATUS_INTENTS[status] ?? "neutral";
}

export function ResourceKindIcon({
  kind,
  className,
}: {
  kind: ResourceKind;
  className?: string;
}) {
  const Icon = KIND_ICONS[kind];
  return (
    <Icon className={cn("size-4 shrink-0", KIND_ICON_COLOR[kind], className)} />
  );
}

export type FileItem =
  | { type: "project"; project: ResourceProject }
  | { type: "folder"; folder: ProjectFolder }
  | { type: "resource"; row: ResourceRow };

export function display(item: FileItem) {
  if (item.type === "project") return item.project;
  if (item.type === "folder") return item.folder;
  const row = item.row;
  return {
    rid: row.rid,
    displayName: row.name,
    updatedAt: row.updatedAt,
    metadata: row.metadata,
    description: row.description,
  };
}
export const projectOf = (item: FileItem) =>
  item.type === "project"
    ? item.project.id
    : item.type === "folder"
      ? item.folder.projectId
      : item.row.projectId;
export const typeOf = (item: FileItem) =>
  item.type === "project"
    ? "프로젝트"
    : item.type === "folder"
      ? "폴더"
      : RESOURCE_KIND_META[item.row.kind].label;
export function matches(item: FileItem, words: string) {
  const shown = display(item);
  const data = [
    shown.displayName,
    shown.rid,
    ...tagsOf(shown),
    typeOf(item),
    shown.metadata?.description,
    item.type === "project"
      ? item.project.description
      : item.type === "resource"
        ? item.row.description
        : "",
  ]
    .join(" ")
    .toLowerCase();
  return words
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .every((t) => data.includes(t));
}

export function FileGlyph({ item }: { item: FileItem }) {
  if (item.type === "project")
    return <Briefcase className="size-4 shrink-0 text-slate-600" />;
  if (item.type === "folder")
    return <Folder className="size-4 shrink-0 fill-amber-300 text-amber-600" />;
  return <ResourceKindIcon kind={item.row.kind} className="size-[15px]" />;
}

export function TimeLabel({ timestamp }: { timestamp: string | null }) {
  if (!timestamp) return <>—</>;
  const date = new Date(timestamp);
  if (!Number.isFinite(date.valueOf())) return <>—</>;
  const minutes = Math.floor((Date.now() - date.getTime()) / 60000);
  const short =
    minutes < 0 || minutes >= 1440
      ? date.toLocaleDateString("ko-KR", {
          year: "numeric",
          month: "short",
          day: "numeric",
        })
      : minutes === 0
        ? "방금 전"
        : minutes < 60
          ? minutes + "분 전"
          : Math.floor(minutes / 60) + "시간 전";
  return (
    <time dateTime={timestamp} title={date.toLocaleString("ko-KR")}>
      {short}
    </time>
  );
}
type TableProps = {
  browser: ResourceBrowserState;
  items: FileItem[];
  selected: string | null;
  onSelect: (item: FileItem) => void;
  onOpen: (item: FileItem) => void;
  onEditFolder?: (folder: ProjectFolder) => void;
  showProject?: boolean;
  isTrash?: boolean;
};
function EndControls({ item, props }: { item: FileItem; props: TableProps }) {
  const { browser, isTrash } = props;
  const project = browser.roles.get(projectOf(item) ?? "");
  const entry = display(item);
  const busy = browser.pendingRids.has(entry.rid);
  if (isTrash) {
    if (trashRoot(entry.metadata))
      return (
        <span className="text-[10px] text-muted-foreground">폴더와 함께</span>
      );
    if (!canEdit(project) || item.type === "project") return null;
    return (
      <button
        type="button"
        disabled={busy}
        className="inline-flex items-center gap-1 rounded-sm px-1.5 py-1 text-xs text-primary hover:bg-muted"
        onClick={(e) => {
          e.stopPropagation();
          if (item.type === "folder")
            void browser.folderStatus(item.folder, true);
          else void browser.restoreFromTrash(item.row.rid);
        }}
      >
        <RotateCcw className="size-3.5" />
        복원
      </button>
    );
  }
  if (item.type === "folder" && canEdit(project) && props.onEditFolder)
    return (
      <button
        type="button"
        className="rounded-sm px-2 py-1 text-[11px] text-primary hover:bg-muted"
        onClick={(e) => {
          e.stopPropagation();
          props.onEditFolder?.(item.folder);
        }}
        aria-label={entry.displayName + " 폴더 관리"}
      >
        관리
      </button>
    );
  if (item.type === "project" && project?.role === "discoverer")
    return (
      <span className="rounded border px-1.5 py-0.5 text-[10px]">
        목록만 공개
      </span>
    );
  if (item.type !== "resource")
    return <ChevronRight className="ml-auto size-3.5 text-muted-foreground" />;
  const row = item.row;
  if (row.origin === "surface") return null;
  return (
    <button
      type="button"
      title={row.isFavorite ? "즐겨찾기 해제" : "즐겨찾기 추가"}
      aria-label={row.isFavorite ? "즐겨찾기 해제" : "즐겨찾기 추가"}
      disabled={busy}
      className={cn(
        "inline-flex items-center rounded p-1 hover:bg-muted",
        row.isFavorite
          ? "text-amber-600"
          : "text-slate-300 hover:text-amber-600",
      )}
      onClick={(e) => {
        e.stopPropagation();
        void browser.toggleFavorite(row.rid);
      }}
    >
      <Star className={cn("size-3.5", row.isFavorite && "fill-amber-400")} />
    </button>
  );
}
function FileLine({ item, props }: { item: FileItem; props: TableProps }) {
  const entry = display(item);
  const project = props.browser.roles.get(projectOf(item) ?? "");
  const selected = entry.rid === props.selected;
  const disabled =
    item.type === "project" && item.project.role === "discoverer";
  const desc =
    item.type === "folder"
      ? "폴더"
      : item.type === "project"
        ? item.project.description
        : item.row.origin === "surface"
          ? "작업 공간 카탈로그"
          : item.row.folderLabel;
  const select = () => {
    if (!disabled) props.onSelect(item);
  };
  const open = () => {
    if (!disabled) props.onOpen(item);
  };
  return (
    <tr
      className={cn(
        "group h-8 border-b text-[12px] hover:bg-slate-50",
        selected && "bg-blue-50 hover:bg-blue-50",
        !disabled && "cursor-pointer",
      )}
      aria-selected={selected}
      onClick={select}
      onDoubleClick={(e) => {
        if (!(e.target as Element).closest("button")) open();
      }}
    >
      <td className="max-w-0 px-3 py-1">
        <div className="flex min-w-0 items-center gap-2">
          <FileGlyph item={item} />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <button
                type="button"
                className="min-w-0 truncate text-left font-medium hover:text-primary hover:underline disabled:text-muted-foreground"
                title={entry.displayName}
                disabled={disabled}
                onClick={(e) => {
                  e.stopPropagation();
                  select();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    open();
                  }
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  open();
                }}
              >
                {entry.displayName}
              </button>
              {isPinned(entry) && (
                <Pin
                  aria-label="고정됨"
                  className="size-3 shrink-0 fill-current text-slate-500"
                />
              )}
            </div>
            {props.showProject && (
              <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground">
                {item.type === "project"
                  ? desc || "프로젝트"
                  : [project?.displayName, desc].filter(Boolean).join(" / ")}
              </p>
            )}
          </div>
        </div>
      </td>
      <td className="hidden truncate px-2 text-[11px] text-muted-foreground sm:table-cell">
        {typeOf(item)}
      </td>
      <td className="hidden px-2 text-[11.5px] whitespace-nowrap text-slate-600 md:table-cell">
        <TimeLabel timestamp={entry.updatedAt} />
      </td>
      <td className="hidden max-w-0 px-2 lg:table-cell">
        <div className="flex items-center gap-1 overflow-hidden">
          {tagsOf(entry).map((t) => (
            <span
              key={t}
              title={t}
              className="max-w-32 truncate rounded-[2px] bg-[#edf1f5] px-1.5 py-0.5 text-[10px] text-slate-600"
            >
              {t}
            </span>
          ))}
        </div>
      </td>
      {props.showProject && (
        <td className="hidden max-w-0 truncate px-2 text-[11px] text-muted-foreground xl:table-cell">
          {project?.displayName ?? "—"}
        </td>
      )}
      <td className="px-2 text-right whitespace-nowrap">
        <EndControls item={item} props={props} />
      </td>
    </tr>
  );
}
export function ResourceTable(props: TableProps) {
  const [order, setOrder] = useState<{
    by: "displayName" | "updatedAt";
    asc: boolean;
  }>({ by: "displayName", asc: true });
  const sorted = [...props.items].sort((a, b) => {
    if (!props.showProject && a.type !== b.type)
      return a.type === "folder" ? -1 : 1;
    const left = display(a)[order.by] ?? "",
      right = display(b)[order.by] ?? "";
    const n =
      order.by === "updatedAt"
        ? (Date.parse(left) || 0) - (Date.parse(right) || 0)
        : left.localeCompare(right, "ko", { numeric: true });
    return order.asc ? n : -n;
  });
  const header = (key: typeof order.by, label: string) => (
    <button
      className="inline-flex items-center gap-1 hover:text-primary"
      type="button"
      onClick={() =>
        setOrder({
          by: key,
          asc: key === order.by ? !order.asc : key === "displayName",
        })
      }
    >
      {label}
      {key === order.by &&
        (order.asc ? (
          <ArrowUp className="size-3" />
        ) : (
          <ArrowDown className="size-3" />
        ))}
    </button>
  );
  return (
    <div className="min-h-0 flex-1 overflow-auto rounded-[2px] border bg-white">
      <table className="w-full table-fixed border-collapse text-left">
        <thead className="sticky top-0 z-10 bg-[#fafbfd] text-[10.5px] font-medium text-slate-600 shadow-[0_1px_0_#d8dee5]">
          <tr className="h-7">
            <th className="px-3 font-semibold">
              {header("displayName", "파일 이름")}
            </th>
            <th className="hidden w-[16%] px-2 font-semibold sm:table-cell">
              유형
            </th>
            <th className="hidden w-[17%] px-2 font-semibold md:table-cell">
              {header("updatedAt", "마지막 업데이트")}
            </th>
            <th className="hidden w-[16%] px-2 font-semibold lg:table-cell">
              태그
            </th>
            {props.showProject && (
              <th className="hidden w-[15%] px-2 font-semibold xl:table-cell">
                프로젝트
              </th>
            )}
            <th className="w-[78px]">
              <span className="sr-only">작업</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((item) => (
            <FileLine
              item={item}
              key={item.type + "-" + typeOf(item) + "-" + display(item).rid}
              props={props}
            />
          ))}
        </tbody>
      </table>
      {!sorted.length && (
        <div className="p-10 text-center text-xs text-muted-foreground">
          {props.isTrash
            ? "휴지통이 비어 있습니다."
            : "표시할 항목이 없습니다."}
        </div>
      )}
    </div>
  );
}
