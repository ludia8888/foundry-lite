import { bindingIssue } from "../lib/action-bindings";
import type { WorkshopModule } from "@foundry-lite/sdk";
import {
  ChevronDown,
  CircleAlert,
  ExternalLink,
  Eye,
  History,
  Info,
  Pencil,
  Save,
  Upload,
} from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { Link } from "react-router";

import { StatusPill } from "@/components/shared/StatusPill";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { isRunnableApp } from "../lib/app-model";
import type { WorkshopEditor } from "../lib/use-workshop-module";
import type { VersionIntent } from "./VersionsDialog";

const VersionsDialog = lazy(async () => ({
  default: (await import("./VersionsDialog")).VersionsDialog,
}));

type Props = {
  editor: WorkshopEditor;
  isPreview: boolean;
  missing: boolean;
  connected: boolean;
  onEdit: () => void;
  onPreview: () => void;
  onView: (module: WorkshopModule) => void;
};

export function WorkshopToolbar({
  editor,
  isPreview,
  missing,
  connected,
  onEdit,
  onPreview,
  onView,
}: Props) {
  const [modal, setModal] = useState<VersionIntent | null>(null);
  const {
    record,
    definition,
    saving,
    error,
    conflict,
    pending,
    blocked,
    dirty,
    notice,
  } = editor;
  if (!record) return null;
  const issue = bindingIssue(definition);
  const isDraft = record.headVersion !== record.publishedVersion;
  const runnable = !issue && isRunnableApp(definition.page);
  const beginSave = (publish: boolean) => {
    if (record.promptDescription) setModal({ kind: "save", publish });
    else void editor.send({ kind: "save", publish, description: "" });
  };
  const state = saving
    ? "저장 중…"
    : dirty
      ? "저장하지 않은 변경사항"
      : !record.headVersion
        ? "새 앱"
        : isDraft
          ? "미게시 초안"
          : "게시됨";
  const maySave = dirty || !record.headVersion;
  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[#d7dce2] bg-white px-3 py-2 lg:gap-4">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="flex size-7 shrink-0 items-center justify-center rounded bg-[#6552b8] text-sm font-bold text-white">
            W
          </span>
          <div className="min-w-0 leading-tight">
            <div
              className="truncate text-[13px] font-semibold text-[#182026]"
              title={definition.name}
            >
              {definition.name || "제목 없는 앱"}
            </div>
            <div className="truncate text-[11px] text-[#5f6b7c]">
              {record.headVersion ? "v" + record.headVersion + " · " : ""}
              {state}
            </div>
          </div>
        </div>
        <div className="order-3 grid w-full grid-cols-2 items-center rounded border p-0.5 sm:order-none sm:flex sm:w-auto">
          <button
            type="button"
            onClick={onEdit}
            aria-pressed={!isPreview}
            className={cn(
              "inline-flex h-7 items-center justify-center gap-1 whitespace-nowrap rounded px-2 text-xs",
              !isPreview
                ? "bg-[#e8f0fb] font-medium text-[#215db0]"
                : "text-slate-600 hover:bg-muted",
            )}
          >
            <Pencil className="size-3.5" /> AI FDE 검토
          </button>
          <button
            type="button"
            onClick={onPreview}
            aria-pressed={isPreview}
            className={cn(
              "inline-flex h-7 items-center justify-center gap-1 whitespace-nowrap rounded px-2 text-xs",
              isPreview
                ? "bg-[#e8f0fb] font-medium text-[#215db0]"
                : "text-slate-600 hover:bg-muted",
            )}
          >
            <Eye className="size-3.5" /> 사용자 미리보기
          </button>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="rounded px-2 text-xs"
            aria-haspopup="dialog"
            onClick={() => setModal({ kind: "history" })}
            disabled={saving}
          >
            <History />
            버전
            <ChevronDown className="size-3" />
          </Button>
          {record.publishedVersion ? (
            <Button asChild variant="ghost" size="icon-sm" className="rounded">
              <Link
                to="?view=published"
                title="게시된 앱 열기"
                aria-label="게시된 앱 열기"
                target="_blank"
                rel="noopener"
              >
                <ExternalLink />
              </Link>
            </Button>
          ) : null}
        </div>
        {!isPreview ? (
          <div className="order-4 flex w-full flex-wrap items-center gap-1.5 sm:w-auto">
            {!record.autoPublish ? (
              <Button
                size="sm"
                variant="outline"
                className="flex-1 rounded text-xs sm:flex-none"
                disabled={
                  blocked || !maySave || (!!issue && record.autoPublish)
                }
                onClick={() => beginSave(false)}
              >
                <Save />
                초안 저장
              </Button>
            ) : null}
            <Button
              size="sm"
              className="flex-1 rounded bg-[#215db0] text-xs text-white hover:bg-[#184a90] sm:flex-none"
              disabled={blocked || !!issue || (!maySave && !isDraft)}
              onClick={() =>
                maySave
                  ? beginSave(true)
                  : setModal({ kind: "publish", version: record.headVersion })
              }
            >
              <Upload />
              {saving
                ? "저장 중"
                : !maySave && isDraft
                  ? "초안 게시"
                  : "변경사항 게시"}
            </Button>
          </div>
        ) : null}
      </div>
      <div className="flex min-h-8 shrink-0 flex-wrap items-center gap-2 border-b bg-[#f6f7f9] px-3 py-1 text-[11px] text-slate-600">
        <span className="hidden min-w-0 flex-1 items-center gap-1 md:flex">
          <Info className="size-3.5 shrink-0" />
          {record.autoPublish
            ? "저장할 때마다 사용자 화면도 함께 바뀝니다."
            : "초안은 편집자에게만 보입니다. 게시하면 사용자가 보는 화면이 바뀝니다."}
        </span>
        <span className="sr-only" role="status">
          {notice}
        </span>
        {missing ? (
          <>
            <StatusPill intent="warning">업무 데이터 미연결</StatusPill>
            <Link to="/ontology" className="text-blue-700 hover:underline">
              업무 데이터와 실행 규칙 연결하기
            </Link>
            <StatusPill intent="warning">
              화면 검토 가능 · 실제 업무 사용 전 데이터 연결 필요
            </StatusPill>
          </>
        ) : (
          <>
            {connected ? (
              <span className="hidden xl:inline">업무 데이터 연결됨</span>
            ) : null}
            <span className="hidden lg:inline">
              {runnable
                ? "사용자 화면 준비 완료"
                : "목록·상세·다음 업무 화면을 확인해 주세요"}
            </span>
          </>
        )}
        {record.publishedVersion ? (
          <span className="tabular-nums text-blue-700">
            게시 버전 {record.publishedVersion}
          </span>
        ) : null}
        {!isPreview ? (
          <button
            type="button"
            className="ml-auto inline-flex items-center gap-1 font-medium text-slate-700 hover:underline"
            onClick={onPreview}
          >
            <Eye className="size-3.5" />
            사용자 화면 보기
          </button>
        ) : null}
      </div>
      {issue && !isPreview && (
        <div
          role="alert"
          className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-950"
        >
          {issue}{" "}
          {record.autoPublish
            ? "자동 게시를 끄면 초안으로 저장할 수 있습니다."
            : "연결을 고친 뒤 게시할 수 있습니다."}
        </div>
      )}
      {!modal && (error || conflict || pending) ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-950"
        >
          <CircleAlert className="size-4" />
          <span className="flex-1">
            {conflict
              ? "다른 편집자가 먼저 저장했습니다. 내 편집본은 이 창에 남아 있습니다."
              : pending
                ? "저장 결과를 확인하지 못했습니다. 같은 요청으로 다시 확인해 주세요."
                : error?.message}
          </span>
          {pending ? (
            <Button
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={() => void editor.retry()}
            >
              같은 요청 다시 확인
            </Button>
          ) : null}
          {conflict ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setModal({ kind: "conflict" })}
            >
              최신 버전과 비교
            </Button>
          ) : null}
        </div>
      ) : null}
      {modal ? (
        <Suspense
          fallback={
            <span role="status" className="px-4 text-xs text-slate-500">
              버전 정보 불러오는 중…
            </span>
          }
        >
          <VersionsDialog
            editor={editor}
            initial={modal}
            onClose={() => setModal(null)}
            onView={onView}
          />
        </Suspense>
      ) : null}
    </>
  );
}
