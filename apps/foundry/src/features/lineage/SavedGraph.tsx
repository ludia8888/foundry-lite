import { useLineageLibrary } from "./use-lineage-library";
import type {
  DatasetLineageGraph,
  LineageGraphFile,
  LineageGraphDocument,
} from "@foundry-lite/sdk";
import {
  ChevronDown,
  Download,
  FolderOpen,
  Link2,
  Save,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { useBrowserSession } from "@/features/auth/BrowserAuthGate";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { exportLineageSvg } from "./graph-export";
import { MAX_SHARED_LENGTH, graphState, type GraphView } from "./graph-session";
import type { ViewState } from "./graph-tools";
type Bookmark = {
  title: string;
  branch: string;
  version: string | null;
  state: ViewState;
};
type TopProps = {
  view: GraphView;
  source: DatasetLineageGraph;
  tab: LineageGraphDocument["tab"];
  file?: LineageGraphFile;
};
function readSaved(key: string): Bookmark[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (Array.isArray(parsed))
      return parsed
        .filter(
          (row) =>
            row &&
            typeof row.title === "string" &&
            typeof row.branch === "string" &&
            row.state &&
            (row.version === null || typeof row.version === "string"),
        )
        .slice(0, 20);
  } catch {
    /* Storage is optional. */
  }
  return [];
}
export function routeFor(
  branch: string,
  version: string | null,
  tab?: string | null,
) {
  const params = new URLSearchParams();
  if (branch !== "main") params.set("branch", branch);
  if (version) params.set("versionId", version);
  if (tab) params.set("tab", tab);
  return "/lineage" + (params.size ? "?" + params : "");
}
export function sharePath(entry: Bookmark, tab?: string | null) {
  const hash = "#graph=" + encodeURIComponent(JSON.stringify(entry.state));
  if (hash.length > MAX_SHARED_LENGTH) return null;
  return routeFor(entry.branch, entry.version, tab) + hash;
}
function useHistoryKeys(view: GraphView, showSave: () => void) {
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      const t = event.target;
      if (
        event.defaultPrevented ||
        !(t instanceof HTMLElement) ||
        t.closest(
          "input,select,textarea,[contenteditable=true],[role=dialog],[role=menu]",
        ) ||
        document.querySelector("[role=dialog][data-state=open]")
      )
        return;
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === "s") {
        event.preventDefault();
        showSave();
      }
      if (mod && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) view.redo();
        else view.undo();
      }
      if (event.key === "Delete" && view.state.selected.length) {
        event.preventDefault();
        view.remove(view.state.selected);
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [view, showSave]);
}

