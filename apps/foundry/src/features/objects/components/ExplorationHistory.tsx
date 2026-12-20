import type { SavedExploration } from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { History, ArrowLeft, ArrowRight, Undo2 } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { useScreenQuery } from "@/lib/use-screen-query";
import { fileUrl } from "../lib/saved-exploration";
import { useSaveExploration } from "../hooks/use-save-exploration";

export function ExplorationHistory({ file }: { file: SavedExploration }) {
  const info = file.exploration;
  const older = file.version !== info.head;
  const client = useFoundryLiteClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [cursors, setCursors] = useState<number[]>([]);
  const [confirm, ask] = useState(false);
  const before = cursors.at(-1);
  const prior = useScreenQuery(
    ["exploration-revisions", info.id, before, info.head],
    () => client.explorations.get(info.id, { version: file.version, before }),
    { enabled: open && before !== undefined },
  );
  const page = before === undefined ? file : prior.data;
  const entries = page?.history ?? [];
  const last = entries.at(-1);
  const restore = useSaveExploration(() => {
    setOpen(false);
    void navigate(fileUrl(info.id));
  });
  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        if (!restore.isRunning) {
          setOpen(v);
          ask(false);
          setCursors([]);
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex h-8 items-center gap-1 rounded px-1.5 text-xs font-medium hover:bg-accent aria-expanded:bg-accent"
          aria-label="버전 기록"
        >
          <History size={15} />
          <span className={older ? "text-amber-700" : "text-slate-600"}>
            v{file.version}
            {older ? " · 이전" : ""}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-[min(336px,calc(100vw-20px))] space-y-2 p-3 text-xs"
      >
        <h3 className="truncate font-semibold">{info.name}</h3>
        <p className="text-slate-500">
          {info.projectId ? "프로젝트 공유" : "비공개"} ·{" "}
          {info.canEdit ? "편집 가능" : "읽기 전용"}
        </p>
        {file.document.description && (
          <p className="max-h-24 overflow-auto whitespace-pre-wrap break-words">
            {file.document.description}
          </p>
        )}
        {older && (
          <div className="space-y-2 rounded-sm border border-amber-200 bg-amber-50 p-2">
            <p>이전 버전 {file.version}을 보고 있습니다.</p>
            <div className="flex flex-wrap items-center gap-2">
              <Link className="text-primary underline" to={fileUrl(info.id)}>
                최신 버전 열기
              </Link>
              {info.canEdit && !confirm && (
                <Button size="sm" variant="outline" onClick={() => ask(true)}>
                  <Undo2 size={13} />이 버전 복원
                </Button>
              )}
            </div>
            {confirm && (
              <div className="space-y-1">
                <p>현재 버전을 보존하고 버전 {info.head + 1}로 복원합니다.</p>
                <Button
                  size="sm"
                  disabled={restore.isRunning}
                  onClick={() =>
                    void restore.execute({
                      type: "save",
                      id: info.id,
                      payload: {
                        expectedVersion: info.head,
                        restoreVersion: file.version,
                      },
                    })
                  }
                >
                  복원 확인
                </Button>
                <Button
                  size="sm"
                  disabled={restore.isRunning}
                  variant="ghost"
                  onClick={() => ask(false)}
                >
                  취소
                </Button>
              </div>
            )}
            {restore.error && (
              <p role="alert" className="text-red-800">
                복원하지 못했습니다. 최신 버전과 권한을 확인해 주세요.
              </p>
            )}
          </div>
        )}
        <div className="max-h-[42dvh] overflow-y-auto border-y">
          {prior.isLoading ? (
            <p className="p-2">기록을 읽는 중…</p>
          ) : prior.error ? (
            <button
              className="p-2 text-primary"
              onClick={() => void prior.reload()}
            >
              기록을 다시 불러오기
            </button>
          ) : (
            entries.map((item) => (
              <Link
                key={item.version}
                onClick={() => setOpen(false)}
                to={fileUrl(info.id, item.version)}
                aria-current={
                  item.version === file.version ? "page" : undefined
                }
                className="flex items-center justify-between gap-2 border-b px-2 py-2 last:border-b-0 hover:bg-slate-50 aria-[current=page]:bg-blue-50"
              >
                <span className="min-w-0 truncate">
                  <strong>버전 {item.version}</strong>
                  {item.version === info.head ? " · 최신" : ""}
                  {item.restoredFrom
                    ? " · v" + item.restoredFrom + " 복원"
                    : ""}
                  <span className="block truncate text-[11px] text-slate-500">
                    {item.authorUserId}
                  </span>
                </span>
                <time
                  className="text-[11px] text-slate-500"
                  dateTime={item.createdAt}
                >
                  {new Date(item.createdAt).toLocaleString("ko-KR", {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </time>
              </Link>
            ))
          )}
        </div>
        {(cursors.length > 0 || page?.hasMoreHistory) && (
          <div className="flex justify-between">
            <Button
              size="sm"
              variant="outline"
              disabled={!cursors.length}
              onClick={() => setCursors(cursors.slice(0, -1))}
            >
              <ArrowLeft />
              최근 기록
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!last || !page?.hasMoreHistory}
              onClick={() => {
                if (last) setCursors([...cursors, last.version]);
              }}
            >
              이전 기록
              <ArrowRight />
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
