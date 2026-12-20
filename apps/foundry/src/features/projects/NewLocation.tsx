import { useRef, useState } from "react";
import type { FileLocation } from "./ProjectFileChooser";
import { Button } from "@/components/ui/button";
import {
  idempotencyKey,
  retryWithBackoff,
  normalizeFoundryLiteError,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";

export function NewLocation({
  current,
  jump,
  refresh,
}: {
  current: FileLocation | null;
  jump: (where: FileLocation) => void;
  refresh: () => Promise<unknown>;
}) {
  const [name, rename] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const client = useFoundryLiteClient();
  async function create() {
    if (!name.trim() || lock.current) return;
    lock.current = true;
    setPending(true);
    const displayName = name.trim();
    const opts = {
      idempotencyKey: idempotencyKey(
        "files.new-location",
        encodeURIComponent(displayName),
      ),
    };
    try {
      const row = await retryWithBackoff(async () =>
        current
          ? client.resources.folders.create(
              current.projectId,
              { displayName, parentFolderId: current.folderId },
              opts,
            )
          : client.resources.projects.create({ displayName }, opts),
      );
      await refresh();
      jump(
        current
          ? { projectId: current.projectId, folderId: row.id }
          : { projectId: row.id, folderId: null },
      );
    } catch (e) {
      setError(
        normalizeFoundryLiteError(e).status === 403
          ? "대상 위치에 쓸 권한이 없습니다."
          : "생성할 수 없습니다. 이름과 위치를 확인해 주세요.",
      );
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void create();
      }}
      aria-label="새 저장 위치"
      className="flex flex-wrap items-center gap-2 border-b bg-slate-50 p-2"
    >
      <input
        className="h-7 min-w-0 flex-1 rounded-sm border bg-white px-2 text-xs outline-none focus:border-blue-600"
        autoFocus
        value={name}
        onChange={(e) => rename(e.target.value)}
        maxLength={200}
        aria-label={current ? "새 폴더 이름" : "새 프로젝트 이름"}
        placeholder={current ? "새 폴더 이름" : "새 프로젝트 이름"}
      />
      <Button type="submit" size="sm" disabled={pending || !name.trim()}>
        만들기
      </Button>
      {error && (
        <p role="alert" className="w-full text-xs text-red-700">
          {error}
        </p>
      )}
    </form>
  );
}
