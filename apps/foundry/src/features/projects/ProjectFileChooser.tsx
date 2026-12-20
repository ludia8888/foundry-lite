import { useState, type ReactNode } from "react";
import type {
  ResourceBrowserSnapshot,
  ResourceItem,
  ResourceProject,
} from "@foundry-lite/sdk";
import { NewLocation } from "./NewLocation";
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  ChevronRight,
  Folder,
  FolderPlus,
  Search,
  FileCode2,
  Layers,
  Waypoints,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { canEdit, folderPath, tagsOf } from "./use-resource-browser";

export type FileLocation = { projectId: string; folderId: string | null };
type Position = FileLocation | null;
export type NewFileLocation = FileLocation & { displayName: string };
export type PickerOption =
  | { kind: "open"; onOpen: (file: ResourceItem) => void }
  | {
      kind: "save";
      onSave: (location: NewFileLocation) => void;
      initialName: string;
      initialLocation?: Position;
    };
type Props = {
  snapshot: ResourceBrowserSnapshot;
  reload: () => Promise<unknown>;
  option: PickerOption;
  resourceType: string;
  loading: boolean;
  close: () => void;
  feedback?: ReactNode;
};
function listProjects(snapshot: ResourceBrowserSnapshot, editing: boolean) {
  return snapshot.projects.filter(
    (p) =>
      p.status === "active" &&
      (editing ? canEdit(p) : p.role && p.role !== "discoverer"),
  );
}
function useLocationHistory(start: Position) {
  const [stack, set] = useState<{ history: Position[]; i: number }>({
    history: [start],
    i: 0,
  });
  const { i, history } = stack;
  function go(next: Position) {
    set({ i: i + 1, history: [...history.slice(0, i + 1), next] });
  }
  const back = i === 0 ? undefined : () => set({ ...stack, i: i - 1 });
  const next =
    i === history.length - 1 ? undefined : () => set({ ...stack, i: i + 1 });
  return { location: history[i], go, back, next };
}

const inputStyle =
  "h-7 min-w-0 flex-1 rounded-sm border bg-white px-2 text-xs outline-none focus:border-blue-600";
const iconStyle =
  "size-7 rounded-sm p-1.5 hover:bg-slate-100 disabled:opacity-40";
const rowStyle =
  "flex w-full items-center gap-2 border-b border-slate-100 px-3 py-2 text-left text-xs hover:bg-slate-100";

function Breadcrumbs({
  where,
  project,
  snapshot,
  jump,
}: {
  where: Position;
  project?: ResourceProject;
  snapshot: ResourceBrowserSnapshot;
  jump: (p: Position) => void;
}) {
  const folders = where
    ? folderPath(
        where.folderId,
        snapshot.folders.filter((f) => f.projectId === where.projectId),
      )
    : [];
  const parts = [
    { label: "모든 프로젝트", to: null },
    ...(project
      ? [
          {
            label: project.displayName,
            to: { projectId: project.id, folderId: null },
          },
        ]
      : []),
    ...folders.map((f) => ({
      label: f.displayName,
      to: { projectId: f.projectId, folderId: f.id },
    })),
  ];
  return (
    <nav
      className="flex min-w-0 items-center gap-1 overflow-x-auto text-xs whitespace-nowrap"
      aria-label="파일 경로"
    >
      {parts.map((item, i) => (
        <span
          className="flex max-w-52 shrink-0 items-center gap-1"
          key={item.to?.folderId ?? item.to?.projectId ?? "home"}
        >
          {i > 0 && <ChevronRight className="size-3 shrink-0 text-slate-400" />}
          <button
            type="button"
            title={item.label}
            onClick={() => jump(item.to)}
            className="truncate hover:underline"
          >
            {item.label}
          </button>
        </span>
      ))}
    </nav>
  );
}

