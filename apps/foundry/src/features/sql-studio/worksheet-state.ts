import type {
  SqlWorksheet,
  SqlWorksheetSummary,
  SqlWorksheetReceipt,
} from "@foundry-lite/sdk";
import type { SqlDraft } from "./sql-model";

export type Task = {
  key: string;
  kind: "draft" | "discard" | "save" | "restore";
  document: SqlDraft;
  version?: number;
};

export type FileState = {
  info: SqlWorksheetSummary;
  saved: SqlDraft;
  synced: SqlDraft;
  revision: string | null;
  base: number;
  busy?: Task;
  nextSave?: string;
  failed?: { task: Task; status: number; retryable: boolean };
};

export type Tab = {
  id: string;
  label: string;
  source: string;
  draft: SqlDraft;
  file?: FileState;
};

export function fromWorksheet(data: SqlWorksheet): Tab {
  const { worksheet, draft, document } = data;
  const synced = draft?.document ?? document;
  return {
    id: worksheet.id,
    label: worksheet.name,
    source: Object.keys(synced.versions)[0] ?? "",
    draft: synced,
    file: {
      info: worksheet,
      saved: document,
      synced,
      revision: draft?.revision ?? null,
      base: draft?.baseVersion ?? worksheet.head,
    },
  };
}

export function matches(a: SqlDraft, b: SqlDraft) {
  return (
    a === b ||
    (a.mode === b.mode &&
      a.sql === b.sql &&
      a.limit === b.limit &&
      a.sampleRows === b.sampleRows &&
      Object.keys(a.versions).length === Object.keys(b.versions).length &&
      Object.entries(a.versions).every(
        ([ref, version]) => b.versions[ref] === version,
      ))
  );
}

export function changed(tab: Tab) {
  return !!tab.file && !matches(tab.draft, tab.file.synced);
}

export function isStale(file: FileState) {
  return file.base !== file.info.head || file.failed?.status === 409;
}

export function isLocked(file?: FileState) {
  if (!file) return false;
  const pending = file.busy ?? file.failed?.task;
  return (
    !file.info.canEdit ||
    isStale(file) ||
    file.failed?.status === 403 ||
    file.failed?.status === 404 ||
    pending?.kind === "restore" ||
    pending?.kind === "discard"
  );
}

export function startTask(tab: Tab, task: Task): Tab {
  const { file } = tab;
  if (!file?.info.canEdit || file.failed) return tab;
  if (file.busy) {
    if (file.busy.kind === "draft" && task.kind === "save" && !file.nextSave) {
      return { ...tab, file: { ...file, nextSave: task.key } };
    }
    return tab;
  }
  if (isStale(file) && task.kind !== "discard") return tab;
  if (
    task.kind === "draft" &&
    (!changed(tab) || !matches(task.document, tab.draft))
  )
    return tab;
  if (task.kind === "discard" && !file.revision)
    return { ...tab, draft: file.saved };
  return { ...tab, file: { ...file, busy: task } };
}

// A completed autosave may describe a previous keystroke. Preserve all later edits.
export function acceptReceipt(
  tab: Tab,
  task: Task,
  receipt: SqlWorksheetReceipt,
): Tab {
  const { file } = tab;
  if (!file || file.busy?.key !== task.key || tab.id !== receipt.worksheetId)
    return tab;
  const manual = task.kind === "restore" || task.kind === "save";
  const saved = manual ? task.document : file.saved;
  const synced = task.kind === "discard" ? saved : task.document;
  const draft =
    task.kind === "restore" || task.kind === "discard" ? synced : tab.draft;
  const info = manual
    ? { ...file.info, head: receipt.version, updatedAt: receipt.updatedAt }
    : file.info;
  const next: Tab = {
    ...tab,
    draft,
    file: {
      info,
      saved,
      synced,
      revision: receipt.draftRevision,
      base: receipt.version,
    },
  };
  if (file.nextSave && draft.sql.trim()) {
    return startTask(next, {
      kind: "save",
      key: file.nextSave,
      document: draft,
    });
  }
  return next;
}

export function issueMessage(status: number) {
  if (status === 409)
    return "다른 탭에서 초안이 바뀌었거나 더 새 버전이 있습니다. 내 편집 내용은 이 탭에 남아 있습니다.";
  if (status === 403 || status === 404)
    return "워크시트 또는 프로젝트에 접근할 수 없습니다. 권한과 파일 위치를 확인하세요.";
  if (status === 422 || status === 400)
    return "입력값을 확인하세요. 쿼리는 5만 자, 이름은 200자까지 저장할 수 있습니다.";
  return "서버의 저장 결과를 확인할 수 없습니다. 연결을 확인하고 다시 시도하세요.";
}
