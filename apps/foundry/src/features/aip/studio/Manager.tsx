import { useState } from "react";
import type {
  AipSessionInfo,
  AipSessionView,
  AipStudioFile,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { Link, useSearchParams } from "react-router";
import {
  ArrowUpRight,
  Box,
  ChevronRight,
  LockKeyhole,
  PanelRightOpen,
  Play,
  Plus,
  RefreshCcw,
  Search,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { managerHome } from "@/lib/aip-paths";
import { useScreenQuery } from "@/lib/use-screen-query";
import {
  Busy,
  CodeView,
  Copy,
  FileHeader,
  IconButton,
  Issue,
  modes,
  timeLabel,
} from "./common";
import { Favorite } from "./FileDialog";
import { Conversation } from "./Conversation";

type Props = { file: AipStudioFile; reload: () => Promise<void> };
export function Manager({ file, reload }: Props) {
  const [params, update] = useSearchParams();
  const { studio } = useFoundryLiteClient().aip;
  const ref = file.resource.sourceRef;
  const [tab, show] = useState<"agent" | "sessions">(
    params.has("sessions") ? "sessions" : "agent",
  );
  const [panel, open] = useState(params.has("start") || params.has("chat"));
  const chatId = params.get("chat");
  const chat = useScreenQuery(
    ["manager-chat", ref, chatId],
    () => studio.session(chatId!),
    { enabled: !!chatId },
  );
  const session = chat.data?.session.ref === ref ? chat.data : undefined;
  const v = Number(params.get("version") || 0);
  const version = session?.session.version ?? (v > 0 ? v : file.version)!;
  const doc = useScreenQuery(
    ["manager-version", ref, version],
    async () => {
      const result = await studio.get(ref, { version });
      if (result.kind === "logic" || !result.isPublished)
        throw Error("게시된 에이전트 또는 챗봇을 선택하세요.");
      return result;
    },
    { enabled: version !== file.version },
  );
  const selected = version === file.version ? file : doc.data;
  const sessions = useScreenQuery(["manager-sessions", ref], () =>
    studio.sessions(ref),
  );
  function start() {
    update({ start: "1", version: String(version) });
    open(true);
  }
  function continueChat(info: AipSessionInfo) {
    update({ chat: info.id });
    open(true);
  }
  function hide() {
    open(false);
    update(
      tab === "sessions" ? { sessions: "1" } : { version: String(version) },
    );
  }
  function received(next: AipSessionView) {
    if (next.session.status !== "running") void sessions.reload();
  }
  const history = selected?.history.find((r) => r.version === version);
  const source = selected?.sourceRef
    ? modes[file.kind].path + "/" + selected.sourceRef
    : null;
  const heading = selected?.name ?? file.name;
  return (
    <>
      <FileHeader
        mode="manager"
        actions={
          <>
            <IconButton
              label="Refresh"
              icon={RefreshCcw}
              onClick={() => {
                void reload();
                void sessions.reload();
                if (version !== file.version) void doc.reload();
              }}
            />
            <button className="aip-btn primary" onClick={start}>
              <Plus size={14} />
              New session
            </button>
          </>
        }
      >
        <Link to={managerHome}>Agents</Link>
        <ChevronRight size={13} />
        <strong>{heading}</strong>
        <Favorite item={file.resource} after={reload} />
      </FileHeader>
      <div className={"aip-manager " + (panel ? "opened" : "")}>
        <main>
          <div className="aip-mast">
            <div className="aip-row">
              <span className="aip-glyph">
                <Sparkles size={21} />
              </span>
              <div>
                <h1>{heading}</h1>
                <p>{selected?.description || "설명이 없습니다."}</p>
              </div>
            </div>
            <div className="aip-tabs">
              <button
                aria-pressed={tab === "agent"}
                onClick={() => show("agent")}
              >
                Agent
              </button>
              <button
                aria-pressed={tab === "sessions"}
                onClick={() => show("sessions")}
              >
                Sessions{" "}
                {sessions.data && "(" + sessions.data.sessions.length + ")"}
              </button>
            </div>
          </div>
          <Issue
            error={doc.error || sessions.error}
            onRetry={() => void (doc.error ? doc : sessions).reload()}
          />
          {tab === "sessions" ? (
            <SessionList
              file={file}
              sessions={sessions.data?.sessions ?? []}
              resume={continueChat}
              start={start}
            />
          ) : !selected ? (
            <Busy />
          ) : (
            <div className="aip-mgr-grid">
              <aside>
                <div className="aip-card">
                  <h3>Agent information</h3>
                  <div className="aip-pad">
                    <p>Source</p>
                    {source ? (
                      <Link className="aip-source-file" to={source}>
                        <Box size={16} />
                        <span>
                          {modes[selected.kind].name}
                          <small>
                            {selected.sourceRef} · r{selected.revision}
                          </small>
                        </span>
                        <ArrowUpRight size={15} />
                      </Link>
                    ) : (
                      <p>원본 편집 권한이 필요합니다.</p>
                    )}
                  </div>
                </div>
                <div className="aip-card">
                  <h3>Metadata</h3>
                  <dl className="aip-props">
                    <dt>Last edited by</dt>
                    <dd>{history?.author ?? "–"}</dd>
                    <dt>Published</dt>
                    <dd>{timeLabel(history?.createdAt)}</dd>
                    <dt>Version</dt>
                    <dd>v{version}</dd>
                    <dt>Model</dt>
                    <dd>{selected.model.alias}</dd>
                    <dt>API name</dt>
                    <dd>
                      {ref}
                      <Copy text={ref} />
                    </dd>
                    <dt>RID</dt>
                    <dd>
                      {selected.resource.rid}
                      <Copy text={selected.resource.rid} label="Copy RID" />
                    </dd>
                  </dl>
                </div>
                <div className="aip-card">
                  <h3>Getting started</h3>
                  <div className="aip-pad">
                    <button className="aip-btn" onClick={start}>
                      <Play size={14} />
                      Run directly
                    </button>
                  </div>
                </div>
              </aside>
              <div className="aip-card">
                <h3>
                  Agent
                  <span className="aip-end" />
                  {source && (
                    <Link className="aip-quiet" to={source}>
                      Open file <ArrowUpRight size={15} />
                    </Link>
                  )}
                  <select
                    aria-label="Published version"
                    className="aip-short"
                    value={version}
                    onChange={(e) => {
                      open(false);
                      update({ version: e.target.value });
                    }}
                  >
                    {file.history.map((r) => (
                      <option key={r.version} value={r.version}>
                        v{r.version}
                      </option>
                    ))}
                  </select>
                </h3>
                <div className="aip-pad">
                  <div className="aip-card">
                    <h3>
                      <ShieldCheck size={16} />
                      Session security configuration
                    </h3>
                    <dl className="aip-props">
                      <dt>Session visibility</dt>
                      <dd>
                        <LockKeyhole size={13} /> Private
                      </dd>
                      <dt>Access scope</dt>
                      <dd>세션 생성자 · 현재 데이터 접근 권한</dd>
                    </dl>
                  </div>
                  {history?.note && <p>{history.note}</p>}
                  <div className="aip-card">
                    <h3>Agent preview</h3>
                    <CodeView value={selected.definition} />
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
        {panel && (
          <aside className="aip-preview">
            {chat.error || doc.error || (chat.data && !session) ? (
              <>
                <Issue
                  error={
                    chat.error || doc.error || "이 파일의 세션이 아닙니다."
                  }
                />
                <button className="aip-btn" onClick={hide}>
                  Close
                </button>
              </>
            ) : selected && (!chatId || session) ? (
              <Conversation
                key={chatId || version}
                file={selected}
                origin="manager"
                initial={session}
                onChange={received}
                onHide={hide}
                onReset={start}
              />
            ) : (
              <Busy />
            )}
          </aside>
        )}
      </div>
    </>
  );
}

function SessionList({
  file,
  sessions,
  resume,
  start,
}: {
  file: AipStudioFile;
  sessions: AipSessionInfo[];
  resume: (s: AipSessionInfo) => void;
  start: () => void;
}) {
  const [search, filter] = useState("");
  const [version, select] = useState("");
  const [origin, scope] = useState("");
  const items = sessions.filter(
    (s) =>
      (!version || String(s.version) === version) &&
      (!origin || s.origin === origin) &&
      s.id.includes(search.trim()),
  );
  return (
    <div className="aip-card aip-sessions">
      <div className="aip-row wrap">
        <label className="aip-search">
          <Search size={16} />
          <input
            type="search"
            aria-label="Search sessions"
            value={search}
            onChange={(e) => filter(e.target.value)}
            placeholder="Search by session ID"
          />
        </label>
        <button className="aip-btn" onClick={start}>
          <Plus size={14} />
          New session
        </button>
      </div>
      <div className="aip-row wrap">
        <span className="aip-tag">Created by · You</span>
        <select
          className="aip-short"
          aria-label="Version filter"
          value={version}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">Version · All</option>
          {file.history.map((r) => (
            <option key={r.version} value={r.version}>
              v{r.version}
            </option>
          ))}
        </select>
        <select
          className="aip-short"
          aria-label="Origin filter"
          value={origin}
          onChange={(e) => scope(e.target.value)}
        >
          <option value="">Origin · All</option>
          {[...new Set(sessions.map((s) => s.origin))].map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </div>
      <div className="aip-table-scroll">
        <table className="aip-table">
          <thead>
            <tr>
              {[
                "Session",
                "Version",
                "Visibility",
                "Created by",
                "Created at",
                "Origin",
                "Status",
                "",
              ].map((title) => (
                <th key={title}>{title}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((s) => (
              <tr key={s.id}>
                <td>
                  <Link
                    to={managerHome + "/" + s.ref + "/sessions/" + s.id}
                    title={s.id}
                  >
                    Session · {timeLabel(s.updatedAt)}
                    <small>{s.id.slice(-6)}</small>
                  </Link>
                </td>
                <td>v{s.version}</td>
                <td>
                  <span className="aip-tag">
                    <LockKeyhole size={11} />
                    Private
                  </span>
                </td>
                <td>{s.creator}</td>
                <td>{timeLabel(s.createdAt)}</td>
                <td>{s.origin}</td>
                <td>
                  <span className={"aip-tag " + s.status}>{s.status}</span>
                </td>
                <td>
                  <IconButton
                    label={"Open chat " + s.id}
                    icon={PanelRightOpen}
                    onClick={() => resume(s)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!items.length && (
        <p className="aip-empty">조건에 맞는 대화가 없습니다.</p>
      )}
    </div>
  );
}
