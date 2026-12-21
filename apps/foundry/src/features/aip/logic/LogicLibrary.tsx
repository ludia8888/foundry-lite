import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import {
  ArrowUpRight,
  BookOpen,
  Files,
  FilePlus2,
  Filter,
  FolderOpen,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Waypoints,
  GitFork,
  Repeat2,
} from "lucide-react";
import { useScreenQuery } from "@/lib/use-screen-query";
import { logicHome } from "@/lib/aip-paths";
import { Busy, IconButton, Issue, timeLabel, Mark } from "../studio/common";
import { Favorite, FileDialog } from "../studio/FileDialog";
import { amountBand, summarizeOrder, totals } from "./templates";
import { AipLinks } from "../studio/AipLinks";

const templates = [
  {
    Icon: FilePlus2,
    title: "Blank function",
    hint: "입력과 출력을 직접 구성",
    starter: undefined,
  },
  {
    Icon: GitFork,
    title: "주문 금액 분류",
    hint: "조건 분기와 경계값 시험",
    starter: amountBand,
  },
  {
    Icon: Sparkles,
    title: "AI 주문 요약",
    hint: "Order 객체와 모델 연결",
    starter: summarizeOrder,
  },
  {
    Icon: Repeat2,
    title: "할인 금액 합산",
    hint: "목록을 반복하고 합계 계산",
    starter: totals,
  },
];

export function LogicLibrary() {
  const client = useFoundryLiteClient();
  const [params, navigate] = useSearchParams();
  const docs = useScreenQuery(["logic-files", client.requestContext], () =>
    client.aip.studio.list(),
  );
  const locations = useScreenQuery(
    ["logic-projects", client.requestContext],
    () => client.resources.projects.list(),
  );
  const [chosen, choose] = useState<number | null>(
    params.get("new") === "true" ? 0 : null,
  );
  const [which, changeTab] = useState("All functions");
  const [q, setQ] = useState("");
  const [onlyStars, stars] = useState(false);
  const files = (docs.data?.items ?? []).filter(
    (r) => r.metadata.studioKind === "logic",
  );
  const project = (id: string) =>
    locations.data?.find((p) => p.id === id)?.displayName ?? "–";
  const visible = files
    .filter(
      (d) =>
        (which === "All functions" ||
          (d.resourceType === "aip_publication") === (which === "Published")) &&
        (!onlyStars || d.isFavorite) &&
        [d.displayName, d.sourceRef, project(d.projectId)].some((s) =>
          s.toLowerCase().includes(q.trim().toLowerCase()),
        ),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return (
    <>
      <header className="lg-toolbar">
        <Mark />
        <strong>AIP Logic</strong>
        <span className="lg-flex" />
        <a
          className="aip-link aip-row"
          target="_blank"
          rel="noreferrer"
          href="https://www.palantir.com/docs/foundry/logic/getting-started/"
        >
          <BookOpen size={15} />
          Documentation
          <ArrowUpRight size={13} />
        </a>
      </header>
      <div className="lg-library">
        <main>
          <div className="aip-row wrap">
            <Waypoints size={30} className="lg-blue" />
            <h1>AIP Logic</h1>
            <span className="lg-flex" />
            <button className="aip-btn primary" onClick={() => choose(0)}>
              <Plus size={15} />
              New function
            </button>
          </div>
          <p>
            데이터와 모델을 블록으로 연결해 여러 업무에서 다시 쓸 수 있는 함수를
            만듭니다.
          </p>
          <div className="lg-start">
            {templates.map(({ Icon, title, hint }, i) => (
              <button key={title} onClick={() => choose(i)}>
                <Icon size={19} />
                <span>
                  <strong>{title}</strong>
                  <small>{hint}</small>
                </span>
              </button>
            ))}
          </div>
          <div className="lg-tabs aip-row wrap">
            {["All functions", "Drafts", "Published"].map((tab) => (
              <button
                key={tab}
                onClick={() => changeTab(tab)}
                aria-pressed={which === tab}
              >
                {tab}
              </button>
            ))}
            <span className="lg-flex" />
            <div className="lg-search">
              <Search size={14} />
              <input
                aria-label="Search functions"
                placeholder="Search functions…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <IconButton
              icon={Star}
              label="Favorites only"
              aria-pressed={onlyStars}
              onClick={() => stars((v) => !v)}
            />
            <IconButton
              icon={RefreshCw}
              label="Refresh functions"
              onClick={docs.reload}
            />
          </div>
          <Issue
            error={docs.error || locations.error}
            onRetry={() =>
              void Promise.all([docs.reload(), locations.reload()])
            }
          />
          {docs.isLoading ? (
            <Busy />
          ) : visible.length ? (
            <div className="lg-file-list">
              <div className="lg-file-row lg-table-head">
                <span />
                <span>Name</span>
                <span>Version</span>
                <span>Project</span>
                <span>Last modified</span>
              </div>
              {visible.map((row) => (
                <div className="lg-file-row" key={row.rid}>
                  <Favorite item={row} after={docs.reload} />
                  <Link
                    className="aip-row"
                    to={logicHome + "/" + row.sourceRef}
                  >
                    <Waypoints size={16} />
                    {row.displayName}
                  </Link>
                  <span>
                    {row.resourceType === "aip_publication" ? (
                      <span className="lg-tag">
                        Published v{String(row.metadata.publishedVersion)}
                      </span>
                    ) : (
                      <span>Draft</span>
                    )}
                  </span>
                  <Link
                    to={"/projects?rid=" + encodeURIComponent(row.rid)}
                    className="aip-row"
                  >
                    <FolderOpen size={14} />
                    {project(row.projectId)}
                  </Link>
                  <time>{timeLabel(row.updatedAt)}</time>
                </div>
              ))}
            </div>
          ) : (
            <div className="lg-empty">
              {files.length ? (
                <>
                  <Filter size={22} />
                  일치하는 파일이 없습니다.
                </>
              ) : (
                <>
                  <Files size={25} />새 함수나 예시를 선택해 시작하세요.
                </>
              )}
            </div>
          )}
          <AipLinks />
        </main>
      </div>
      {chosen !== null && (
        <FileDialog
          kind="logic"
          starter={templates[chosen]?.starter}
          close={() => {
            choose(null);
            if (params.has("new")) navigate({}, { replace: true });
          }}
        />
      )}
    </>
  );
}
