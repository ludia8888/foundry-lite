import type { ProjectFolder } from "@foundry-lite/sdk";
import { ArrowRight, FolderInput, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  folderPath,
  canEdit,
  type ResourceBrowserState,
} from "./use-resource-browser";
import type { ResourceRow } from "./resource-model";

export type LocationChange =
  | { kind: "folder"; folder: ProjectFolder }
  | { kind: "file"; row: ResourceRow };
type Props = {
  browser: ResourceBrowserState;
  onClose: () => void;
  onDone: () => void;
};
export function MoveEntryDialog({
  target,
  browser,
  onClose,
  onDone,
}: Props & { target: LocationChange }) {
  const folder = target.kind === "folder" ? target.folder : null;
  const row = target.kind === "file" ? target.row : null;
  const name = folder?.displayName ?? row?.name;
  const initial = folder?.projectId ?? row?.projectId ?? "";
  const [pid, setProject] = useState(initial);
  const [parent, change] = useState(
    folder?.parentFolderId ?? row?.folderId ?? "",
  );
  const other = pid !== initial;
  const pending = browser.pendingRids.has(folder?.rid ?? row?.rid ?? "");
  const allowed = browser.projects.filter(
    (p) =>
      canEdit(p) &&
      (p.id === initial ||
        (!folder && browser.roles.get(initial)?.role === "owner")),
  );
  const folders = browser.snapshot.folders.filter(
    (f) => f.projectId === pid && f.status === "active",
  );
  const options = folders
    .flatMap((f) => {
      const path = folderPath(f.id, folders);
      if (path.some((p) => p.id === folder?.id)) return [];
      return [{ id: f.id, name: path.map((p) => p.displayName).join(" / ") }];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const save = async () => {
    const success = folder
      ? await browser.moveFolder(folder, parent || null)
      : row && (await browser.moveFile(row.rid, parent || null, pid));
    if (success) onDone();
  };
  const unchanged =
    parent === (folder?.parentFolderId ?? row?.folderId ?? "") && !other;
  return (
    <Dialog open onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent className="sm:max-w-[450px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <FolderInput className="size-4" />
            위치 변경
          </DialogTitle>
          <DialogDescription className="text-xs">
            {name} 항목을 이동할 위치를 선택하세요.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-xs">
          <label className="block">
            대상 프로젝트
            <select
              className="mt-1 block w-full rounded-sm border p-2"
              value={pid}
              disabled={allowed.length < 2}
              onChange={(e) => {
                setProject(e.target.value);
                change("");
              }}
            >
              {allowed.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.displayName}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            이동할 폴더
            <select
              className="mt-1 block w-full rounded-sm border p-2"
              value={parent}
              onChange={(e) => change(e.target.value)}
            >
              <option value="">최상위</option>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          {other && (
            <div className="space-y-1.5 rounded-sm border border-amber-300 bg-amber-50 p-2.5 text-amber-950">
              <p className="flex items-center gap-1.5 font-medium">
                {browser.roles.get(initial)?.displayName}
                <ArrowRight className="size-3.5" />
                {browser.roles.get(pid)?.displayName}
              </p>
              <p>
                이동하면 대상 프로젝트의 권한을 따릅니다. 현재 멤버 일부가
                파일을 보지 못하거나 새 멤버가 볼 수 있습니다.
              </p>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={onClose}
          >
            취소
          </Button>
          <Button
            size="sm"
            type="button"
            disabled={pending || unchanged}
            onClick={() => void save()}
          >
            여기로 이동
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
export function TrashFolderDialog({
  folder,
  browser,
  onClose,
  onDone,
}: Props & { folder: ProjectFolder }) {
  const pending = browser.pendingRids.has(folder.rid);
  const children = browser.folders.filter(
    (f) =>
      f.status === "active" &&
      folderPath(f.id, browser.folders).some((x) => x.id === folder.id),
  );
  const ids = new Set(children.map((c) => c.id));
  const files = browser.rows.filter((r) => r.folderId && ids.has(r.folderId));
  return (
    <Dialog open onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle className="text-base">
            폴더를 휴지통으로 옮길까요?
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            {folder.displayName} 폴더와 하위 폴더 {Math.max(0, ids.size - 1)}개,
            파일 {files.length}개가 함께 이동됩니다. 프로젝트 휴지통에서 원래
            위치로 복원할 수 있습니다.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            size="sm"
            variant="outline"
            onClick={onClose}
            disabled={pending}
          >
            취소
          </Button>
          <Button
            size="sm"
            variant="destructive"
            disabled={pending}
            onClick={() =>
              void browser.folderStatus(folder, false).then((ok) => {
                if (ok) onDone();
              })
            }
          >
            <Trash2 className="size-3.5" />
            폴더와 내용 이동
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
