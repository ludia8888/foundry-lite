import type {
  SavedExplorationKind,
  SavedExplorationSummary,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import {
  ChevronDown,
  Layers,
  Search,
  Star,
  List,
  LockKeyhole,
  Users,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ErrorState } from "@/components/shared/ErrorState";
import { useScreenQuery } from "@/lib/use-screen-query";
import { useSaveExploration } from "../hooks/use-save-exploration";
import { fileUrl } from "../lib/saved-exploration";
import { cn } from "@/lib/utils";

const choices = [
  "전체",
  "즐겨찾기",
  "내가 만든 항목",
  "공유받은 항목",
] as const;
type Choice = (typeof choices)[number];

export function matchFiles(
  files: SavedExplorationSummary[],
  query: string,
  allowed?: Set<string>,
) {
  const term = query.normalize("NFKC").trim().toLocaleLowerCase();
  return files.filter(
    (file) =>
      (!allowed || allowed.has(file.objectType)) &&
      (file.name + " " + file.objectType)
        .normalize("NFKC")
        .toLocaleLowerCase()
        .includes(term),
  );
}

export function FileEntry({
  item,
  refresh,
  onFollow,
}: {
  item: SavedExplorationSummary;
  refresh: () => void;
  onFollow?: () => void;
}) {
  const favorite = useSaveExploration(refresh);
  const Glyph = item.kind === "list" ? List : Search;
  const Privacy = item.projectId ? Users : LockKeyhole;
  const title =
    item.name + (item.favorite ? " 즐겨찾기 해제" : " 즐겨찾기 추가");
  return (
    <div className="min-w-0 rounded-sm border border-slate-200 bg-white text-xs hover:border-blue-300">
      <div className="flex items-center">
        <Link
          className="flex min-w-0 flex-1 items-center gap-2 p-2.5 hover:text-primary"
          to={fileUrl(item.id)}
          onClick={onFollow}
        >
          <span className="grid size-7 shrink-0 place-items-center rounded bg-violet-50 text-violet-700">
            <Glyph size={16} />
          </span>
          <span className="min-w-0">
            <span className="block truncate font-medium" title={item.name}>
              {item.name}
            </span>
            <span className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
              <span className="truncate">
                {item.objectType} · {item.kind === "list" ? "목록" : "탐색"}
              </span>
              <Privacy className="ml-1 shrink-0" size={11} />
              {item.projectId ? "프로젝트" : "비공개"}
            </span>
          </span>
        </Link>
        <button
          type="button"
          className="mr-1.5 rounded p-1.5 hover:bg-accent"
          title={title}
          aria-label={title}
          aria-pressed={item.favorite}
          disabled={favorite.isRunning}
          onClick={() =>
            void favorite.execute({
              type: "favorite",
              id: item.id,
              payload: { active: !item.favorite },
            })
          }
        >
          <Star
            size={15}
            className={
              item.favorite ? "fill-amber-400 text-amber-500" : "text-slate-400"
            }
          />
        </button>
      </div>
      {favorite.error && (
        <p className="px-2 pb-2 text-xs text-red-700" role="alert">
          즐겨찾기를 변경하지 못했습니다. 다시 시도해 주세요.
        </p>
      )}
    </div>
  );
}

export function ExplorationMenu({
  kind,
  openLegacy,
}: {
  kind: SavedExplorationKind;
  openLegacy?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [choice, setChoice] = useState<Choice>("전체");
  const client = useFoundryLiteClient();
  const files = useScreenQuery(
    ["explorer-library", kind],
    () => client.explorations.list(),
    { enabled: open },
  );
  const label = kind === "list" ? "목록" : "탐색";
  const Glyph = kind === "list" ? Layers : Search;
  const visible = matchFiles(files.data?.items ?? [], query).filter(
    (f) =>
      f.kind === kind &&
      (choice === "전체" ||
        (choice === "즐겨찾기"
          ? f.favorite
          : choice === "내가 만든 항목"
            ? f.createdByMe
            : !f.createdByMe)),
  );
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setQuery("");
          setChoice("전체");
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={kind === "exploration" ? "저장한 탐색" : "목록"}
          title={kind === "exploration" ? "저장한 탐색" : "목록"}
          className="flex h-7 items-center gap-1 sm:gap-1.5 rounded border border-[#c5cdd4] bg-white px-1.5 sm:px-2.5 text-[13px] font-medium text-[#404854] hover:bg-[#f6f8fa]"
        >
          <Glyph className="hidden sm:block size-3.5 text-[#7961db]" />
          {label}
          <ChevronDown className="size-3 text-[#5f6b7c]" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label={"저장한 " + label + " 열기"}
        className="w-[min(368px,calc(100vw-20px))] space-y-2 p-2.5 text-xs"
      >
        <h3 className="font-semibold text-slate-600">저장한 {label} 열기</h3>
        <label className="flex items-center gap-1.5 rounded-sm border px-2 py-1.5 focus-within:border-blue-500">
          <Search className="text-slate-500" size={15} />
          <input
            className="min-w-0 flex-1 outline-none"
            aria-label={label + " 검색"}
            placeholder="이름 또는 객체 타입"
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
          />
        </label>
        <div className="flex flex-wrap gap-1">
          {choices.map((flag) => (
            <button
              type="button"
              key={flag}
              aria-pressed={choice === flag}
              className={cn(
                "rounded-sm px-2 py-1 text-[11px] font-medium",
                choice === flag
                  ? "bg-[#1875bd] text-white"
                  : "bg-sky-50 text-sky-800 hover:bg-sky-100",
              )}
              onClick={() => setChoice(flag)}
            >
              {flag}
            </button>
          ))}
        </div>
        <div className="max-h-[min(45dvh,360px)] space-y-1 overflow-y-auto">
          {files.error ? (
            <ErrorState error={files.error} onRetry={files.reload} />
          ) : files.isLoading ? (
            <p className="p-3 text-slate-500">불러오는 중…</p>
          ) : visible.length ? (
            visible.map((item) => (
              <FileEntry
                item={item}
                key={item.id}
                refresh={files.reload}
                onFollow={() => setOpen(false)}
              />
            ))
          ) : (
            <p className="p-3 text-slate-500">
              조건에 맞는 {label} 항목이 없습니다.
            </p>
          )}
          {files.data?.hasMore && (
            <p className="p-1 text-[11px] text-slate-500">
              최근 저장한 200개 항목에서 검색합니다.
            </p>
          )}
        </div>
        {openLegacy && (
          <button
            type="button"
            className="w-full border-t px-2 pt-2 text-left text-primary"
            onClick={() => {
              setOpen(false);
              openLegacy();
            }}
          >
            기존 목록 관리
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}
