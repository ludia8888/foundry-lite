import { useEffect, useState } from "react";
import { Bot, CircleHelp, Plus, RefreshCcw, Search } from "lucide-react";
import { Link } from "react-router";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useScreenQuery } from "@/lib/use-screen-query";
import {
  Busy,
  FileHeader,
  IconButton,
  Issue,
  fileUrl,
  timeLabel,
} from "./common";
import { FileDialog, Favorite } from "./FileDialog";

const views = ["Recents", "Created by me", "Favorites", "All"] as const;
type View = (typeof views)[number];

function useRecentBots(id?: string) {
  const { tenantId, userId } = useFoundryLiteClient().requestContext;
  const key = [
    "studio.recent.chatbots",
    encodeURIComponent(tenantId ?? ""),
    encodeURIComponent(userId ?? ""),
  ].join(":");
  const [ids] = useState<string[]>(() => {
    try {
      const data: unknown = JSON.parse(sessionStorage.getItem(key) ?? "[]");
      return Array.isArray(data)
        ? data
            .filter((item): item is string => typeof item === "string")
            .slice(0, 30)
        : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    if (!id || !tenantId || !userId) return;
    try {
      sessionStorage.setItem(
        key,
        JSON.stringify([id, ...ids.filter((i) => i !== id)].slice(0, 30)),
      );
    } catch {
      /* The file is still usable without browser history. */
    }
  }, [key, ids, id, tenantId, userId]);
  return ids;
}
export function useVisitedChatbot(id: string) {
  useRecentBots(id);
}

export function ChatbotHome() {
  const client = useFoundryLiteClient();
  const files = useScreenQuery(["studio-files", client.requestContext], () =>
    client.aip.studio.list(),
  );
  const projects = useScreenQuery(
    ["studio-projects", client.requestContext],
    () => client.resources.projects.list(),
  );
  const recents = useRecentBots();
  const [filter, select] = useState<View>(recents.length ? "Recents" : "All");
  const [query, search] = useState("");
  const [create, open] = useState(false);
  const projectName = (id: string) =>
    projects.data?.find((p) => p.id === id)?.displayName ?? "–";
  const bots = (files.data?.items ?? []).filter(
    (f) =>
      f.resourceType === "aip_draft" && f.metadata.studioKind === "chatbot",
  );
  const visible = bots
    .filter((f) => {
      if (filter === "Recents" && !recents.includes(f.id)) return false;
      if (
        filter === "Created by me" &&
        f.metadata.creator !== client.requestContext.userId
      )
        return false;
      if (filter === "Favorites" && !f.isFavorite) return false;
      return [f.displayName, projectName(f.projectId), f.metadata.creator]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase().trim());
    })
    .sort((a, b) =>
      filter === "Recents"
        ? recents.indexOf(a.id) - recents.indexOf(b.id)
        : b.updatedAt.localeCompare(a.updatedAt),
    );
  return (
    <div className="bot-home">
      <FileHeader
        mode="chatbot"
        actions={
          <>
            <IconButton
              label="Refresh files"
              icon={RefreshCcw}
              onClick={() => {
                void files.reload();
                void projects.reload();
              }}
            />
            <button
              className="aip-btn bot-new"
              aria-label="New AIP Chatbot"
              onClick={() => open(true)}
            >
              <Plus size={16} />
              <span>New AIP Chatbot</span>
            </button>
            <a
              className="aip-btn"
              href="https://www.palantir.com/docs/foundry/chatbot-studio/getting-started/"
              target="_blank"
              rel="noreferrer"
              aria-label="Help"
            >
              <span>Help</span>
              <CircleHelp size={15} />
            </a>
          </>
        }
      >
        <label className="aip-search">
          <Search size={15} />
          <input
            aria-label="Search chatbots"
            type="search"
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder="Search chatbots…"
          />
        </label>
      </FileHeader>
      <section>
        <h1>AIP Chatbot Studio</h1>
        <p>
          업무 데이터와 도구를 연결해 챗봇을 만들고 대화를 시험하거나 공개된
          버전의 사용 현황을 확인하세요.
        </p>
      </section>
      <main>
        <div className="aip-row wrap" role="group" aria-label="View chatbots">
          View{" "}
          {views.map((view) => (
            <button
              key={view}
              aria-pressed={filter === view}
              onClick={() => select(view)}
            >
              {view}
            </button>
          ))}
        </div>
        <Issue
          error={files.error || projects.error}
          onRetry={async () => {
            await Promise.all([files.reload(), projects.reload()]);
          }}
        />
        {files.isLoading ? (
          <Busy />
        ) : (
          <div className="aip-table-scroll">
            <table className="aip-table">
              <thead>
                <tr>
                  <th>Resource</th>
                  <th>Created by</th>
                  <th>Last modified</th>
                  <th aria-label="Favorites" />
                </tr>
              </thead>
              <tbody>
                {visible.map((f) => (
                  <tr key={f.id}>
                    <td>
                      <Link to={fileUrl(f)}>
                        <Bot size={16} />
                        <span>
                          {f.displayName}
                          <small>{projectName(f.projectId)}</small>
                        </span>
                      </Link>
                    </td>
                    <td>{String(f.metadata.creator ?? "–")}</td>
                    <td>{timeLabel(f.updatedAt)}</td>
                    <td>
                      <Favorite item={f} after={files.reload} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!visible.length && (
              <p className="aip-empty">
                {!bots.length
                  ? "New AIP Chatbot으로 첫 챗봇을 만들어 보세요."
                  : filter === "Recents"
                    ? "이 탭에서 최근에 연 챗봇이 없습니다."
                    : "조건에 맞는 챗봇이 없습니다."}
              </p>
            )}
          </div>
        )}
      </main>
      {create && <FileDialog kind="chatbot" close={() => open(false)} />}
    </div>
  );
}
