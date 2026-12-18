import { useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  idempotencyKey,
  normalizeFoundryLiteError,
  retryWithBackoff,
  type ProjectReferenceRequest,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { Check, Files, Link2, Search, Table2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useScreenQuery } from "@/lib/use-screen-query";
import { ErrorState } from "@/components/shared/ErrorState";
import { LoadingState } from "@/components/shared/LoadingState";
import type { ResourceRow } from "./resource-model";
import {
  canEdit,
  folderPath,
  projectHref,
  type ResourceBrowserState,
} from "./use-resource-browser";

type Target = { id: string; name: string; subtitle: string };
type Props = {
  browser: ResourceBrowserState;
  initialFolder?: string;
  source?: ResourceRow;
};

export function ReferenceButton(props: Props) {
  const [open, toggle] = useState(false);
  const source = props.source;
  const direct = source?.origin === "surface";
  if (
    source &&
    (source.isTrashed ||
      source.sourceSurface === "project_reference" ||
      (direct && source.kind !== "dataset") ||
      !props.browser.projects.some(
        (p) => canEdit(p) && p.id !== source.projectId,
      ))
  )
    return null;
  return (
    <Dialog open={open} onOpenChange={toggle}>
      <Button
        size="sm"
        variant="outline"
        className="h-7 shrink-0 gap-1 px-2 text-xs"
        onClick={() => toggle(true)}
      >
        <Link2 className="size-3.5" />
        {source
          ? direct
            ? "프로젝트에 링크 추가"
            : "다른 프로젝트에서 참조"
          : "참조 추가"}
      </Button>
      {open && <ReferenceForm {...props} close={() => toggle(false)} />}
    </Dialog>
  );
}

function ReferenceForm({
  browser,
  initialFolder,
  source,
  close,
}: Props & { close: () => void }) {
  const client = useFoundryLiteClient();
  const navigate = useNavigate();
  const projects = browser.projects.filter(
    (p) => canEdit(p) && p.id !== source?.projectId,
  );
  const [pid, chooseProject] = useState(
    source ? (projects[0]?.id ?? "") : (browser.activeProject?.id ?? ""),
  );
  const [fid, chooseFolder] = useState(initialFolder ?? "");
  const [kind, setKind] = useState<ProjectReferenceRequest["kind"]>(
    source?.origin === "catalog" ? "file" : "dataset",
  );
  const [term, search] = useState("");
  const [target, choose] = useState(source?.rid ?? "");
  const [title, rename] = useState(source?.name ?? "");
  const [error, report] = useState("");
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const datasets = useScreenQuery(
    ["references", browser.user, "datasets"],
    () => client.datasets.list(),
    { enabled: !source && kind === "dataset" },
  );
  const folders = browser.snapshot.folders.filter(
    (f) => f.projectId === pid && f.status === "active",
  );
  const candidates: Target[] =
    kind === "dataset"
      ? (datasets.data ?? []).map((d) => ({
          id: d.id,
          name: d.namespace + "." + d.name,
          subtitle: d.description ?? "데이터셋",
        }))
      : browser.allRows
          .filter(
            (r) =>
              r.projectId !== pid &&
              !r.isTrashed &&
              r.sourceSurface !== "project_reference",
          )
          .map((r) => ({
            id: r.rid,
            name: r.name,
            subtitle: [
              r.projectId && browser.roles.get(r.projectId)?.displayName,
              r.folderLabel,
            ]
              .filter(Boolean)
              .join(" / "),
          }));
  const visible = candidates.filter((c) =>
    (c.name + " " + c.subtitle)
      .toLowerCase()
      .includes(term.trim().toLowerCase()),
  );
  const valid = Boolean(
    pid &&
    target &&
    title.trim() &&
    (source || visible.some((t) => t.id === target)),
  );
  async function save() {
    if (!valid || lock.current) return;
    lock.current = true;
    setPending(true);
    report("");
    const options = {
      idempotencyKey: idempotencyKey(
        "project.reference",
        encodeURIComponent(pid),
      ),
    };
    try {
      const row = await retryWithBackoff(() =>
        client.resources.projects.addReference(
          pid,
          {
            kind,
            target,
            displayName: title.trim(),
            folderId: fid || null,
          },
          options,
        ),
      );
      await browser.query.reload();
      toast.success("프로젝트에 추가했습니다.", { position: "bottom-center" });
      close();
      navigate(projectHref(pid, row.folderId, row.rid));
    } catch (err) {
      const fault = normalizeFoundryLiteError(err);
      report(
        fault.status === 409
          ? "같은 참조가 이미 있습니다. 프로젝트의 참조와 휴지통을 확인해 주세요."
          : fault.status === 403
            ? "원본을 볼 권한과 대상 프로젝트에 쓸 권한을 모두 확인해 주세요."
            : "추가할 수 없습니다. 원본과 폴더가 아직 열리는지 확인해 주세요.",
      );
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  const input =
    "h-8 w-full min-w-0 rounded-sm border bg-white px-2 text-xs focus-visible:ring-1 focus-visible:ring-blue-500 outline-none";
  return (
    <DialogContent className="max-h-[93dvh] gap-3 overflow-y-auto sm:max-w-[34rem]">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 text-base">
          <Link2 className="size-4" />
          프로젝트에 참조 추가
        </DialogTitle>
        <DialogDescription className="text-xs">
          원본 위치와 권한은 유지됩니다. 프로젝트 멤버는 여기에 입력한 이름을 볼
          수 있습니다.
        </DialogDescription>
      </DialogHeader>
      {source ? (
        <div className="rounded border bg-slate-50 p-2 text-xs">
          원본 · {source.name}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex gap-4 border-b">
            {(["dataset", "file"] as const).map((k) => (
              <button
                type="button"
                key={k}
                aria-pressed={kind === k}
                onClick={() => {
                  setKind(k);
                  choose("");
                  rename("");
                  search("");
                  report("");
                }}
                className={cn(
                  "border-b-2 border-transparent px-1 pb-2 text-xs",
                  kind === k && "border-blue-600 font-semibold text-blue-700",
                )}
              >
                {k === "dataset" ? "데이터셋 링크" : "다른 프로젝트의 파일"}
              </button>
            ))}
          </div>
          <label className="relative block">
            <Search className="absolute left-2 top-2 size-3.5 text-slate-500" />
            <input
              className={cn(input, "pl-7")}
              placeholder="참조할 원본 검색"
              aria-label="참조할 원본 검색"
              value={term}
              onChange={(e) => {
                search(e.target.value);
                choose("");
                rename("");
              }}
            />
          </label>
          <div className="h-44 overflow-y-auto rounded-sm border">
            {kind === "dataset" && datasets.isLoading ? (
              <LoadingState rowCount={3} />
            ) : kind === "dataset" && datasets.error ? (
              <ErrorState
                error={datasets.error}
                onRetry={() => void datasets.reload()}
              />
            ) : !visible.length ? (
              <p className="p-5 text-center text-xs text-slate-500">
                참조할 수 있는 원본이 없습니다.
              </p>
            ) : (
              visible.map((t) => (
                <button
                  type="button"
                  key={t.id}
                  aria-pressed={target === t.id}
                  onClick={() => {
                    choose(t.id);
                    rename(t.name);
                    report("");
                  }}
                  className={cn(
                    "flex w-full items-center gap-2 border-b px-3 py-1.5 text-left text-xs hover:bg-slate-100",
                    t.id === target && "bg-blue-50 text-blue-800",
                  )}
                >
                  {kind === "dataset" ? (
                    <Table2 className="size-4 shrink-0 text-blue-600" />
                  ) : (
                    <Files className="size-4 shrink-0 text-indigo-600" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{t.name}</span>
                    <span className="block truncate text-[11px] text-slate-500">
                      {t.subtitle}
                    </span>
                  </span>
                  {t.id === target && (
                    <Check className="size-4 text-blue-700" />
                  )}
                </button>
              ))
            )}
          </div>
        </div>
      )}
      <div className="grid min-w-0 grid-cols-2 gap-2 text-xs">
        <label className="min-w-0 space-y-1">
          대상 프로젝트
          <select
            className={input}
            value={pid}
            disabled={pending || !source}
            onChange={(e) => {
              chooseProject(e.target.value);
              chooseFolder("");
            }}
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.displayName}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 space-y-1">
          저장할 폴더
          <select
            className={input}
            value={fid}
            disabled={pending}
            onChange={(e) => chooseFolder(e.target.value)}
          >
            <option value="">최상위</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {folderPath(f.id, folders)
                  .map((p) => p.displayName)
                  .join(" / ")}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="space-y-1 text-xs">
        표시 이름
        <input
          className={input}
          value={title}
          disabled={pending}
          onChange={(e) => rename(e.target.value)}
          maxLength={200}
          placeholder="프로젝트에서 보일 이름"
        />
      </label>
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button size="sm" variant="outline" onClick={close} disabled={pending}>
          취소
        </Button>
        <Button
          size="sm"
          disabled={pending || !valid}
          onClick={() => void save()}
        >
          {pending ? "추가 중…" : "참조 추가"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
