import { Folder, LockKeyhole, Save } from "lucide-react";
import { useRef, useState } from "react";
import {
  normalizeFoundryLiteError,
  retryWithBackoff,
  type SqlWorksheetCreate,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ProjectFileChooser } from "@/features/projects/ProjectFileChooser";
import { useScreenQuery } from "@/lib/use-screen-query";
import { cn } from "@/lib/utils";
import type { SqlDraft } from "./sql-model";
import { issueMessage } from "./worksheet-state";

type Props = {
  draft: SqlDraft;
  initialName?: string;
  close: () => void;
  onSaved: (id: string) => void;
};

export function WorksheetSaveDialog({
  draft,
  initialName = "",
  close,
  onSaved,
}: Props) {
  const client = useFoundryLiteClient();
  const [scope, choose] = useState<"private" | "project">("private");
  const [name, setName] = useState(initialName);
  const [message, report] = useState("");
  const [pending, wait] = useState(false);
  const locking = useRef(false);
  const request = useRef<{ payload: string; key: string } | null>(null);
  const projects = useScreenQuery(
    ["worksheet-files"],
    () => client.resources.items.browse(),
    { enabled: scope === "project" },
  );
  function exit() {
    if (!locking.current) close();
  }
  async function save(target: Omit<SqlWorksheetCreate, "document">) {
    if (locking.current) return;
    if (!target.name.trim() || target.name.length > 200 || !draft.sql.trim())
      return report("워크시트 이름과 SQL 내용을 확인하세요.");
    const payload = { ...target, document: draft };
    const encoded = JSON.stringify(payload);
    if (request.current?.payload !== encoded) {
      request.current = { payload: encoded, key: crypto.randomUUID() };
    }
    locking.current = true;
    wait(true);
    report("");
    const options = { idempotencyKey: request.current.key };
    try {
      const receipt = await retryWithBackoff(() =>
        client.worksheets.create(payload, options),
      );
      onSaved(receipt.worksheetId);
    } catch (error) {
      const status = normalizeFoundryLiteError(error).status;
      report(
        status === 409
          ? "같은 위치에 같은 이름의 파일이 있는지 확인하세요."
          : issueMessage(status),
      );
    } finally {
      locking.current = false;
      wait(false);
    }
  }
  const feedback = message ? (
    <p
      className="bg-destructive/5 px-4 py-2 text-xs text-destructive"
      role="alert"
    >
      {message}
    </p>
  ) : null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) exit();
      }}
    >
      <DialogContent
        className={cn(
          "max-h-[92dvh] gap-0 overflow-y-auto p-0",
          scope === "project" ? "sm:max-w-2xl" : "sm:max-w-md",
        )}
      >
        <DialogHeader className="px-4 pt-4 pb-3">
          <DialogTitle className="flex items-center gap-2 text-sm">
            <Save size={16} />
            워크시트 저장
          </DialogTitle>
          <DialogDescription className="text-xs">
            SQL과 입력 버전, 조회 설정을 저장합니다. 결과 데이터는 저장하지
            않습니다.
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-4 border-b px-4 text-xs">
          {(["private", "project"] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={scope === s}
              disabled={pending}
              className={cn(
                "flex items-center gap-1.5 border-b-2 py-2 font-medium",
                scope === s
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground",
              )}
              onClick={() => {
                choose(s);
                report("");
              }}
            >
              {s === "private" ? (
                <>
                  <LockKeyhole size={13} />
                  나만 보기
                </>
              ) : (
                <>
                  <Folder size={13} />
                  프로젝트에 저장
                </>
              )}
            </button>
          ))}
        </div>
        {scope === "private" ? (
          <form
            className="space-y-4 px-4 py-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save({ name: name.trim() });
            }}
          >
            <label className="flex flex-col gap-1.5 text-xs font-medium">
              워크시트 이름
              <input
                autoFocus
                value={name}
                maxLength={200}
                disabled={pending}
                placeholder="예: 지역별 주문 금액"
                className="h-8 rounded-sm border bg-card px-2 text-sm outline-primary"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <p className="text-xs text-muted-foreground">
              개인 워크시트는 내 SQL Studio에서만 열 수 있습니다. 나중에
              프로젝트로 사본을 저장할 수 있습니다.
            </p>
            {feedback}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={exit}
              >
                취소
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={pending || !name.trim()}
              >
                {pending ? "저장 중…" : "개인 워크시트 저장"}
              </Button>
            </div>
          </form>
        ) : (
          <>
            <p className="mx-3 mt-2 rounded-sm bg-primary/5 px-2 py-1.5 text-xs text-muted-foreground">
              프로젝트 권한이 있는 사람에게 쿼리 내용이 공개됩니다. 원본 데이터
              조회 권한은 별도로 확인합니다.
            </p>
            {projects.data ? (
              <ProjectFileChooser
                resourceType="sql_worksheet"
                snapshot={projects.data}
                reload={projects.reload}
                close={exit}
                option={{
                  kind: "save",
                  initialName: name,
                  onSave: ({ displayName, projectId, folderId }) =>
                    void save({
                      name: displayName,
                      projectId,
                      ...(folderId ? { folderId } : {}),
                    }),
                }}
                loading={pending}
                feedback={feedback}
              />
            ) : (
              <div className="px-4 py-8 text-xs">
                {projects.error ? (
                  <button onClick={() => void projects.reload()}>
                    프로젝트를 불러올 수 없습니다. 다시 시도
                  </button>
                ) : (
                  "프로젝트를 불러오는 중…"
                )}
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
