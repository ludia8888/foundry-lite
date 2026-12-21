import { useState } from "react";
import { Link } from "react-router";
import {
  ChartNoAxesColumn,
  Code2,
  Copy,
  RefreshCw,
  RotateCcw,
  Search,
  Lock,
} from "lucide-react";
import { logicHome } from "@/lib/aip-paths";
import { IconButton, Issue, CodeView, timeLabel } from "../studio/common";
import { HistoryRows, duration } from "./RunPanel";
import type { SideProps } from "./LogicPage";

export function HistoryPanel({ runs, select }: SideProps) {
  const [filter, choose] = useState("all");
  const [q, search] = useState("");
  const visible = runs.runs.filter(
    (r) =>
      (filter === "all" || r.status === filter) &&
      [r.id, r.version ?? r.sourceRevision, r.createdAt]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  const times = visible.flatMap((r) =>
    r.elapsedMs == null ? [] : [r.elapsedMs],
  );
  const ranked = [...times].sort((a, b) => a - b);
  const p95 = ranked[Math.ceil(ranked.length * 0.95) - 1];
  const succeeded = visible.filter(
    (row) => row.status === "completed" && row.passed !== false,
  ).length;
  const failed = visible.filter(
    (row) => row.status === "failed" || row.passed === false,
  ).length;
  const total = visible.reduce(
    (n, r) => n + (r.usage.inputTokens ?? 0) + (r.usage.outputTokens ?? 0),
    0,
  );
  return (
    <>
      <div className="lg-panel-header">
        <div className="aip-row">
          <ChartNoAxesColumn size={16} />
          <strong>Run history</strong>
          <span className="lg-flex" />
          <IconButton
            icon={RefreshCw}
            label="Refresh run history"
            onClick={runs.recent.reload}
          />
        </div>
        <p>내 실행 기록 · 최근 24시간 · 최대 100건</p>
        <div className="aip-row">
          <div className="lg-search">
            <Search size={13} />
            <input
              aria-label="Search runs"
              placeholder="ID, version or date…"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
          </div>
          <select
            className="aip-short"
            value={filter}
            aria-label="Filter by status"
            onChange={(e) => choose(e.target.value)}
          >
            <option value="all">All</option>
            <option value="completed">Completed</option>
            <option value="failed">Failed</option>
            <option value="running">Running</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
        <div
          className="lg-stats"
          aria-label="실행 통계"
          title="화면에서 필터링한 내 기록 기준입니다. 실패 건수에는 시험 결과 불일치도 포함됩니다. P95는 실행 시간의 95번째 백분위수입니다."
        >
          {[
            ["Runs", visible.length],
            ["Passed", succeeded],
            ["Failed", failed],
            [
              "Avg time",
              times.length
                ? duration(times.reduce((a, b) => a + b) / times.length)
                : "–",
            ],
            ["P95 time", duration(p95)],
            ["Tokens", total.toLocaleString()],
          ].map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
      </div>
      <Issue error={runs.recent.error} onRetry={runs.recent.reload} />
      <div className="lg-scroll">
        {visible.length ? (
          <HistoryRows rows={visible} runs={runs} select={select} />
        ) : (
          <div className="lg-empty">No runs</div>
        )}
      </div>
    </>
  );
}
export function VersionsPanel({ editor, runs, select }: SideProps) {
  const f = editor.file;
  return (
    <div className="lg-scroll">
      <div className="lg-panel-header">
        <strong>Version history</strong>
        <p>
          {f.isPublished
            ? "실행할 게시 버전을 선택하세요."
            : "예전 버전을 편집기로 불러와 내용을 검토한 후 새 버전으로 저장하세요."}
        </p>
      </div>
      {f.history.map((h) => {
        const version = h.version ?? h.revision;
        return (
          <div key={version} className="lg-part lg-stack">
            <div className="aip-row">
              <strong>
                {f.isPublished ? "Published v" : "Draft "}
                {version}
              </strong>
              {version === editor.v && <span className="lg-tag">Selected</span>}
              <span className="lg-flex" />
              <time>{timeLabel(h.createdAt)}</time>
            </div>
            <small>
              {h.author}
              {h.sourceRevision && " · Source " + h.sourceRevision}
            </small>
            {h.note && <p>{h.note}</p>}
            {version !== editor.v && (
              <button
                type="button"
                className="aip-btn"
                disabled={runs.pending || editor.saving}
                onClick={async () => {
                  runs.clear();
                  runs.setInputs({});
                  await editor.reload(version);
                  select("run");
                }}
              >
                <RotateCcw size={14} />
                {editor.editable ? "Restore to editor" : "Use version"}
              </button>
            )}
          </div>
        );
      })}
      {f.publications.length > 0 && (
        <div className="lg-part lg-stack">
          <strong>Published functions</strong>
          {f.publications.map((r) => (
            <Link
              className="aip-link"
              key={r.rid}
              to={logicHome + "/" + r.sourceRef}
            >
              {r.displayName} · v{String(r.metadata.publishedVersion)}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
export function SettingsPanel({ editor, runs }: SideProps) {
  const { file, current, editable, ref, v, definition } = editor;
  const model = editor.models.find((m) => m.alias === definition.modelAlias);
  return (
    <div className="lg-scroll">
      <div className="lg-panel-header">
        <strong>Function settings</strong>
      </div>
      <fieldset
        className="lg-part lg-stack"
        disabled={!editable || runs.pending || editor.saving}
      >
        <label>
          File name
          <input
            maxLength={128}
            value={current.name}
            onChange={(e) => editor.edit({ name: e.target.value })}
          />
        </label>
        <label>
          Description
          <textarea
            maxLength={1500}
            rows={3}
            value={current.description}
            onChange={(e) => editor.edit({ description: e.target.value })}
          />
        </label>
        <label>
          Model
          <select
            value={definition.modelAlias}
            onChange={(e) => editor.configure({ modelAlias: e.target.value })}
          >
            {!model && (
              <option value={definition.modelAlias}>{file.model.alias}</option>
            )}
            {editor.models.map((m) => (
              <option key={m.alias} value={m.alias}>
                {m.alias} · {m.model}
              </option>
            ))}
          </select>
        </label>
        {model && (
          <small>
            {model.provider} · {model.revision} · Context{" "}
            {model.contextLimit.toLocaleString()} tokens
          </small>
        )}
      </fieldset>
      <div className="lg-part lg-stack">
        <strong>Execution mode</strong>
        <span className="aip-row">
          <Lock size={14} />
          User-scoped
        </span>
        <p>
          실행하는 사람의 권한을 사용합니다. 개인 기록은 본인만 24시간 동안
          조회할 수 있습니다.
        </p>
      </div>
      <div className="lg-part lg-stack">
        <strong>Function reference</strong>
        <span className="aip-row">
          <Code2 size={14} />
          {ref} · v{v}
          <IconButton
            icon={Copy}
            label="Copy reference"
            onClick={() => void navigator.clipboard.writeText(ref)}
          />
        </span>
        {file.isPublished && (
          <>
            <strong>TypeScript SDK</strong>
            <CodeView
              value={{
                ref,
                version: v,
                inputs: definition.inputs.map((i) => i.name),
              }}
            />
            <pre className="aip-code">
              {"await client.aip.logic.execute(" +
                JSON.stringify(ref) +
                ",\n  { version: " +
                v +
                ", inputs },\n  { idempotencyKey }\n)"}
            </pre>
          </>
        )}
      </div>
    </div>
  );
}
