import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import {
  Check,
  List,
  Funnel,
  LockKeyhole,
  Users,
  FolderOpen,
} from "lucide-react";
import type {
  ObjectFilter,
  SavedExploration,
  SavedExplorationInput,
  SavedExplorationKind,
  SavedExplorationLayout,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useScreenQuery } from "@/lib/use-screen-query";
import { cn } from "@/lib/utils";
import {
  ProjectFileChooser,
  type NewFileLocation,
} from "@/features/projects/ProjectFileChooser";
import { useSaveExploration } from "../hooks/use-save-exploration";
import { fileUrl } from "../lib/saved-exploration";

type Props = {
  objectType: string;
  layout: SavedExplorationLayout | null;
  opened?: SavedExploration;
  where: ObjectFilter | undefined;
  selected: ReadonlySet<string>;
  startAsList?: boolean;
  total: number | null;
  close: () => void;
};

function Choice({
  children,
  chosen,
  choose,
  disabled,
}: {
  children: ReactNode;
  chosen: boolean;
  choose: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      className={cn(
        "flex min-h-12 min-w-0 items-center gap-2 rounded-sm border px-2.5 py-2 text-left text-[13px] font-medium disabled:opacity-50",
        chosen
          ? "border-[#2d72d2] bg-blue-50 text-[#215db0] ring-1 ring-[#2d72d2]"
          : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100",
      )}
      onClick={choose}
      disabled={disabled}
    >
      {children}
      {chosen && <Check aria-hidden className="ml-auto shrink-0" size={15} />}
    </button>
  );
}

