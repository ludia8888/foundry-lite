import { History, RotateCcw } from "lucide-react";
import { useState } from "react";
import { type SqlWorksheetHistory } from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CodeArea } from "@/features/code/components/CodeArea";
import { cn } from "@/lib/utils";
import { useScreenQuery } from "@/lib/use-screen-query";
import { type FileState, isLocked } from "./worksheet-state";
import type { SqlDraft } from "./sql-model";
import "@/features/code/code.css";

type Props = {
  file: FileState;
  restore: (version: number, draft: SqlDraft) => void;
  close: () => void;
};

export function WorksheetHistory({ file, restore, close }: Props) {
  const client = useFoundryLiteClient();
  const { info } = file;
  const [selected, pick] = useState(info.head);
  const [older, setOlder] = useState<SqlWorksheetHistory[]>([]);
  const [before, page] = useState<number>();
  const [confirm, ask] = useState(false);
  const versions = useScreenQuery(["worksheet-versions", info.id, before], () =>
    client.worksheets.get(info.id, { before, version: info.head }),
  );
  const preview = useScreenQuery(["worksheet-version", info.id, selected], () =>
    client.worksheets.get(info.id, { version: selected }),
  );
  const listed = [...older, ...(versions.data?.history ?? [])];
  const doc = preview.data?.document;
  const newer = preview.data && preview.data.worksheet.head !== info.head;
  const canRestore =
    doc &&
    selected !== info.head &&
    !newer &&
    preview.data?.worksheet.canEdit &&
    !isLocked(file) &&
    !file.busy &&
    !file.failed;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="code-workspace flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
        <DialogHeader className="shrink-0 border-b px-4 py-3">
          <DialogTitle className="flex min-w-0 items-center gap-2 text-sm">
            <History size={16} />
            버전 기록
            <span className="max-w-96 truncate text-muted-foreground">
              · {info.name}
            </span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            직접 저장한 버전만 표시합니다. 복원하면 선택한 SQL과 조회 설정이 새
            버전으로 저장됩니다.
          </DialogDescription>
        </DialogHeader>
        <div className="flex h-[min(52dvh,440px)] min-h-0 flex-col sm:flex-row">
          <div
            className="flex max-h-24 shrink-0 overflow-auto border-b bg-muted/25 p-1 sm:block sm:max-h-none sm:w-52 sm:border-r"
            aria-label="저장된 버전"
          >
            {listed.map((entry) => (
              <button
                key={entry.version}
                type="button"
                aria-pressed={selected === entry.version}
                aria-label={"버전 " + entry.version + " 보기"}
                className={cn(
                  "flex min-w-28 flex-col items-start gap-0.5 rounded-sm p-2 text-left hover:bg-muted sm:w-full",
                  selected === entry.version && "bg-primary/10 text-primary",
                )}
                onClick={() => {
                  ask(false);
                  pick(entry.version);
                }}
              >
                <span className="font-semibold">
                  v{entry.version}{" "}
                  {entry.version === info.head && "· 현재 버전"}
                  {entry.restoredFrom && " · v" + entry.restoredFrom + " 복원"}
                </span>
                <span className="w-full truncate text-[11px]">
                  {entry.authorUserId}
                </span>
                <span className="text-[10px] text-muted-foreground">
                  {new Date(entry.createdAt).toLocaleString("ko-KR")}
                </span>
              </button>
            ))}
            {versions.data?.hasMoreHistory && (
              <button
                className="ide-action w-full justify-center"
                onClick={() => {
                  setOlder(listed);
                  page(listed.at(-1)?.version);
                }}
              >
                이전 버전 더 보기
              </button>
            )}
            {versions.isLoading && <p className="p-3">기록을 불러오는 중…</p>}
            {versions.error && (
              <button
                className="ide-action"
                onClick={() => void versions.reload()}
              >
                기록 다시 불러오기
              </button>
            )}
          </div>
          {doc ? (
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <div className="flex shrink-0 items-center gap-2 overflow-auto border-b px-3 py-2 text-[11px] whitespace-nowrap text-muted-foreground">
                <strong className="text-foreground">v{selected}</strong>
                {doc.mode === "object"
                  ? "객체 · 현재 온톨로지"
                  : doc.sampleRows === null
                    ? "전체 입력"
                    : "입력별 " + doc.sampleRows + "행"}{" "}
                · 결과 최대 {doc.limit.toLocaleString()}행
                {Object.entries(doc.versions).map(([ref, version]) => (
                  <span
                    className="inline-flex rounded-sm bg-muted px-1.5 py-0.5 font-mono"
                    title={version}
                    key={ref}
                  >
                    {ref} · {version.slice(-8)}
                  </span>
                ))}
              </div>
              <div className="min-h-0 flex-1">
                <CodeArea
                  key={selected}
                  ariaLabel="이전 버전 SQL"
                  inputId="worksheet-history-sql"
                  readOnly
                  sql={doc.sql}
                  onChange={() => {}}
                  onCursor={() => {}}
                />
              </div>
            </div>
          ) : (
            <p className="m-auto text-muted-foreground">
              {preview.error
                ? "이 버전을 불러올 수 없습니다."
                : "버전 내용을 확인하는 중…"}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t px-4 py-3 text-xs">
          {newer && (
            <p className="mr-auto text-amber-800">
              새 버전이 있습니다. 최신 버전을 다시 열어 주세요.
            </p>
          )}
          {confirm && canRestore ? (
            <>
              <p className="mr-auto">
                편집 중인 개인 초안이 사라집니다. v{selected}을 새 버전으로
                저장할까요?
              </p>
              <Button size="sm" variant="outline" onClick={() => ask(false)}>
                취소
              </Button>
              <Button size="sm" onClick={() => restore(selected, doc)}>
                복원 확인
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" variant="outline" onClick={close}>
                닫기
              </Button>
              {info.canEdit && (
                <Button
                  size="sm"
                  disabled={!canRestore}
                  onClick={() => ask(true)}
                >
                  <RotateCcw size={13} />이 버전 복원
                </Button>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
