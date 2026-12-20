import { useState } from "react";
import {
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  Plus,
  Search,
  Tag,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  isOpen,
  shortId,
  timeLabel,
  type Listed,
} from "../use-review-workspace";
import {
  BranchActions,
  BranchMenu,
  CheckMark,
  PullStatus,
  type RepoProps,
} from "./RepositoryNavigation";

function Filter({
  q,
  change,
  label,
}: {
  q: string;
  change: (q: string) => void;
  label: string;
}) {
  return (
    <label className="cr-input flex items-center gap-2">
      <Search size={14} className="text-muted-foreground" />
      <input
        className="min-w-16 flex-1 outline-none"
        type="search"
        placeholder={label}
        aria-label={label}
        value={q}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  );
}
function Segment({
  labels,
  selected,
  select,
}: {
  labels: string[];
  selected: number;
  select: (i: number) => void;
}) {
  return (
    <span className="cr-group">
      {labels.map((label, i) => (
        <button
          key={label}
          aria-pressed={selected === i}
          onClick={() => select(i)}
        >
          {label}
        </button>
      ))}
    </span>
  );
}
function Group({
  title,
  repo,
  rows,
}: { title: string; rows: (Listed | null)[] } & RepoProps) {
  return (
    <div className="cr-section overflow-auto">
      <table className="w-full min-w-[600px] table-fixed text-left">
        <thead>
          <tr>
            <th className="w-[45%]">{title}</th>
            <th className="w-[21%]">Checks</th>
            <th>Pull request</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b?.id ?? "main"}>
              <td>
                <div className="flex items-center gap-2">
                  <GitBranch
                    size={15}
                    className="shrink-0 text-muted-foreground"
                  />
                  <button
                    className="cr-ref"
                    title={b?.name ?? "main"}
                    onClick={() => repo.editBranch(b?.id ?? "")}
                  >
                    {b?.name ?? "main"}
                  </button>
                  <button
                    className="cr-link shrink-0"
                    onClick={() => repo.editBranch(b?.id ?? "")}
                  >
                    코드 보기
                  </button>
                  {b && (
                    <button
                      className="ide-icon"
                      title={b.name + " 커밋 이력"}
                      onClick={() => repo.go("commits", { branchId: b.id })}
                    >
                      <GitCommitHorizontal size={15} />
                    </button>
                  )}
                  {b && b.status === "archived" && (
                    <span className="shrink-0 text-muted-foreground">
                      보관됨
                    </span>
                  )}
                </div>
              </td>
              <td>
                {b ? (
                  <button
                    className="flex items-center"
                    title={b.name + " 검사 보기"}
                    onClick={() => repo.go("checks", { branchId: b.id })}
                  >
                    <CheckMark check={b.check} />
                  </button>
                ) : (
                  "—"
                )}
              </td>
              <td>{b ? <BranchActions b={b} repo={repo} /> : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Branches({ repo }: RepoProps) {
  const { data } = repo;
  const [q, setQ] = useState("");
  const tags = repo.page === "tags";
  if (!data) return null;
  const match = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase());
  const filtered = data.branches.filter((b) => match(b.name + " " + b.owner));
  const mine = filtered.filter((b) => b.owner === data.actor);
  const other = filtered.filter((b) => b.owner !== data.actor);
  const items = data.tags.filter((t) => match(t.name + " " + t.author));
  const own =
    data.branches.find(
      (b) => b.owner === data.actor && b.id === repo.branchId,
    ) ?? data.branches.find((b) => b.owner === data.actor);
  const count = tags ? items.length : filtered.length + Number(match("main"));
  return (
    <div className="cr-lists">
      <div className="cr-row">
        <h2 className="mr-auto">
          {count} {tags ? "Tags" : "Branches"}
        </h2>
        <Filter
          q={q}
          change={setQ}
          label={tags ? "태그 또는 작성자" : "브랜치 또는 작성자"}
        />
        <Segment
          labels={["Branches", "Tags"]}
          selected={Number(tags)}
          select={(i) => {
            setQ("");
            repo.go(i ? "tags" : "branches");
          }}
        />
        {data.canEdit &&
          (tags && own ? (
            <button
              className="cr-btn cr-primary"
              onClick={() => repo.prompt({ kind: "tag", branch: own })}
            >
              <Tag size={13} />새 태그
            </button>
          ) : (
            <button
              className="cr-btn cr-primary"
              onClick={() => repo.prompt({ kind: "branch" })}
            >
              <GitBranch size={14} />새 브랜치
            </button>
          ))}
      </div>
      {tags ? (
        <div className="cr-section">
          {items.map((t) => (
            <div
              key={t.id}
              className="flex flex-wrap items-center gap-3 border-b p-4 last:border-0"
            >
              <Tag size={15} />
              <button
                className="cr-ref"
                onClick={() =>
                  repo.editBranch(t.branchId, undefined, t.commitId)
                }
              >
                {t.name}
              </button>
              <button
                className="cr-link font-mono"
                onClick={() =>
                  repo.editBranch(t.branchId, undefined, t.commitId)
                }
              >
                {shortId(t.commitId)}
              </button>
              <p className="max-w-lg whitespace-pre-wrap break-all">
                {t.message}
              </p>
              <span className="ml-auto text-muted-foreground">
                {t.author} · {timeLabel(t.createdAt)}
              </span>
            </div>
          ))}
          {!items.length && (
            <p className="p-5 text-muted-foreground">
              {q
                ? "일치하는 태그가 없습니다."
                : "커밋 이력에서 보관할 버전을 선택하고 태그를 달 수 있습니다."}
            </p>
          )}
        </div>
      ) : (
        <>
          {match("main") && (
            <Group title="기본 브랜치" rows={[null]} repo={repo} />
          )}
          {!!mine.length && <Group title="내 브랜치" rows={mine} repo={repo} />}
          {!!other.length && (
            <Group title="다른 사용자의 브랜치" rows={other} repo={repo} />
          )}
          {!count && (
            <p className="p-4 text-muted-foreground">
              일치하는 브랜치가 없습니다.
            </p>
          )}
        </>
      )}
    </div>
  );
}
export function PullList({ repo }: RepoProps) {
  const [q, setQ] = useState("");
  const [closed, setClosed] = useState(0);
  const { data } = repo;
  if (!data) return null;
  const pulls = data.pullRequests.filter(
    (p) =>
      isOpen(p) !== !!closed &&
      q
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .every((part) =>
          part.startsWith("author:")
            ? p.author.toLowerCase().includes(part.slice(7))
            : (p.title + " " + p.author).toLowerCase().includes(part),
        ),
  );
  const candidates = data.branches.filter(
    (b) =>
      b.status === "open" &&
      b.owner === data.actor &&
      !data.pullRequests.some((p) => p.branchId === b.id && isOpen(p)),
  );
  const active =
    candidates.find((b) => b.id === repo.branchId) ?? candidates[0];
  return (
    <div className="cr-lists">
      <div className="cr-row">
        <h2 className="mr-auto">
          {pulls.length} {closed ? "Closed" : "Open"} pull requests
        </h2>
        <Filter q={q} change={setQ} label="제목 또는 author:작성자" />
        <Segment
          labels={["Open", "Closed"]}
          selected={closed}
          select={setClosed}
        />
        {data.canEdit && (
          <button
            className="cr-btn cr-primary"
            onClick={() =>
              active
                ? repo.prompt({ kind: "propose", branch: active })
                : repo.go("branches")
            }
          >
            <Plus size={14} />
            {active ? "새 검토 요청" : "브랜치 보기"}
          </button>
        )}
      </div>
      <div className="cr-section">
        {pulls.map((p) => (
          <button
            key={p.id}
            className="flex w-full flex-wrap items-center gap-3 border-b px-5 py-3.5 text-left last:border-0 hover:bg-muted/50"
            onClick={() => repo.showPull(p)}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <PullStatus pull={p} />
                <strong className="truncate text-[14px]">{p.title}</strong>
              </div>
              <div className="mt-1.5 flex items-center gap-2 text-muted-foreground">
                <GitPullRequest size={13} />
                <span className="cr-ref">
                  {data.branches.find((b) => b.id === p.branchId)?.name ??
                    shortId(p.branchId)}
                </span>
                →<span className="cr-ref">main</span>
              </div>
            </div>
            <div className="text-right text-muted-foreground">
              <b>{p.author}</b>
              <p>{timeLabel(p.createdAt)}</p>
            </div>
          </button>
        ))}
        {!pulls.length && (
          <p className="p-5 text-muted-foreground">
            {q
              ? "검색 결과가 없습니다."
              : closed
                ? "완료된 검토 요청이 없습니다."
                : "검토를 기다리는 변경이 없습니다."}
          </p>
        )}
      </div>
    </div>
  );
}
export function CommitList({ repo }: RepoProps) {
  const { branch, details, data } = repo;
  if (!branch || !details) return <Branches repo={repo} />;
  return (
    <div className="cr-lists">
      <div className="cr-row">
        <h2>커밋 이력</h2>
        <BranchMenu repo={repo} />
        <button
          className="cr-btn ml-auto"
          onClick={() => repo.editBranch(branch.id)}
        >
          최신 코드 열기
        </button>
      </div>
      <div className="cr-section">
        {details.commits.map((c) => (
          <div
            key={c.id}
            className={cn(
              "flex flex-wrap items-center gap-3 border-b px-4 py-3 last:border-0",
              c.id === details.commit.id && "bg-primary/5",
            )}
          >
            <GitCommitHorizontal size={17} />
            <div className="min-w-0 flex-1">
              <button
                className="text-left text-[13px] font-semibold break-all hover:underline"
                onClick={() => repo.editBranch(branch.id, undefined, c.id)}
              >
                {c.message}
              </button>
              <div className="text-muted-foreground">
                {c.author} · {timeLabel(c.createdAt)}
              </div>
            </div>
            {data?.tags
              .filter((t) => t.branchId === branch.id && t.commitId === c.id)
              .map((t) => (
                <span className="cr-ref" key={t.id}>
                  {t.name}
                </span>
              ))}
            <button
              className="cr-link font-mono"
              onClick={() => repo.editBranch(branch.id, undefined, c.id)}
            >
              {shortId(c.id)}
            </button>
            {data?.canEdit && branch.owner === data.actor && (
              <button
                className="cr-btn"
                onClick={() =>
                  repo.prompt({ kind: "tag", branch, commitId: c.id })
                }
              >
                <Tag size={13} />
                태그 만들기
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
