import {
  AlertTriangle,
  CalendarClock,
  CheckCircle,
  Database,
  FastForward,
  FileDiff,
  Hammer,
  History,
  Minus,
  Maximize2,
  Minimize2,
  LockKeyhole,
  FileCode2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { draftProblems, isDirty, type CodePanel } from "../code-model";
import type { CodeRepositoryState } from "../use-code-repository";
import type { CodeTabs } from "../use-code-tabs";

const menu = [
  ["inputs", Database, "입력과 출력"],
  ["issues", AlertTriangle, "문제"],
  ["preview", FastForward, "미리보기"],
  ["changes", FileDiff, "파일 변경"],
  ["build", Hammer, "빌드 결과"],
  ["history", History, "빌드 이력"],
  ["scheduler", CalendarClock, "스케줄러"],
] as const;
export function CodeStatusBar({
  code,
  tabs,
  cursor,
  expanded,
  toggle,
}: {
  code: CodeRepositoryState;
  tabs: CodeTabs;
  cursor: string;
  expanded: boolean;
  toggle: () => void;
}) {
  const { file, draft } = tabs.current;
  const count = draftProblems(draft).length;
  const status =
    tabs.readonly || file?.runId
      ? "읽기 전용"
      : isDirty(tabs.current)
        ? "저장되지 않은 변경"
        : file
          ? "저장됨"
          : "새 파일";
  const switchPanel = (p: CodePanel) =>
    code.setPanel(p === code.panel ? null : p);
  return (
    <>
      <div className="flex h-[28px] shrink-0 items-stretch border-t bg-muted/55 text-[11.5px]">
        <div className="flex flex-1 overflow-x-auto [scrollbar-width:none]">
          {menu
            .filter(
              ([key]) =>
                !code.repo.branchId ||
                !["build", "history", "scheduler"].includes(key),
            )
            .map(([key, Icon, label]) => (
              <button
                key={key}
                aria-pressed={code.panel === key}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 border-t-2 border-transparent px-2.5 text-muted-foreground hover:bg-muted",
                  code.panel === key &&
                    "border-[#2169aa] bg-primary/5 font-medium text-[#2169aa]",
                )}
                onClick={() => switchPanel(key)}
              >
                <Icon size={13} />
                {label}
                {key === "issues" && count > 0 && <span>({count})</span>}
              </button>
            ))}
        </div>
        {code.panel && (
          <>
            <button
              className="ide-icon"
              title={expanded ? "패널 복원" : "패널 크게 보기"}
              onClick={toggle}
            >
              {expanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            </button>
            <button
              className="ide-icon mx-1"
              title="아래 패널 닫기"
              onClick={() => code.setPanel(null)}
            >
              <Minus size={14} />
            </button>
          </>
        )}
      </div>
      <div className="flex h-[21px] shrink-0 items-center gap-3 overflow-hidden bg-[#1675ae] px-2 text-[10.5px] whitespace-nowrap text-white">
        <span className="flex items-center gap-1">
          <FileCode2 size={12} />
          SQL
        </span>
        {code.repo.branch && (
          <button
            className="flex items-center gap-1.5"
            onClick={() => code.repo.go("commits")}
          >
            {code.repo.branch.name} ·{" "}
            {code.repo.details?.commit.id.split("_").at(-1)?.slice(0, 8)}
          </button>
        )}
        <span className="hidden sm:block">
          파일 {code.registeredTransforms.length} · 데이터셋{" "}
          {code.datasets.length}
        </span>
        <span className="ml-auto">{cursor}</span>
        <span>UTF-8</span>
        <span className="flex items-center gap-1">
          {file?.runId ? (
            <LockKeyhole size={11} />
          ) : file && !isDirty(tabs.current) ? (
            <CheckCircle size={11} />
          ) : null}
          {status}
        </span>
        {file && <span className="font-mono">{file.revision.slice(0, 8)}</span>}
      </div>
    </>
  );
}
