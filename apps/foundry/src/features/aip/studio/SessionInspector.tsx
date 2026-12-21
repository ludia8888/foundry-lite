import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import type {
  AipSessionEvent,
  AipSessionView,
  AipStudioFile,
} from "@foundry-lite/sdk";
import {
  Box,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ChevronsUp,
  CircleHelp,
  Clock,
  Cpu,
  Diamond,
  LockKeyhole,
  MessageSquare,
  RefreshCcw,
  Search,
  Wrench,
  X,
} from "lucide-react";
import { managerHome } from "@/lib/aip-paths";
import { useScreenQuery } from "@/lib/use-screen-query";
import {
  CodeView,
  Busy,
  Copy,
  IconButton,
  Issue,
  Modal,
  timeLabel,
  clockTime,
} from "./common";
import { Messages } from "./Messages";
import { ExecutionTrace, SessionLogs } from "./Trace";

export function SessionInspector({
  file,
  sessionId,
}: {
  file: AipStudioFile;
  sessionId: string;
}) {
  const client = useFoundryLiteClient();
  const ref = file.resource.sourceRef;
  const base = managerHome + "/" + ref;
  const [pin, select] = useState<number>();
  const [tab, setTab] = useState("Session");
  const [info, show] = useState(false);
  const [kind, filter] = useState("");
  const [term, search] = useState("");
  const [raw, inspect] = useState(false);
  const [collapsed, collapse] = useState(false);
  const latest = useScreenQuery(
    ["session-info", ref, sessionId, client.requestContext],
    () => client.aip.studio.session(sessionId),
  );
  const at = useScreenQuery(
    ["session-state", ref, sessionId, pin, client.requestContext],
    () => client.aip.studio.session(sessionId, pin),
    { enabled: !!pin },
  );
  const full = latest.data;
  const running = full?.session.status === "running";
  const reload = latest.reload;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => void reload(), 2500);
    return () => clearInterval(id);
  }, [running, reload]);
  if (latest.isLoading) return <Busy />;
  if (latest.error || full?.session.ref !== ref)
    return (
      <Issue
        error={latest.error ?? "이 파일의 세션이 아닙니다."}
        onRetry={reload}
      />
    );
  const snapshot = pin ? at.data : full;
  const events = full.events.filter(
    (e) =>
      (!kind || e.type === kind) &&
      (!term ||
        [e.type, e.runId, String(e.sequence)]
          .join(" ")
          .toLowerCase()
          .includes(term.toLowerCase())),
  );
  const index = events.findIndex((e) => e.sequence === pin);
  const { session } = full;
  const calls = full.events.flatMap((e) => e.data.trace?.models ?? []);
  const tokens = calls.reduce(
    (acc, c) => acc + c.inputTokens + c.outputTokens,
    0,
  );
  const ms = calls.reduce((acc, c) => acc + c.latencyMs, 0);
  const active = full.events.find((e) => e.sequence === pin);
  return (
    <div className="aip-inspector">
      <header className="aip-inspect-head">
        <Link
          className="aip-icon"
          aria-label="Back to sessions"
          to={base + "?sessions=1"}
        >
          <ChevronLeft size={18} />
        </Link>
        <div>
          <div className="aip-row wrap">
            <h2>Session · {timeLabel(session.createdAt)}</h2>
            <span className={"aip-tag " + session.status}>
              {session.status}
            </span>
            <IconButton
              icon={RefreshCcw}
              label="Refresh session"
              onClick={() => {
                void reload();
                if (pin) void at.reload();
              }}
            />
            <IconButton
              icon={CircleHelp}
              label="Session info"
              onClick={() => show(true)}
            />
          </div>
          <div className="aip-row wrap aip-meta">
            <Link to={base + "?version=" + session.version}>
              {file.name} · v{session.version}
            </Link>
            <span>Started in {session.origin}</span>
            <span>{session.creator}</span>
            <span className="aip-tag">
              <LockKeyhole size={11} />
              Private
            </span>
            <span>{tokens.toLocaleString()} total tokens</span>
            <span>
              <Cpu size={13} />
              {calls.length} model calls
            </span>
            <span>
              <Clock size={13} />
              {(ms / 1000).toFixed(2)}s model time
            </span>
          </div>
        </div>
        <Link className="aip-btn aip-end" to={base + "?chat=" + sessionId}>
          <MessageSquare size={14} />
          Open conversation
        </Link>
      </header>
      <div className="aip-inspect-body">
        <div className="aip-card">
          <div className="aip-row wrap aip-timebar">
            <select
              className="aip-short"
              aria-label="Event type"
              value={kind}
              onChange={(e) => {
                filter(e.target.value);
                select(undefined);
              }}
            >
              <option value="">Event type · All</option>
              {[...new Set(full.events.map((e) => e.type))].map((t) => (
                <option value={t} key={t}>
                  {t}
                </option>
              ))}
            </select>
            <span className="aip-interval">
              <CalendarDays size={14} />
              {clockTime(session.createdAt)} – {clockTime(session.updatedAt)}
            </span>
            <span className="aip-end">{events.length} events</span>
            <IconButton
              icon={ChevronLeft}
              label="Previous event"
              disabled={!events.length || index === 0}
              onClick={() =>
                select(
                  events[index < 0 ? events.length - 1 : index - 1].sequence,
                )
              }
            />
            <IconButton
              icon={ChevronRight}
              label="Next event"
              disabled={index >= events.length - 1}
              onClick={() => select(events[index + 1].sequence)}
            />
            <IconButton
              label="Unpin event"
              icon={X}
              disabled={!pin}
              onClick={() => select(undefined)}
            />
            <IconButton
              label="Toggle timeline"
              icon={ChevronsUp}
              className={collapsed ? "rotate-180" : ""}
              onClick={() => collapse(!collapsed)}
            />
          </div>
          {!collapsed && <Timeline events={events} pin={pin} select={select} />}
        </div>
        <div className="aip-card aip-inspect-main">
          <div className="aip-tabs">
            {["Session", "Trace", "Logs"].map((t) => (
              <button
                key={t}
                aria-pressed={tab === t}
                onClick={() => setTab(t)}
              >
                {t}
              </button>
            ))}
            {active && (
              <button className="aip-end" onClick={() => select(undefined)}>
                Through #{pin}
                <X size={12} />
              </button>
            )}
          </div>
          {tab === "Session" ? (
            <div className="aip-state-grid">
              <div className="aip-event-list">
                <h3>
                  Events{" "}
                  <small className="aip-end">
                    Showing {events.length} of {full.events.length} events
                  </small>
                </h3>
                <label className="aip-search">
                  <Search size={15} />
                  <input
                    placeholder="Search event names and types"
                    type="search"
                    aria-label="Search events"
                    value={term}
                    onChange={(e) => search(e.target.value)}
                  />
                </label>
                <div className="aip-table-scroll">
                  <table className="aip-table">
                    <thead>
                      <tr>
                        <th>Time</th>
                        <th>Type</th>
                        <th>Updates</th>
                      </tr>
                    </thead>
                    <tbody>
                      {events.map((e) => (
                        <tr
                          key={e.sequence}
                          className={pin === e.sequence ? "active" : ""}
                          onClick={() => select(e.sequence)}
                        >
                          <td>{clockTime(e.createdAt)}</td>
                          <td>
                            <button
                              aria-label={"Select event " + e.sequence}
                              onClick={() => select(e.sequence)}
                            >
                              <Diamond size={10} />
                              {e.type}
                              <ChevronRight size={12} />
                            </button>
                          </td>
                          <td>{e.summary.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <section className="aip-state">
                <h3>
                  Session view{" "}
                  <span className="aip-toggle">
                    <button aria-pressed={!raw} onClick={() => inspect(false)}>
                      Preview
                    </button>
                    <button aria-pressed={raw} onClick={() => inspect(true)}>
                      Raw
                    </button>
                  </span>
                </h3>
                {at.error && pin ? (
                  <Issue error={at.error} onRetry={at.reload} />
                ) : !snapshot ? (
                  <Busy />
                ) : raw ? (
                  <CodeView
                    value={{
                      session: snapshot.session,
                      events: snapshot.events,
                    }}
                  />
                ) : (
                  <SessionPreview view={snapshot} />
                )}
              </section>
            </div>
          ) : at.error && pin ? (
            <Issue error={at.error} onRetry={at.reload} />
          ) : !snapshot ? (
            <Busy />
          ) : tab === "Trace" ? (
            <ExecutionTrace view={snapshot} />
          ) : (
            <SessionLogs view={snapshot} />
          )}
        </div>
      </div>
      {info && (
        <Modal
          title="Session info"
          detail={sessionId}
          onClose={() => show(false)}
        >
          <div className="aip-row">
            <LockKeyhole size={15} />
            Private · {session.creator}{" "}
            <Copy label="Copy session ID" text={sessionId} />
          </div>
          <CodeView
            value={{
              model: full.model,
              inputs: full.events[0]?.data.inputs,
              variables: full.events[0]?.data.variables,
            }}
          />
        </Modal>
      )}
    </div>
  );
}

function Timeline({
  events,
  pin,
  select,
}: {
  events: AipSessionEvent[];
  pin?: number;
  select: (i: number) => void;
}) {
  return (
    <div className="aip-table-scroll">
      <table className="aip-timeline">
        <thead>
          <tr>
            <th>Time</th>
            {events.map((e) => (
              <th key={e.sequence}>{clockTime(e.createdAt)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {["Events", "Actions", "Resources"].map((label, i) => (
            <tr key={label}>
              <th>{label}</th>
              {events.map((e) => {
                const Icon = i === 0 ? Diamond : i === 1 ? Wrench : Box;
                const visible =
                  i === 0 ||
                  (i === 1 && (e.data.tool || e.type === "reviewRequested")) ||
                  (i === 2 && e.data.sources?.length);
                return (
                  <td
                    key={e.sequence}
                    className={pin === e.sequence ? "active" : ""}
                  >
                    {visible ? (
                      <button
                        title={e.type + " · " + e.sequence}
                        aria-label={label + " " + e.sequence}
                        aria-pressed={pin === e.sequence}
                        onClick={() => select(e.sequence)}
                      >
                        <Icon size={12} />
                      </button>
                    ) : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function SessionPreview({ view }: { view: AipSessionView }) {
  return (
    <div className="aip-messages">
      <details open>
        <summary>Inputs · {view.name}</summary>
        <CodeView value={view.events[0]?.data.inputs} />
      </details>
      <details>
        <summary>Pre-computed variables</summary>
        <CodeView value={view.events[0]?.data.variables} />
      </details>
      <Messages view={view} />
    </div>
  );
}