export function SaveExploration({
  objectType,
  layout,
  opened,
  where,
  selected,
  startAsList,
  total,
  close,
}: Props) {
  const client = useFoundryLiteClient();
  const info = opened?.exploration;
  const canEdit = !!info?.canEdit && info.head === opened?.version;
  const [kind, setKind] = useState<SavedExplorationKind>(
    startAsList || selected.size || !layout
      ? "list"
      : (info?.kind ?? "exploration"),
  );
  const [mode, setMode] = useState<"matching" | "selected">(
    selected.size ? "selected" : "matching",
  );
  const [title, setTitle] = useState(info?.name ?? "");
  const [description, describe] = useState(opened?.document.description ?? "");
  const [copy, setCopy] = useState(!canEdit);
  const [project, share] = useState(false);
  const [choosing, choose] = useState(false);
  const update = canEdit && !copy && kind === info?.kind;
  const destination = project && !update;
  const projects = useScreenQuery(
    ["exploration-destination"],
    () => client.resources.items.browse(),
    { enabled: choosing },
  );
  const navigate = useNavigate();
  const save = useSaveExploration(({ explorationId }) => {
    close();
    void navigate(fileUrl(explorationId));
  });
  const count = mode === "selected" ? selected.size : total;
  const valid =
    !!title.trim() &&
    (kind === "exploration"
      ? !!layout
      : count !== null && count > 0 && count <= 5000);
  const working = save.isRunning;
  function submit(location?: NewFileLocation) {
    if (!valid || working || (!location && destination)) return;
    let document: SavedExplorationInput;
    if (kind === "exploration") {
      if (!layout) return;
      document = { description, layout };
    } else {
      document =
        mode === "selected"
          ? { description, mode, objectIds: Array.from(selected) }
          : { description, mode, filter: where ?? null };
    }
    if (update && info) {
      void save.execute({
        type: "save",
        id: info.id,
        payload: { expectedVersion: info.head, document },
      });
    } else {
      void save.execute({
        type: "create",
        payload: {
          name: location?.displayName ?? title.trim(),
          objectType,
          kind,
          document,
          projectId: location?.projectId ?? null,
          folderId: location?.folderId ?? null,
        },
      });
    }
  }
  const status = save.error?.status;
  const feedback = save.error ? (
    <div
      role="alert"
      className="mx-3 my-2 rounded-sm border border-red-200 bg-red-50 p-2 text-xs text-red-800"
    >
      {status === 409
        ? "다른 변경이 먼저 저장됐거나 파일이 이동했습니다. 최신 버전을 열거나 새 이름으로 저장하세요."
        : status === 403
          ? "이 위치에 저장할 권한이 없습니다."
          : status === 400 || status === 422
            ? "대상 객체와 속성, 필터를 확인하세요. 전체 결과는 5,000개까지 저장할 수 있습니다."
            : "저장 결과를 확인하지 못했습니다. 같은 내용으로 다시 시도해 주세요."}
      {status === 409 && info && (
        <button
          type="button"
          onClick={() => {
            close();
            void navigate(fileUrl(info.id));
          }}
          className="ml-2 underline"
        >
          최신 버전 열기
        </button>
      )}
    </div>
  ) : null;
  return (
    <Dialog
      open
      onOpenChange={(value) => {
        if (!value && !working) close();
      }}
    >
      <DialogContent
        className={cn(
          "max-h-[92dvh] gap-0 overflow-y-auto p-0",
          choosing ? "sm:max-w-2xl" : "sm:max-w-[452px]",
        )}
      >
        <DialogHeader className="px-4 pt-4 pb-2 text-left">
          <DialogTitle className="text-sm">
            {choosing ? "저장 위치 선택" : "탐색 또는 목록 저장"}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {choosing
              ? "파일을 볼 수 있는 사람도 데이터 열람 권한이 필요합니다."
              : objectType +
                " · " +
                (kind === "list"
                  ? "현재 결과의 객체를 고정합니다."
                  : "조건과 화면 구성을 저장해 최신 결과를 봅니다.")}
          </DialogDescription>
        </DialogHeader>
        {choosing ? (
          projects.data ? (
            <ProjectFileChooser
              resourceType="object_exploration"
              snapshot={projects.data}
              reload={projects.reload}
              close={() => {
                if (!working) choose(false);
              }}
              option={{ kind: "save", initialName: title, onSave: submit }}
              loading={working}
              feedback={feedback}
            />
          ) : (
            <div className="space-y-3 p-4 text-xs">
              {projects.error ? (
                <button
                  className="text-primary"
                  onClick={() => void projects.reload()}
                >
                  프로젝트를 다시 불러오기
                </button>
              ) : (
                "위치를 불러오는 중…"
              )}
              <Button variant="outline" onClick={() => choose(false)}>
                뒤로
              </Button>
            </div>
          )
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (destination && valid) choose(true);
              else submit();
            }}
          >
            <fieldset
              disabled={working}
              className="min-w-0 space-y-3 p-4 pt-2 text-xs text-slate-700"
            >
              <div className="grid grid-cols-2 gap-2">
                <Choice
                  chosen={kind === "exploration"}
                  choose={() => setKind("exploration")}
                  disabled={!layout}
                >
                  <Funnel size={17} />
                  탐색
                </Choice>
                <Choice chosen={kind === "list"} choose={() => setKind("list")}>
                  <List size={17} />
                  목록
                </Choice>
              </div>
              {!layout && (
                <p className="text-xs text-slate-500">
                  저장한 목록이나 연결을 기준으로 좁힌 결과는 고정 목록으로
                  저장할 수 있습니다.
                </p>
              )}
              {kind === "list" && (
                <div className="space-y-2">
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="source"
                      checked={mode === "selected"}
                      disabled={!selected.size}
                      onChange={() => setMode("selected")}
                    />
                    선택한 {selected.size.toLocaleString("ko-KR")}개만 저장
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="source"
                      checked={mode === "matching"}
                      onChange={() => setMode("matching")}
                    />
                    조건에 맞는 전체 {total?.toLocaleString("ko-KR") ?? "…"}개
                    저장
                  </label>
                  {(count === 0 || (count ?? 0) > 5000) && (
                    <p role="status" className="text-amber-800">
                      1~5,000개를 선택하거나 필터를 조정하세요.
                    </p>
                  )}
                </div>
              )}
              {info && canEdit && kind === info.kind && (
                <label className="flex items-center gap-2 border-t pt-2">
                  <input
                    type="checkbox"
                    checked={copy}
                    onChange={(e) => setCopy(e.currentTarget.checked)}
                  />
                  새 이름으로 저장
                </label>
              )}
              <label className="block space-y-1 font-medium">
                <span>{kind === "list" ? "목록" : "탐색"} 이름</span>
                <Input
                  className="h-8 bg-white text-xs"
                  maxLength={200}
                  value={title}
                  disabled={update}
                  onChange={(e) => setTitle(e.currentTarget.value)}
                  autoFocus={!update}
                  placeholder="이름 입력"
                />
              </label>
              <label className="block space-y-1 font-medium">
                <span>설명 (선택)</span>
                <textarea
                  value={description}
                  rows={2}
                  maxLength={2000}
                  onChange={(e) => describe(e.currentTarget.value)}
                  className="block w-full resize-y rounded-sm border bg-white px-2 py-1.5 text-xs font-normal"
                />
              </label>
              {update && info ? (
                <p className="rounded-sm bg-blue-50 p-2 text-blue-900">
                  {info.projectId ? "프로젝트" : "비공개"} · 버전{" "}
                  {info.head + 1}로 저장합니다.{" "}
                  {kind === "list"
                    ? "내가 볼 수 있는 항목만 위의 선택으로 바뀝니다. 볼 수 없는 항목은 유지됩니다. "
                    : ""}
                  이전 버전도 다시 열 수 있습니다.
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2 border-t pt-3">
                    <Choice chosen={!project} choose={() => share(false)}>
                      <LockKeyhole size={16} />
                      비공개
                    </Choice>
                    <Choice chosen={project} choose={() => share(true)}>
                      <Users size={17} />
                      프로젝트 공유
                    </Choice>
                  </div>
                  <p className="leading-5 text-slate-500">
                    {project
                      ? "저장할 프로젝트와 폴더를 선택하세요. 구성원에게 데이터 권한이 추가로 부여되지 않습니다."
                      : "내 탐색과 목록에서 나만 열 수 있습니다."}
                  </p>
                </>
              )}
            </fieldset>
            {feedback}
            <div className="flex justify-end gap-2 border-t bg-slate-50 px-4 py-2.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={working}
                onClick={close}
              >
                취소
              </Button>
              <Button
                type="submit"
                size="sm"
                className="bg-[#2d72d2] text-white hover:bg-[#215db0]"
                disabled={working || !valid}
              >
                {working ? (
                  "저장 중…"
                ) : destination ? (
                  <>
                    <FolderOpen size={15} />
                    저장 위치 선택
                  </>
                ) : update ? (
                  "새 버전 저장"
                ) : (
                  "저장"
                )}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
