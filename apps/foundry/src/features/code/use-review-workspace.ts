import type {
  CodeBranch,
  CodePull,
  CodeReceipt,
  CodeReviewRequest,
  CodeWorkspace,
} from "@foundry-lite/sdk";
import {
  useFoundryLiteClient,
  useFoundryLiteQuery,
} from "@foundry-lite/sdk/react";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { isDirty, type CodeTab } from "./code-model";

export type Page =
  | "code"
  | "branches"
  | "tags"
  | "pulls"
  | "checks"
  | "review"
  | "commits"
  | "impact";
export type ReviewTab = "files" | "impact" | "pipeline";
export type Action =
  | { kind: "branch"; source?: CodeBranch }
  | {
      kind: "tag" | "propose" | "archive";
      branch: CodeBranch;
      commitId?: string;
    }
  | {
      kind: "commit";
      branch: CodeBranch;
      tab: CodeTab;
      saved: (commitId: string) => Promise<void>;
    }
  | {
      kind: "merge" | CodeReviewRequest["kind"];
      pull: CodePull;
      apiName?: string;
      line?: { apiName: string; lineNumber: number };
    };
export type CachedTabs = { tabs: CodeTab[]; selected: string };
export function shortId(id: string) {
  // SQL Studio displays the last eight characters of a dataset version.
  if (id.startsWith("dsv_")) return id.slice(-8);
  return id.split("_").at(-1)!.slice(0, 8);
}
export function isOpen(p: CodePull) {
  return !["closed", "merged"].includes(p.status);
}
export function timeLabel(at: string) {
  return new Date(at).toLocaleString("ko-KR", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}
export type Listed = CodeWorkspace["branches"][number];
export function useReviewWorkspace() {
  const client = useFoundryLiteClient();
  const [params, setParams] = useSearchParams();
  const [action, setAction] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const locked = useRef(false);
  const retryKey = useRef<{ signature: string; id: string } | null>(null);
  const cache = useRef(new Map<string, CachedTabs>());
  useEffect(() => {
    const openTabs = cache.current;
    function warn(event: BeforeUnloadEvent) {
      if (![...openTabs.values()].some((item) => item.tabs.some(isDirty)))
        return;
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  function refreshMain() {
    const key = JSON.stringify(["", ""]);
    const main = cache.current.get(key);
    if (!main) return;
    const drafts = main.tabs.filter((t) => !t.file || isDirty(t));
    if (!drafts.length) cache.current.delete(key);
    else cache.current.set(key, { tabs: drafts, selected: main.selected });
  }
  const view = params.get("view");
  const page: Page =
    view === "branches" ||
    view === "tags" ||
    view === "pulls" ||
    view === "checks" ||
    view === "review" ||
    view === "impact" ||
    view === "commits"
      ? view
      : "code";
  const branchId = params.get("branchId") || "";
  const pinned = branchId ? params.get("commitId") || "" : "";
  const pullId = page === "review" ? params.get("pullId") || "" : "";
  const tab = params.get("tab");
  const reviewTab: ReviewTab =
    tab === "pipeline" || tab === "impact"
      ? tab
      : page === "impact"
        ? "impact"
        : "files";
  const buildId = params.get("buildId") || "";
  const scope = JSON.stringify([branchId, pinned]);
  const workspace = useFoundryLiteQuery(["code", "workspace"], () =>
    client.code.workspace(),
  );
  const branchQuery = useFoundryLiteQuery(
    ["code", "branch", branchId, pinned],
    () => client.code.getBranch(branchId, pinned || undefined),
    { enabled: !!branchId },
  );
  const pullQuery = useFoundryLiteQuery(
    ["code", "pull", pullId],
    () => client.code.getPullRequest(pullId),
    { enabled: !!pullId },
  );
  const data = workspace.data;
  const loaded = branchQuery.data;
  const details =
    branchId &&
    loaded?.branch.id === branchId &&
    (!pinned
      ? loaded.commit.id === loaded.branch.commitId
      : loaded.commit.id === pinned)
      ? loaded
      : null;
  const pull =
    pullQuery.data?.pullRequest.id === pullId ? pullQuery.data : null;
  const branch = details?.branch;
  const currentPull = data?.pullRequests.find(
    (p) => p.branchId === branchId && isOpen(p),
  );
  const canEdit = branchId
    ? !!details?.canEdit && !pinned && !branchQuery.error
    : !!data?.canEdit;
  function go(
    view: Page,
    target?: {
      branchId: string;
      commitId?: string;
      file?: string;
      pullId?: string;
      tab?: ReviewTab;
      buildId?: string;
    },
  ) {
    const next = target ? new URLSearchParams() : new URLSearchParams(params);
    next.delete("pullId");
    next.delete("tab");
    next.delete("buildId");
    if (target) {
      for (const [k, v] of Object.entries(target)) if (v) next.set(k, v);
    }
    if (view === "code") next.delete("view");
    else next.set("view", view);
    setAction(null);
    setError(null);
    setParams(next);
  }
  function viewReview(tab: ReviewTab, selected = buildId) {
    if (pull)
      go("review", {
        branchId: pull.branch.id,
        pullId: pull.pullRequest.id,
        tab,
        buildId: selected,
      });
    else if (branchId)
      go("impact", { branchId, commitId: pinned, tab, buildId: selected });
  }
  function openBuild(branch: CodeBranch, buildId?: string, commitId?: string) {
    if (
      currentPull?.branchId === branch.id &&
      (!commitId || currentPull.commitId === commitId)
    )
      go("review", {
        branchId: branch.id,
        pullId: currentPull.id,
        tab: "impact",
        buildId,
      });
    else go("impact", { branchId: branch.id, commitId, buildId });
  }
  function showPull(p: CodePull) {
    go("review", { branchId: p.branchId, pullId: p.id });
  }
  function editBranch(id: string, file?: string, commitId?: string) {
    go("code", { branchId: id, commitId, file });
  }
  function prompt(next: Action | null) {
    if (locked.current) return;
    setAction(next);
    setError(null);
    retryKey.current = null;
  }
  async function reload() {
    await Promise.all([
      workspace.reload(),
      branchId && branchQuery.reload(),
      pullId && pullQuery.reload(),
    ]);
  }
  async function execute(
    signature: string,
    mutate: (opts: { idempotencyKey: string }) => Promise<CodeReceipt>,
    onSaved?: (receipt: CodeReceipt) => void | Promise<void>,
  ) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError(null);
    if (retryKey.current?.signature !== signature)
      retryKey.current = { signature, id: crypto.randomUUID() };
    try {
      const receipt = await mutate({ idempotencyKey: retryKey.current.id });
      retryKey.current = null;
      await reload();
      setAction(null);
      await onSaved?.(receipt);
    } catch (error) {
      setError(error);
    } finally {
      setBusy(false);
      locked.current = false;
    }
  }
  function check(chosen: CodeBranch) {
    const head = { expectedCommit: chosen.commitId };
    void execute(
      "check:" + chosen.commitId,
      (opts) => client.code.check(chosen.id, head, opts),
      (receipt) => {
        if (receipt.status === "passed") toast.success("검사를 통과했습니다.");
        else toast.error("검사에 실패했습니다. 파일별 결과를 확인하세요.");
        if (page !== "review" && page !== "checks")
          go("checks", { branchId: chosen.id });
      },
    );
  }
  return {
    client,
    workspace,
    data,
    branchQuery,
    pullQuery,
    details,
    branch,
    branchId,
    currentPull,
    canEdit,
    pinned,
    pull,
    pullId,
    page,
    reviewTab,
    viewReview,
    buildId,
    openBuild,
    scope,
    cache,
    go,
    showPull,
    editBranch,
    reload,
    action,
    prompt,
    execute,
    check,
    busy,
    error,
    refreshMain,
    clearError: () => setError(null),
  };
}
export type ReviewWorkspace = ReturnType<typeof useReviewWorkspace>;
