import type { WorkshopModule, WorkshopVersionInfo } from "@foundry-lite/sdk";
import { ArrowLeft, GitCompareArrows, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import type { WorkshopEditor } from "../lib/use-workshop-module";
import { VersionChanges } from "./VersionChanges";
import { VersionHistory } from "./VersionHistory";

export type VersionIntent =
  | { kind: "history" }
  | { kind: "save"; publish: boolean }
  | { kind: "publish" | "restore"; version: number }
  | { kind: "describe"; version: number; note: string }
  | { kind: "changes"; start: number; end: number }
  | { kind: "conflict" | "discard" };

type Props = {
  editor: WorkshopEditor;
  initial: VersionIntent;
  onClose: () => void;
  onView: (module: WorkshopModule) => void;
};

const titles = {
  history: "버전",
  save: "새 버전 저장",
  publish: "버전 게시",
  restore: "새 버전으로 복원",
  describe: "버전 설명 편집",
  changes: "변경 내역",
  conflict: "최신 버전과 비교",
  discard: "최신 버전 불러오기",
};

export function VersionsDialog({ editor, initial, onClose, onView }: Props) {
  const { readVersion, record, saving, error, pending, conflict, dirty } =
    editor;
  const [intent, setIntent] = useState(initial);
  const [note, setNote] = useState("");
  const [extra, setExtra] = useState<WorkshopVersionInfo[]>([]);
  const [before, setBefore] = useState(record?.nextBefore ?? null);
  const [reading, setReading] = useState(false);
  const [issue, setIssue] = useState("");
  const [retry, setRetry] = useState<number | null>();
  useEffect(() => {
    setExtra([]);
    setBefore(record?.nextBefore ?? null);
  }, [record]);
  if (!record) return null;
  const rows = [...record.versions, ...extra];
  const busy = saving || reading;
  const comparing = intent.kind === "changes" || intent.kind === "conflict";
  const open = (next: VersionIntent) => {
    setIssue("");
    setNote(next.kind === "describe" ? next.note : "");
    setRetry(undefined);
    setIntent(next);
  };
  const goBack = () => open({ kind: "history" });

  const read = async (version: number | null) => {
    if (busy || (!version && !before)) return;
    setReading(true);
    setIssue("");
    try {
      const data = await readVersion(
        version ? { version } : { before: before ?? undefined },
      );
      if (version) {
        onView(data);
        onClose();
      } else {
        setExtra((items) => [...items, ...data.versions]);
        setBefore(data.nextBefore);
      }
    } catch {
      setIssue(
        version
          ? "이 버전을 열지 못했습니다."
          : "이전 버전을 불러오지 못했습니다.",
      );
      setRetry(version);
    } finally {
      setReading(false);
    }
  };

  const apply = async () => {
    if (busy || editor.blocked) return;
    switch (intent.kind) {
      case "save":
        if (await editor.send({ ...intent, description: note })) onClose();
        break;
      case "describe":
        if (
          await editor.send({
            kind: "describe",
            version: intent.version,
            description: note,
          })
        )
          goBack();
        break;
      case "publish":
      case "restore":
        if (await editor.send(intent)) {
          if (intent.kind === "restore") onClose();
          else goBack();
        }
    }
  };
  const editNote = intent.kind === "save" || intent.kind === "describe";
  const history = intent.kind === "history";
  const canCompare = rows.length > 1 || dirty;
  const confirm = confirmText(intent, record);
  return (
    <Dialog
      open
      onOpenChange={(isOpen) => {
        if (!isOpen && !busy) onClose();
      }}
    >
      <DialogContent
        className={cn(
          "flex max-h-[90dvh] min-w-0 flex-col gap-0 overflow-hidden rounded-md border border-slate-300 bg-[#f6f7f9] p-0",
          comparing
            ? "sm:max-w-[920px]"
            : history
              ? "sm:max-w-[600px]"
              : "sm:max-w-lg",
        )}
      >
        <DialogHeader className="shrink-0 border-b bg-white px-4 py-3 text-left">
          <DialogTitle className="flex items-center gap-2 text-[15px] font-semibold">
            {!history &&
            intent.kind !== "save" &&
            initial.kind !== "conflict" ? (
              <button
                className="rounded p-1 hover:bg-slate-100"
                disabled={busy}
                onClick={goBack}
                aria-label="버전 목록으로"
              >
                <ArrowLeft className="size-4" />
              </button>
            ) : null}
            {titles[intent.kind]}
            {busy ? <LoaderCircle className="size-4 animate-spin" /> : null}
          </DialogTitle>
          <DialogDescription className="sr-only">
            앱 버전과 사용자 화면에 게시할 내용을 관리합니다.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 min-w-0 space-y-4 overflow-y-auto p-4">
          {history ? (
            <VersionHistory
              editor={editor}
              module={record}
              rows={rows}
              busy={busy}
              canLoad={before !== null}
              onMore={() => void read(null)}
              onView={(v) => void read(v)}
              onOpen={open}
            />
          ) : null}
          {editNote ? (
            <label className="block text-sm leading-5">
              이 버전에서 바뀐 내용{" "}
              <span className="text-xs text-slate-500">(선택)</span>
              <Textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={1000}
                aria-label="버전 설명"
                placeholder="무엇을 바꾸었나요?"
                disabled={busy}
                className="mt-2 min-h-24 rounded border-slate-400 bg-white text-sm"
              />
            </label>
          ) : null}
          {confirm ? <div className="text-sm leading-6">{confirm}</div> : null}
          {intent.kind === "changes" ? (
            <VersionChanges
              editor={editor}
              versions={rows}
              start={intent.start}
              end={intent.end}
            />
          ) : null}
          {intent.kind === "conflict" ? (
            <VersionChanges
              editor={editor}
              versions={rows}
              start={-1}
              end={0}
              conflict
            />
          ) : null}
          {history && dirty ? (
            <p className="text-xs text-slate-600">
              다른 버전으로 복원하려면 편집 중인 내용을 먼저 저장하세요.
            </p>
          ) : null}
          {issue ? (
            <div
              role="alert"
              className="flex items-center gap-2 text-sm text-red-800"
            >
              {issue}
              {retry !== undefined ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void read(retry)}
                >
                  다시 시도
                </Button>
              ) : null}
            </div>
          ) : null}
          {(error || conflict) &&
          intent.kind !== "discard" &&
          intent.kind !== "conflict" ? (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-2 rounded bg-amber-50 p-2 text-xs text-amber-950"
            >
              <span className="min-w-0 flex-1">
                {conflict
                  ? "다른 편집자가 먼저 저장했습니다. 내 편집본은 유지됩니다."
                  : pending
                    ? "저장 결과를 확인하지 못했습니다."
                    : error?.message}
              </span>
              {pending ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={saving}
                  onClick={async () => {
                    if (await editor.retry()) onClose();
                  }}
                >
                  같은 요청 다시 확인
                </Button>
              ) : null}
              {conflict ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => open({ kind: "conflict" })}
                >
                  최신 버전과 비교
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
        <DialogFooter className="flex shrink-0 flex-row flex-wrap items-center justify-end gap-2 border-t bg-white px-4 py-3">
          {history && rows.length ? (
            <Button
              size="sm"
              variant="ghost"
              className="mr-auto px-1.5 text-xs text-[#215db0]"
              disabled={busy || !canCompare}
              onClick={() =>
                open({
                  kind: "changes",
                  start:
                    (dirty ? rows[0] : rows[1])?.version ?? record.headVersion,
                  end: dirty ? 0 : record.headVersion,
                })
              }
            >
              <GitCompareArrows />
              변경 내역
            </Button>
          ) : null}
          {intent.kind === "conflict" ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => open({ kind: "discard" })}
            >
              최신 버전 불러오기
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="outline"
            className="rounded"
            onClick={onClose}
            disabled={busy}
          >
            {comparing || history ? "닫기" : "취소"}
          </Button>
          {intent.kind === "discard" ? (
            <Button
              size="sm"
              variant="destructive"
              onClick={() => {
                onClose();
                void editor.load();
              }}
            >
              내 편집본 버리고 불러오기
            </Button>
          ) : null}
          {editNote ||
          intent.kind === "publish" ||
          intent.kind === "restore" ? (
            <Button
              size="sm"
              className="rounded bg-[#215db0] text-white hover:bg-[#17498a]"
              disabled={editor.blocked || reading}
              onClick={() => void apply()}
            >
              {intent.kind === "publish"
                ? "이 버전 게시"
                : intent.kind === "restore"
                  ? "복원"
                  : intent.kind === "save" &&
                      (intent.publish || record.autoPublish)
                    ? "저장하고 게시"
                    : "저장"}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function confirmText(intent: VersionIntent, module: WorkshopModule) {
  if (intent.kind === "publish")
    return (
      "사용자에게 버전 " +
      intent.version +
      "을 표시합니다. 편집 중인 최신 버전은 그대로 남습니다."
    );
  if (intent.kind === "discard")
    return "이 창에서 저장하지 않은 변경사항은 사라집니다. 서버에 저장된 버전은 유지됩니다.";
  if (intent.kind === "restore")
    return (
      "버전 " +
      intent.version +
      "의 내용을 새 버전으로 저장합니다. " +
      (module.autoPublish
        ? "자동 게시가 켜져 있어 사용자 화면도 바뀝니다."
        : "게시된 화면은 바뀌지 않습니다.")
    );
  return "";
}
