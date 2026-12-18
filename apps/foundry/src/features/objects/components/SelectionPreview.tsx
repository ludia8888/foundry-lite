import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Check,
  ChevronDown,
  PanelRightClose,
  RotateCw,
  Maximize2,
  Minimize2,
} from "lucide-react";
import { useState } from "react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { useScreenQuery } from "@/lib/use-screen-query";
import { cn } from "@/lib/utils";
import { resolveSelection } from "../lib/action-selection";
import {
  MAX_PREVIEW,
  previewPair,
  selectPreview,
  type PreviewData,
  type Pair,
} from "../lib/selection-preview";
import { SelectionCards } from "./SelectionCards";
import { SelectionOverview } from "./SelectionOverview";

type Props = {
  data: PreviewData;
  ids: ReadonlySet<string>;
  compare: boolean;
  collapsed: boolean;
  onCompare: (compare: boolean) => void;
  onCollapse: () => void;
};

export function SelectionPreview({
  data,
  ids,
  compare,
  collapsed,
  onCompare,
  onCollapse,
}: Props) {
  const [expanded, expand] = useState(false);
  const [onlyDifferent, setDifferent] = useState(false);
  const [section, setSection] = useState<"overview" | "properties" | "links">(
    "overview",
  );
  const client = useFoundryLiteClient();
  const [chosen, choose] = useState<Pair>(["", null]);
  const ordered = Array.from(ids).slice(0, MAX_PREVIEW);
  const { view, where, version, revision } = data;
  const query = useScreenQuery(
    ["preview", view.apiName, version, where, ordered, revision],
    async () => {
      const items = await resolveSelection(client, view, {
        where,
        ids: new Set(ordered),
        count: ordered.length,
      });
      const index = new Map(items.map((row) => [row.objectId, row]));
      return ordered.map((id) => index.get(id)!);
    },
    { enabled: !collapsed },
  );
  if (collapsed) return null;
  const pair = previewPair(ordered, chosen);
  const selected = (query.data ?? [])
    .filter((row) => pair.includes(row.objectId))
    .sort((a, b) => pair.indexOf(a.objectId) - pair.indexOf(b.objectId))
    .slice(0, compare ? 2 : 1);
  const content = (
    <aside
      aria-label="선택 미리보기"
      className={cn(
        "flex min-h-0 min-w-0 flex-col overflow-hidden rounded border border-[#c5cbd3] bg-[#f5f8fa] shadow-sm",
        expanded ? "h-full" : "max-h-[72svh] @[850px]:max-h-full",
      )}
    >
      <div className="flex shrink-0 flex-wrap items-center gap-0.5 border-b bg-white px-1 py-1 text-xs sm:px-2 sm:py-1.5">
        <button
          type="button"
          aria-label="미리보기 접기"
          title="미리보기 접기"
          onClick={() => {
            expand(false);
            onCollapse();
          }}
          className="rounded p-1.5 hover:bg-accent"
        >
          <PanelRightClose size={15} />
        </button>
        <h3 className="mr-auto flex items-center gap-1.5 font-semibold">
          선택 미리보기{" "}
          <span className="rounded-sm bg-slate-100 px-1.5 py-0.5 tabular-nums text-slate-700">
            {ids.size.toLocaleString("ko-KR")}
          </span>
        </h3>
        <button
          type="button"
          aria-label="선택 항목 새로고침"
          title="선택 항목 새로고침"
          onClick={data.onReload}
          className="rounded p-1.5 hover:bg-accent"
        >
          <RotateCw size={14} />
        </button>
        <button
          type="button"
          aria-label={expanded ? "원래 크기로" : "미리보기 크게 보기"}
          title={expanded ? "원래 크기로" : "미리보기 크게 보기"}
          className="rounded p-1.5 hover:bg-accent"
          onClick={() => expand(!expanded)}
        >
          {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger
            className="flex items-center gap-1 rounded p-1 font-medium hover:bg-accent"
            aria-label="미리보기 방식"
          >
            {compare ? "객체 비교" : "한 건씩 보기"} <ChevronDown size={14} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {[false, true].map((mode) => (
              <DropdownMenuItem
                key={String(mode)}
                disabled={mode && ordered.length < 2}
                onSelect={() => onCompare(mode)}
              >
                <Check
                  size={14}
                  className={cn(mode !== compare && "invisible")}
                />
                {mode ? "객체 비교" : "한 건씩 보기"}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {ids.size > MAX_PREVIEW && (
        <p className="border-b bg-blue-50 px-3 py-2 text-xs text-blue-800">
          선택한 순서대로 처음 {MAX_PREVIEW}개까지 미리 볼 수 있습니다.
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {query.isLoading || query.isRefreshing ? (
          <p role="status" className="p-4 text-xs text-slate-600">
            선택한 항목을 확인하고 있습니다…
          </p>
        ) : query.error || !query.data ? (
          <div
            role="alert"
            className="m-3 rounded border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
          >
            선택한 항목을 모두 확인할 수 없습니다. 검색 조건과 열람 권한을
            확인하세요.
            <button
              type="button"
              onClick={() => void query.reload()}
              className="ml-2 font-semibold underline"
            >
              선택 다시 확인
            </button>
          </div>
        ) : (
          <>
            <div
              className={cn("grid min-w-0 divide-x", compare && "grid-cols-2")}
            >
              {selected.map((row, i) => (
                <SelectionCards
                  key={row.objectId}
                  data={data}
                  selected={row}
                  objects={query.data!}
                  label={
                    compare
                      ? i === 0
                        ? "왼쪽 객체"
                        : "오른쪽 객체"
                      : "미리볼 객체"
                  }
                  onSelect={(id) =>
                    choose(selectPreview(pair, i === 0 ? 0 : 1, id))
                  }
                />
              ))}
            </div>
            <SelectionOverview
              data={data}
              rows={selected}
              section={section}
              setSection={setSection}
              onlyDifferent={onlyDifferent}
              setDifferent={setDifferent}
            />
          </>
        )}
      </div>
    </aside>
  );
  if (!expanded) return content;
  return (
    <Dialog open onOpenChange={expand}>
      <DialogContent
        showCloseButton={false}
        className="h-[96dvh] max-w-[calc(100%-1rem)] overflow-hidden rounded border-0 p-0 sm:max-w-[min(1160px,95vw)]"
      >
        <DialogTitle className="sr-only">선택한 항목 크게 보기</DialogTitle>
        <DialogDescription className="sr-only">
          선택된 객체의 속성을 확인하거나 두 객체를 비교합니다.
        </DialogDescription>
        {content}
      </DialogContent>
    </Dialog>
  );
}
