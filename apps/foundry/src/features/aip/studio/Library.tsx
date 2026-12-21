import { useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  Bot,
  FilePlus2,
  MessagesSquare,
  PanelsTopLeft,
  RefreshCcw,
  Search,
  Star,
} from "lucide-react";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { Link } from "react-router";
import { builderHome, chatbotHome } from "@/lib/aip-paths";
import { useScreenQuery } from "@/lib/use-screen-query";
import {
  Busy,
  FileHeader,
  IconButton,
  Issue,
  fileUrl,
  modes,
  timeLabel,
  type StudioMode,
} from "./common";
import { FileDialog, Favorite } from "./FileDialog";

export function Library({ mode }: { mode: StudioMode }) {
  const client = useFoundryLiteClient();
  const { data, error, isLoading, reload } = useScreenQuery(
    ["studio-files", client.requestContext],
    () => client.aip.studio.list(),
  );
  const projects = useScreenQuery(
    ["studio-projects", client.requestContext],
    () => client.resources.projects.list(),
  );
  const [filter, setFilter] = useState("");
  const [favorites, onlyFavorites] = useState(false);
  const [create, setCreate] = useState(false);
  const [sort, setSort] = useState("modified");
  const isManager = mode === "manager";
  const { name, noun } = modes[mode];
  const Icon =
    mode === "agent"
      ? Bot
      : mode === "chatbot"
        ? MessagesSquare
        : PanelsTopLeft;
  const items = (data?.items ?? []).filter((f) =>
    isManager
      ? f.resourceType === "aip_publication" &&
        (f.metadata.studioKind === "agent" ||
          f.metadata.studioKind === "chatbot")
      : f.resourceType === "aip_draft" && f.metadata.studioKind === mode,
  );
  const projectName = (project: string) =>
    projects.data?.find((p) => p.id === project)?.displayName ?? "–";
  const visible = items
    .filter(
      (f) =>
        (!favorites || f.isFavorite) &&
        [f.displayName, f.sourceRef, projectName(f.projectId)]
          .join(" ")
          .toLowerCase()
          .includes(filter.trim().toLowerCase()),
    )
    .sort((a, b) =>
      sort === "name"
        ? a.displayName.localeCompare(b.displayName)
        : b.updatedAt.localeCompare(a.updatedAt),
    );
  return (
    <>
      <FileHeader
        mode={mode}
        actions={
          <IconButton
            label="Refresh files"
            icon={RefreshCcw}
            onClick={() => {
              void reload();
              void projects.reload();
            }}
          />
        }
      />
      <main className="aip-library">
        <div className="aip-row">
          <span className="aip-glyph">
            <Icon size={25} />
          </span>
          <div>
            <h1>{name}</h1>
            <p>
              {isManager
                ? "공개된 에이전트를 실행하고 내 대화와 도구 사용 기록을 확인합니다."
                : mode === "agent"
                  ? "업무에 필요한 입력과 데이터, 사용할 도구를 정하고 직접 시험합니다."
                  : "질문에 답할 자료와 지침을 고르고 대화를 시험합니다."}
            </p>
          </div>
        </div>
        <div className="aip-create-row">
          {isManager ? (
            <>
              <Link to={builderHome}>
                <Bot size={24} />
                <span>
                  <strong>Agent Builder</strong>
                  <small>에이전트 편집본 열기</small>
                </span>
                <ArrowRight size={17} />
              </Link>
              <Link to={chatbotHome}>
                <MessagesSquare size={24} />
                <span>
                  <strong>Chatbot Studio</strong>
                  <small>챗봇 편집본 열기</small>
                </span>
                <ArrowRight size={17} />
              </Link>
            </>
          ) : (
            <button onClick={() => setCreate(true)}>
              <FilePlus2 size={24} />
              <span>
                <strong>New {noun}</strong>
                <small>프로젝트 폴더에 새 파일 만들기</small>
              </span>
              <ArrowRight size={17} />
            </button>
          )}
        </div>
        <div className="aip-row wrap">
          <div className="aip-tabs">
            <button
              aria-pressed={!favorites}
              onClick={() => onlyFavorites(false)}
            >
              {isManager ? "Published" : "Recent"} ({items.length})
            </button>
            <button
              aria-pressed={favorites}
              onClick={() => onlyFavorites(true)}
            >
              <Star size={14} /> Favorites
            </button>
          </div>
          <label className="aip-search aip-end">
            <Search size={15} />
            <input
              type="search"
              aria-label="Search files"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="파일 또는 프로젝트 검색"
            />
          </label>
        </div>
        <Issue error={error || projects.error} onRetry={reload} />
        {isLoading ? (
          <Busy />
        ) : (
          <div className="aip-table-scroll">
            <table className="aip-table">
              <thead>
                <tr>
                  <th>
                    <button onClick={() => setSort("name")}>
                      Name {sort === "name" && <ArrowDown size={12} />}
                    </button>
                  </th>
                  <th>Project</th>
                  <th>Version</th>
                  <th>
                    <button onClick={() => setSort("modified")}>
                      Last edited{" "}
                      {sort === "modified" && <ArrowDown size={12} />}
                    </button>
                  </th>
                  <th aria-label="Favorites" />
                </tr>
              </thead>
              <tbody>
                {visible.map((f) => (
                  <tr key={f.rid}>
                    <td>
                      <Link to={fileUrl(f)}>
                        <Icon size={16} />
                        {f.displayName}
                      </Link>
                    </td>
                    <td>{projectName(f.projectId)}</td>
                    <td>
                      {isManager ? "v" : "r"}
                      {String(
                        f.metadata.publishedVersion ?? f.metadata.draftRevision,
                      )}
                    </td>
                    <td>{timeLabel(f.updatedAt)}</td>
                    <td>
                      <Favorite item={f} after={reload} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!visible.length && (
              <p className="aip-empty">
                {filter || favorites
                  ? "조건에 맞는 파일이 없습니다."
                  : isManager
                    ? "아직 공개된 에이전트가 없습니다. Agent Builder에서 Publish를 선택하세요."
                    : "새 파일을 만들면 이곳에 표시됩니다."}
              </p>
            )}
          </div>
        )}
      </main>
      {create && mode !== "manager" && (
        <FileDialog kind={mode} close={() => setCreate(false)} />
      )}
    </>
  );
}