export function SavedGraph({ file, view, source, tab }: TopProps) {
  const { context } = useBrowserSession();
  const key =
    "foundry.lineage.v1:" +
    [context.tenantId, context.userId]
      .map((v) => encodeURIComponent(v ?? ""))
      .join(":");
  const [open, setOpen] = useState(false);
  const [stored, reload] = useState<Bookmark[]>([]);
  const [title, setTitle] = useState("");
  const [pending, setPending] = useState<Bookmark | null>(null);
  const navigate = useNavigate();
  function show(value: boolean) {
    if (value) {
      reload(readSaved(key));
      setPending(null);
    }
    setOpen(value);
  }
  const project = useLineageLibrary({
    view,
    file,
    close: () => show(false),
    doc: {
      schemaVersion: 1,
      branch: source.branch,
      pinnedVersionId: source.pinnedVersionId,
      tab,
      state: view.state,
    },
  });
  useHistoryKeys(view, () =>
    file && project.editable ? project.save() : show(true),
  );
  const entry: Bookmark = {
    title: title.trim(),
    branch: source.branch,
    version: source.pinnedVersionId,
    state: view.state,
  };
  const exists = stored.some((b) => b.title === entry.title);
  function write(rows: Bookmark[]) {
    try {
      localStorage.setItem(key, JSON.stringify(rows));
      reload(rows);
      return true;
    } catch {
      toast.error("브라우저 저장 공간을 확인해 주세요.");
      return false;
    }
  }
  function save() {
    if (!entry.title) return;
    const rows = readSaved(key).filter((row) => row.title !== entry.title);
    if (rows.length >= 20) {
      toast.error(
        "20개까지 저장할 수 있습니다. 사용하지 않는 그래프를 먼저 지워 주세요.",
      );
      return;
    }
    if (write([entry, ...rows])) {
      show(false);
      toast.success("이 브라우저에 그래프를 저장했습니다.");
    }
  }
  function activate(row: Bookmark, accept = false) {
    if (file && row.branch === entry.branch && row.version === entry.version) {
      const route = sharePath(row, tab);
      if (!route) {
        toast.error("이 그래프는 주소로 열 수 있는 크기를 초과합니다.");
        return;
      }
      navigate(route);
      show(false);
      return;
    }
    if (row.branch !== entry.branch || row.version !== entry.version) {
      if (!accept) {
        setPending(row);
        return;
      }
      const path = sharePath(row, tab);
      if (!path) {
        toast.error("그래프가 너무 큽니다. 해당 브랜치로 먼저 이동하세요.");
        return;
      }
      navigate(path);
    } else {
      const next = graphState(row.state, view.model);
      if (!next) {
        toast.error("저장된 그래프를 읽지 못했습니다.");
        return;
      }
      view.commit(next, true);
    }
    setTitle(row.title);
    show(false);
  }
  async function copy() {
    const path = sharePath(entry, tab);
    if (!path) {
      toast.error("공유 링크가 너무 깁니다. 필요한 노드만 남겨 주세요.");
      return;
    }
    try {
      await navigator.clipboard.writeText(
        new URL(path, window.location.origin).href,
      );
      toast.success("그래프 링크를 복사했습니다.");
    } catch {
      toast.error("클립보드 사용을 허용해 주세요.");
    }
  }
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-7 px-2"
        title="그래프 링크 복사 · 리소스 이름과 배치가 포함되며 접근 권한은 바뀌지 않습니다"
        aria-label="그래프 링크 복사"
        onClick={() => void copy()}
      >
        <Link2 className="size-3.5" />
        <span className="hidden xl:inline">링크 복사</span>
      </Button>
      <Popover open={open} onOpenChange={show}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            size="sm"
            className="h-7 gap-1.5 rounded-[3px] bg-emerald-700 px-2.5 text-white hover:bg-emerald-800"
            aria-label="그래프 저장 및 열기"
          >
            <Save className="size-3.5" />
            저장
            <ChevronDown className="ml-1 size-3" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className="max-h-[82dvh] w-80 space-y-3 overflow-y-auto p-3 text-xs"
        >
          {project.actions}
          <p className="font-semibold">브라우저에 그래프 저장</p>
          <form
            className="flex gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <input
              required
              value={title}
              maxLength={80}
              className="min-w-0 flex-1 rounded-sm border px-2"
              placeholder="그래프 이름"
              aria-label="그래프 이름"
              onChange={(e) => setTitle(e.target.value)}
            />
            <Button type="submit" size="sm" disabled={!entry.title}>
              {exists ? "덮어쓰기" : "저장"}
            </Button>
          </form>
          <p className="leading-relaxed text-muted-foreground">
            노드, 위치, 색상과 브랜치를 이 브라우저에 저장합니다. 다시 열면 현재
            권한과 버전이 적용됩니다.
          </p>
          <div className="flex items-center gap-1.5 border-t pt-2 font-semibold">
            <FolderOpen className="size-3.5" />
            저장한 그래프 ({stored.length})
          </div>
          {pending ? (
            <div className="space-y-2 rounded-sm bg-amber-50 p-2">
              <p>
                저장한 브랜치 <b>{pending.branch}</b>와 버전 설정으로
                전환할까요?
              </p>
              <Button size="sm" onClick={() => activate(pending, true)}>
                전환해서 열기
              </Button>{" "}
              <Button
                size="sm"
                variant="outline"
                onClick={() => setPending(null)}
              >
                취소
              </Button>
            </div>
          ) : null}
          <div className="max-h-44 overflow-y-auto">
            {stored.map((b) => (
              <div
                key={b.title}
                className="flex items-center gap-1.5 rounded-sm hover:bg-muted"
              >
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate px-1 py-1.5 text-left"
                  onClick={() => activate(b)}
                >
                  {b.title}
                  <span className="ml-2 text-muted-foreground">{b.branch}</span>
                </button>
                <button
                  className="p-1 text-muted-foreground"
                  type="button"
                  aria-label={b.title + " 저장본 삭제"}
                  onClick={() =>
                    write(
                      readSaved(key).filter((item) => item.title !== b.title),
                    )
                  }
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full"
            disabled={!view.visible.nodes.length}
            onClick={() => {
              exportLineageSvg(view.visible, view.state);
              show(false);
            }}
          >
            <Download className="size-3.5" />
            SVG로 내보내기
          </Button>
        </PopoverContent>
      </Popover>
      {project.dialog}
    </>
  );
}