export function ProjectFileChooser({
  snapshot,
  option,
  resourceType,
  loading,
  close,
  feedback,
  reload,
}: Props) {
  const FileIcon =
    resourceType === "sql_worksheet"
      ? FileCode2
      : resourceType === "object_exploration"
        ? Layers
        : Waypoints;
  const saving = option.kind === "save";
  const [name, rename] = useState(saving ? option.initialName : "");
  const [search, find] = useState("");
  const [selected, pick] = useState<string | null>(null);
  const [creating, toggle] = useState(false);
  const [tag, setTag] = useState("");
  const path = useLocationHistory(
    saving ? (option.initialLocation ?? null) : null,
  );
  const projects = listProjects(snapshot, saving);
  const current = projects.find((p) => p.id === path.location?.projectId);
  const fid = path.location?.folderId ?? null;
  const valid =
    !!current &&
    (!fid ||
      snapshot.folders.some(
        (f) =>
          f.id === fid && f.projectId === current.id && f.status === "active",
      ));
  const term = search.trim().toLowerCase();
  function resetSelection() {
    toggle(false);
    pick(null);
    find("");
    setTag("");
  }
  function go(next: Position) {
    resetSelection();
    path.go(next);
  }
  const accessible = new Map(projects.map((p) => [p.id, p.displayName]));
  const allFiles = snapshot.items.filter(
    (f) =>
      accessible.has(f.projectId) &&
      f.resourceType === resourceType &&
      f.status === "active",
  );
  const allTags = Array.from(new Set(allFiles.flatMap(tagsOf))).sort();
  const broad = (!!term || !!tag) && !current;
  const projectRows =
    path.location || tag
      ? []
      : projects.filter((p) => p.displayName.toLowerCase().includes(term));
  const folders =
    !valid || tag
      ? []
      : snapshot.folders.filter(
          (f) =>
            f.projectId === current?.id &&
            f.status === "active" &&
            f.parentFolderId === fid &&
            f.displayName.toLowerCase().includes(term),
        );
  const files = allFiles.filter(
    (f) =>
      (broad || (valid && f.projectId === current?.id && f.folderId === fid)) &&
      (!tag || tagsOf(f).includes(tag)) &&
      [f.rid, f.displayName, ...tagsOf(f)]
        .join(" ")
        .toLowerCase()
        .includes(term),
  );
  const picked = files.find((f) => f.rid === selected);
  function confirm() {
    if (loading) return;
    if (option.kind === "save" && current && valid && name.trim()) {
      option.onSave({
        projectId: current.id,
        folderId: fid,
        displayName: name.trim(),
      });
    } else if (option.kind === "open" && picked) option.onOpen(picked);
  }
  return (
    <>
      {saving && (
        <label className="flex items-center gap-3 border-b px-3 py-2 text-xs font-medium">
          저장할 이름
          <input
            autoFocus
            className={inputStyle}
            maxLength={200}
            value={name}
            onChange={(e) => rename(e.target.value)}
            aria-label="저장할 이름"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) confirm();
            }}
          />
        </label>
      )}
      <div className="flex items-center border-b px-2 py-1">
        <button
          type="button"
          aria-label="이전 위치"
          className={iconStyle}
          disabled={!path.back}
          onClick={() => {
            resetSelection();
            path.back?.();
          }}
        >
          <ArrowLeft className="size-4" />
        </button>
        <button
          type="button"
          aria-label="다음 위치"
          className={iconStyle}
          disabled={!path.next}
          onClick={() => {
            resetSelection();
            path.next?.();
          }}
        >
          <ArrowRight className="size-4" />
        </button>
        <Search className="ml-2 size-3.5 text-slate-500" />
        <input
          className={cn(inputStyle, "border-0")}
          placeholder={
            current ? "현재 위치에서 검색" : "프로젝트나 파일 이름 검색"
          }
          aria-label="저장 위치 및 파일 검색"
          value={search}
          onChange={(e) => {
            find(e.target.value);
            pick(null);
          }}
        />
        {search && (
          <button
            type="button"
            className={iconStyle}
            aria-label="검색 초기화"
            onClick={() => find("")}
          >
            <X className="size-3" />
          </button>
        )}
      </div>
      <div className="flex min-h-9 items-center gap-2 border-b bg-slate-50 px-3">
        <Breadcrumbs
          where={path.location}
          project={current}
          snapshot={snapshot}
          jump={go}
        />
        {saving && (!path.location || valid) && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto h-7 gap-1 text-xs"
            aria-expanded={creating}
            onClick={() => toggle(!creating)}
          >
            <FolderPlus className="size-3.5" />
            {current ? "새 폴더" : "새 프로젝트"}
          </Button>
        )}
      </div>
      {creating && (
        <NewLocation current={path.location} jump={go} refresh={reload} />
      )}
      <div className="flex h-[min(42dvh,23rem)] min-h-32 border-b">
        <div className="hidden w-40 shrink-0 overflow-y-auto border-r bg-[#f6f8fa] p-3 text-xs sm:block">
          <h3 className="mb-2 text-[10px] font-semibold text-slate-500">
            표시할 위치
          </h3>
          <p>
            {saving ? "편집할 수 있는 프로젝트" : "열 수 있는 프로젝트"} ·{" "}
            {projects.length}
          </p>
          {!saving && (
            <>
              <h3 className="mt-5 mb-2 text-[10px] font-semibold text-slate-500">
                태그
              </h3>
              <select
                value={tag}
                className={cn(inputStyle, "w-full")}
                onChange={(e) => {
                  setTag(e.target.value);
                  pick(null);
                }}
                aria-label="태그 필터"
              >
                <option value="">모든 태그</option>
                {allTags.map((x) => (
                  <option value={x} key={x}>
                    {x}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
        <div
          className="min-w-0 flex-1 overflow-auto"
          aria-label="저장 위치 목록"
        >
          {projectRows.map((p) => (
            <button
              className={rowStyle}
              type="button"
              key={p.id}
              onClick={() => go({ projectId: p.id, folderId: null })}
            >
              <Briefcase className="size-4 shrink-0 text-slate-500" />
              <span className="truncate">{p.displayName}</span>
              <ChevronRight className="ml-auto size-3 shrink-0 text-slate-400" />
            </button>
          ))}
          {folders.map((f) => (
            <button
              className={rowStyle}
              type="button"
              key={f.id}
              onClick={() => go({ projectId: f.projectId, folderId: f.id })}
            >
              <Folder className="size-4 shrink-0 fill-amber-300 text-amber-600" />
              <span className="truncate">{f.displayName}</span>
              <ChevronRight className="ml-auto size-3 shrink-0 text-slate-400" />
            </button>
          ))}
          {files.map((f) => (
            <button
              key={f.rid}
              type="button"
              disabled={saving || loading}
              aria-pressed={f.rid === selected}
              onClick={() => pick(f.rid)}
              onDoubleClick={() => {
                if (option.kind === "open") option.onOpen(f);
              }}
              className={cn(
                rowStyle,
                "disabled:text-slate-400",
                selected === f.rid && "bg-blue-50 text-blue-700",
              )}
            >
              <FileIcon className="size-4 shrink-0" />
              <span className="truncate">{f.displayName}</span>
              <span className="ml-auto max-w-56 truncate text-[11px] text-slate-500">
                {broad
                  ? accessible.get(f.projectId)
                  : new Date(f.updatedAt).toLocaleDateString("ko-KR")}
              </span>
            </button>
          ))}
          {!files.length && !folders.length && !projectRows.length && (
            <p className="p-8 text-center text-xs text-muted-foreground">
              {term || tag
                ? "조건에 맞는 항목이 없습니다."
                : valid
                  ? saving
                    ? "여기에 새 파일을 저장할 수 있습니다."
                    : "이 위치에 열 수 있는 파일이 없습니다."
                  : saving
                    ? "새 프로젝트를 만들어 시작하세요."
                    : "접근 가능한 프로젝트가 없습니다."}
            </p>
          )}
        </div>
      </div>
      {feedback}
      <div className="flex flex-wrap items-center justify-end gap-2 px-3 py-2.5">
        {saving && !valid && (
          <span className="mr-auto text-xs text-muted-foreground">
            저장할 프로젝트를 선택하세요.
          </span>
        )}
        <Button size="sm" variant="outline" onClick={close} disabled={loading}>
          취소
        </Button>
        <Button
          size="sm"
          onClick={confirm}
          disabled={loading || (saving ? !valid || !name.trim() : !picked)}
        >
          {loading ? "처리 중…" : saving ? "여기에 저장" : "열기"}
        </Button>
      </div>
    </>
  );
}
