import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { BranchSync } from "./BranchSync";
import { useState } from "react";
import {
  Archive,
  Braces,
  Check,
  ChevronDown,
  CircleCheck,
  CircleX,
  Copy,
  GitBranch,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  Plus,
  RefreshCw,
  Search,
  Tag,
} from "lucide-react";
import type { CodePull, CodeCheck } from "@foundry-lite/sdk";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  shortId,
  isOpen,
  type Listed,
  type ReviewWorkspace,
  type Page,
} from "../use-review-workspace";

export type RepoProps = { repo: ReviewWorkspace };
const menu: [Page, string][] = [
  ["code", "Code"],
  ["branches", "Branches"],
  ["pulls", "Pull requests"],
  ["checks", "Checks"],
];
export function RepoHeader({
  repo,
  children,
}: {
  repo: ReviewWorkspace;
  children?: React.ReactNode;
}) {
  const { page, data } = repo;
  const selected =
    page === "tags"
      ? "branches"
      : page === "review"
        ? "pulls"
        : page === "impact"
          ? "checks"
          : page === "commits"
            ? "code"
            : page;
  const count = data?.pullRequests.filter(isOpen).length ?? 0;
  return (
    <header className="flex h-10 shrink-0 items-center gap-2 overflow-x-auto border-b bg-card px-2">
      <Braces className="mx-1 hidden size-5 shrink-0 text-teal-700 md:block" />
      <div className="hidden min-w-0 shrink items-center gap-1.5 truncate font-medium sm:flex">
        <span className="hidden text-muted-foreground xl:inline">
          Code Repositories
        </span>
        <span className="hidden text-muted-foreground xl:inline">/</span>
        <strong className="truncate">supply-chain-transforms</strong>
      </div>
      <nav
        aria-label="코드 저장소"
        className="flex h-full shrink-0 items-stretch sm:ml-auto"
      >
        {menu.map(([key, label]) => (
          <button
            key={key}
            aria-current={selected === key ? "page" : undefined}
            className={cn(
              "flex items-center gap-1.5 border-b-2 border-transparent px-2.5 text-muted-foreground hover:bg-muted",
              selected === key &&
                "border-[#256bb3] font-semibold text-[#256bb3] dark:text-sky-400",
            )}
            disabled={repo.busy}
            onClick={() => repo.go(key)}
          >
            {label}
            {key === "pulls" && count > 0 && (
              <span
                aria-hidden
                className="rounded-full bg-muted px-1.5 text-[10px] font-bold"
              >
                {count}
              </span>
            )}
          </button>
        ))}
      </nav>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {children}
        {page !== "code" && (
          <button
            title="현재 화면 링크 복사"
            className="ide-icon"
            onClick={() =>
              void navigator.clipboard.writeText(location.href).then(
                () => toast.success("링크를 복사했습니다."),
                () => toast.error("링크를 복사할 수 없습니다."),
              )
            }
          >
            <Copy size={14} />
          </button>
        )}
        <button
          title="저장소 새로고침"
          className="ide-icon"
          disabled={repo.busy || repo.workspace.isRefreshing}
          onClick={() => void repo.reload()}
        >
          <RefreshCw
            size={13}
            className={repo.workspace.isRefreshing ? "animate-spin" : ""}
          />
        </button>
      </div>
    </header>
  );
}
export function BranchMenu({
  repo,
  disabled = false,
}: {
  repo: ReviewWorkspace;
  disabled?: boolean;
}) {
  const { branch, data } = repo;
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const options = [
    { id: "", name: "main", status: "open" },
    ...(data?.branches ?? []),
  ].filter((b) => b.name.toLowerCase().includes(query.toLowerCase()));
  function choose(id: string) {
    setOpen(false);
    if (repo.page === "checks") repo.go("checks", { branchId: id });
    else repo.editBranch(id);
  }
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <button
          className="ide-action max-w-[220px] font-medium"
          disabled={disabled || repo.busy}
          title="브랜치 전환"
          aria-expanded={open}
        >
          <GitBranch size={14} />
          <span className="truncate">
            {branch?.name ?? (repo.branchId ? "불러오는 중" : "main")}
          </span>
          {repo.pinned && <code>{shortId(repo.pinned)}</code>}
          <ChevronDown size={12} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="flex max-h-[60vh] w-[min(320px,92vw)] flex-col overflow-hidden rounded-sm p-0 text-xs"
        aria-label="브랜치 전환"
      >
        <label className="flex items-center gap-2 border-b p-2">
          <Search size={14} />
          <input
            className="min-w-0 flex-1 outline-none"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="브랜치 찾기…"
            onKeyDown={(e) => {
              if (e.key === "Enter" && options.length) choose(options[0].id);
            }}
          />
        </label>
        <div className="min-h-0 overflow-y-auto p-1">
          {options.map((b) => (
            <button
              key={b.id}
              className="flex w-full items-center gap-2 px-2 py-1.5 text-left hover:bg-muted"
              onClick={() => choose(b.id)}
            >
              {b.id === repo.branchId ? (
                <Check size={14} />
              ) : (
                <GitBranch size={14} />
              )}
              <span className="truncate">{b.name}</span>
              {b.status !== "open" && (
                <span className="text-muted-foreground">
                  {b.status === "merged" ? "병합됨" : "보관됨"}
                </span>
              )}
            </button>
          ))}
          {!options.length && (
            <div className="p-3 text-muted-foreground">
              일치하는 브랜치가 없습니다.
            </div>
          )}
        </div>
        {data?.canEdit && (
          <button
            className="flex items-center gap-2 border-t p-2 text-left text-blue-700 hover:bg-muted dark:text-sky-300"
            onClick={() => {
              setOpen(false);
              repo.prompt({
                kind: "branch",
                source: repo.pinned ? undefined : branch,
              });
            }}
          >
            <Plus size={14} />새 브랜치
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}
export function CheckMark({ check }: { check?: CodeCheck | null }) {
  if (!check) return <span className="text-muted-foreground">검사 전</span>;
  const passed = check.status === "passed";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap",
        passed
          ? "text-emerald-700 dark:text-emerald-400"
          : "text-red-700 dark:text-red-400",
      )}
    >
      {passed ? <CircleCheck size={14} /> : <CircleX size={14} />}
      {passed ? "통과" : "실패"}
    </span>
  );
}
export function PullStatus({ pull }: { pull: CodePull }) {
  const labels = {
    open: "열림",
    changes_requested: "수정 요청됨",
    approved: "승인됨",
    merged: "병합됨",
    closed: "닫힘",
  };
  const Icon =
    pull.status === "merged"
      ? GitMerge
      : pull.status === "closed"
        ? GitPullRequestClosed
        : GitPullRequest;
  return (
    <span className={"cr-state cr-" + pull.status}>
      <Icon size={13} />
      {labels[pull.status]}
    </span>
  );
}
export function BranchActions({
  repo,
  b,
}: {
  repo: ReviewWorkspace;
  b: Listed;
}) {
  const mine = b.owner === repo.data?.actor && repo.data?.canEdit;
  const pull =
    repo.data?.pullRequests.find((p) => p.branchId === b.id && isOpen(p)) ??
    repo.data?.pullRequests.find((p) => p.branchId === b.id);
  return (
    <div className="flex items-center gap-2">
      {pull && (
        <button onClick={() => repo.showPull(pull)} title={pull.title}>
          <PullStatus pull={pull} />
        </button>
      )}
      {mine && b.status === "open" && (!pull || !isOpen(pull)) && (
        <button
          className="cr-btn"
          onClick={() => repo.prompt({ kind: "propose", branch: b })}
        >
          <GitPullRequest size={13} />
          검토 요청
        </button>
      )}
      {mine && (
        <div className="ml-auto flex gap-1">
          {b.status === "open" && <BranchSync repo={repo} branch={b} />}
          <button
            title={b.name + " 태그 만들기"}
            className="ide-icon"
            onClick={() => repo.prompt({ kind: "tag", branch: b })}
          >
            <Tag size={14} />
          </button>
          {b.status === "open" && (
            <button
              title={b.name + " 보관"}
              className="ide-icon"
              disabled={!!pull && isOpen(pull)}
              onClick={() => repo.prompt({ kind: "archive", branch: b })}
            >
              <Archive size={14} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
