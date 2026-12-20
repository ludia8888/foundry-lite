import type {
  ProjectGrant,
  ProjectRole,
  ResourceProject,
  ProjectPrincipalType,
} from "@foundry-lite/sdk";
import {
  idempotencyKey,
  normalizeFoundryLiteError,
  retryWithBackoff,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { Link2, ShieldCheck, Trash2, UserPlus, Users } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { useBrowserSession } from "@/features/auth/BrowserAuthGate";
import { ErrorState } from "@/components/shared/ErrorState";
import { LoadingState } from "@/components/shared/LoadingState";
import { Button } from "@/components/ui/button";
import { useScreenQuery } from "@/lib/use-screen-query";
import { projectHref } from "./use-resource-browser";

const roles: Record<ProjectRole, string> = {
  owner: "소유자",
  editor: "편집자",
  viewer: "뷰어",
  discoverer: "목록만 보기",
};
const principalLabels: Record<ProjectPrincipalType, string> = {
  user: "사용자",
  role: "역할",
  group: "그룹 (적용 대기)",
};
function RoleOptions() {
  return (
    <>
      {Object.entries(roles).map(([role, label]) => (
        <option key={role} value={role}>
          {label}
        </option>
      ))}
    </>
  );
}

export async function copyFilesLink(path: string) {
  try {
    await navigator.clipboard.writeText(
      new URL(path, window.location.origin).href,
    );
    toast.success(
      "링크를 복사했습니다. 기존 권한이 있는 사람만 열 수 있습니다.",
    );
  } catch {
    toast.error("클립보드 사용을 허용해 주세요.");
  }
}
export function PermissionPanel({
  project,
  onChanged,
}: {
  project: ResourceProject | null;
  onChanged?: () => void;
}) {
  const { context } = useBrowserSession();
  const client = useFoundryLiteClient();
  const owner = project?.role === "owner";
  const query = useScreenQuery(
    ["files", "grants", context.tenantId, context.userId, project?.id],
    () => client.resources.projects.listGrants(project!.id),
    { enabled: owner },
  );
  const [kind, setKind] = useState<ProjectPrincipalType>("user");
  const [principal, setPrincipal] = useState("");
  const [nextRole, change] = useState<ProjectRole>("viewer");
  const [pending, setPending] = useState(false);
  const [remove, confirm] = useState<ProjectGrant | null>(null);
  const lock = useRef(false);
  const list = query.data ?? [];
  if (!project)
    return (
      <p className="text-xs text-muted-foreground">
        이 항목의 권한은 원래 앱에서 관리합니다.
      </p>
    );
  const pid = project.id;
  async function update(
    principalType: ProjectPrincipalType,
    id: string,
    role: ProjectRole | null,
  ) {
    if (!owner || lock.current || !id.trim()) return;
    lock.current = true;
    setPending(true);
    const opts = { idempotencyKey: idempotencyKey("projects.members", pid) };
    try {
      await retryWithBackoff(() =>
        role
          ? client.resources.projects.upsertGrant(
              pid,
              principalType,
              id.trim(),
              { role },
              opts,
            )
          : client.resources.projects.revokeGrant(
              pid,
              principalType,
              id.trim(),
              opts,
            ),
      );
      setPrincipal("");
      confirm(null);
      await query.reload();
      onChanged?.();
      toast.success(
        role
          ? "프로젝트 권한을 저장했습니다."
          : "프로젝트에서 해당 권한을 회수했습니다.",
      );
    } catch (caught) {
      const error = normalizeFoundryLiteError(caught);
      toast.error(
        error.status === 409
          ? "프로젝트에는 최소 한 명의 소유자가 필요합니다."
          : error.message,
        { description: error.requestId ?? undefined },
      );
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  return (
    <section className="space-y-3 text-xs">
      <div className="flex items-center gap-1.5">
        <ShieldCheck className="size-4 text-blue-600" />
        <h3 className="min-w-0 flex-1 truncate font-semibold">
          {project.displayName}
        </h3>
        <span className="rounded-sm bg-slate-100 px-1.5 py-1 text-[11px]">
          내 권한 · {project.role ? roles[project.role] : "없음"}
        </span>
      </div>
      <p className="leading-relaxed text-muted-foreground">
        이 프로젝트의 폴더와 파일에 공통으로 적용됩니다. 원본 데이터는 각 앱의
        열람 권한도 필요합니다.
      </p>
      <Button
        size="sm"
        variant="outline"
        className="h-7 gap-1.5 text-xs"
        onClick={() => void copyFilesLink(projectHref(pid))}
      >
        <Link2 className="size-3.5" />
        프로젝트 링크 복사
      </Button>
      {owner ? (
        <>
          <form
            className="space-y-2 rounded-sm border bg-slate-50 p-2"
            onSubmit={(e) => {
              e.preventDefault();
              void update(kind, principal, nextRole);
            }}
          >
            <label className="flex items-center gap-1.5 font-semibold">
              <UserPlus className="size-3.5" />
              액세스 권한 부여
            </label>
            <div className="flex gap-1">
              <select
                className="h-7 rounded-sm border bg-white px-1"
                aria-label="공유 대상 유형"
                value={kind}
                onChange={(e) =>
                  setKind(e.target.value as ProjectPrincipalType)
                }
              >
                <option value="user">사용자</option>
                <option value="role">역할</option>
              </select>
              <input
                className="h-7 min-w-0 flex-1 rounded-sm border bg-white px-2"
                maxLength={200}
                value={principal}
                required
                aria-label="공유 대상 ID"
                placeholder={kind === "user" ? "사용자 ID" : "역할 이름"}
                onChange={(e) => setPrincipal(e.target.value)}
              />
            </div>
            <div className="flex gap-1.5">
              <select
                aria-label="부여할 권한"
                className="min-w-0 flex-1 rounded-sm border bg-white px-2"
                value={nextRole}
                onChange={(e) => change(e.target.value as ProjectRole)}
              >
                <RoleOptions />
              </select>
              <Button
                type="submit"
                size="sm"
                className="h-7 text-xs"
                disabled={
                  pending || !principal.trim() || principal.includes("/")
                }
              >
                권한 부여
              </Button>
            </div>
            {kind === "role" && (
              <p className="text-[11px] text-amber-800">
                이 역할을 가진 모든 사용자에게 적용됩니다.
              </p>
            )}
          </form>
          <div className="flex items-center gap-1.5 font-semibold">
            <Users className="size-3.5" />
            프로젝트 멤버 ({list.length})
          </div>
          {query.isLoading ? (
            <LoadingState rowCount={2} />
          ) : query.error ? (
            <ErrorState
              error={query.error}
              onRetry={() => void query.reload()}
            />
          ) : null}
          <div className="divide-y">
            {list.map((g) => {
              const self =
                g.principalType === "user" && g.principalId === context.userId;
              const last =
                g.role === "owner" &&
                list.filter(
                  (member) =>
                    member.role === "owner" && member.principalType !== "group",
                ).length <= 1;
              return (
                <div key={g.id} className="py-2">
                  <div className="flex items-center gap-1.5">
                    <div className="min-w-0 flex-1">
                      <p title={g.principalId} className="truncate font-medium">
                        {g.principalId}
                        {self ? " (나)" : ""}
                      </p>
                      <span className="text-[10px] text-muted-foreground">
                        {principalLabels[g.principalType]}
                      </span>
                    </div>
                    <select
                      className="min-w-0 rounded-sm border px-1 py-1 text-[11px]"
                      aria-label={g.principalId + "의 프로젝트 권한"}
                      disabled={
                        pending || self || last || g.principalType === "group"
                      }
                      value={g.role}
                      onChange={(e) =>
                        void update(
                          g.principalType,
                          g.principalId,
                          e.target.value as ProjectRole,
                        )
                      }
                    >
                      <RoleOptions />
                    </select>
                    <button
                      type="button"
                      aria-label={g.principalId + " 권한 회수"}
                      className="rounded-sm p-1 text-muted-foreground hover:text-red-700 disabled:opacity-35"
                      disabled={pending || self || last}
                      onClick={() => confirm(g)}
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                  {remove?.id === g.id && (
                    <div className="mt-2 space-y-2 rounded-sm bg-amber-50 p-2">
                      <p className="break-all">
                        {g.principalId}의 직접 권한을 회수할까요? 다른 역할을
                        통한 접근은 유지됩니다.
                      </p>
                      <Button
                        size="sm"
                        variant="destructive"
                        className="h-6 text-xs"
                        disabled={pending}
                        onClick={() =>
                          void update(g.principalType, g.principalId, null)
                        }
                      >
                        회수 확인
                      </Button>{" "}
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-6 text-xs"
                        disabled={pending}
                        onClick={() => confirm(null)}
                      >
                        취소
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <p className="rounded-sm border p-2 text-muted-foreground">
          전체 멤버 목록 조회와 권한 변경은 프로젝트 소유자가 할 수 있습니다.
        </p>
      )}
    </section>
  );
}
