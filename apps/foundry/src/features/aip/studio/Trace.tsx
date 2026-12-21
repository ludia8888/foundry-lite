import { useState } from "react";
import type { AipSessionView } from "@foundry-lite/sdk";
import { Cpu, Info, Search, Timer } from "lucide-react";
import { clockTime, CodeView, Copy } from "./common";

export function ExecutionTrace({ view }: { view: AipSessionView }) {
  const spans = view.events.flatMap((e) => {
    const trace = e.data.trace;
    return !trace?.startedAt || !trace.completedAt
      ? []
      : [
          {
            from: Date.parse(trace.startedAt),
            to: Date.parse(trace.completedAt),
            trace,
            sequence: e.sequence,
            run: e.runId,
          },
        ];
  });
  if (!spans.length)
    return (
      <p className="aip-empty">이 시점까지 완료된 모델 호출이 없습니다.</p>
    );
  const start = Math.min(...spans.map((s) => s.from));
  const elapsed = Math.max(1, Math.max(...spans.map((s) => s.to)) - start);
  return (
    <div className="aip-trace">
      <div className="aip-axis">
        {[0, 0.25, 0.5, 0.75, 1].map((v) => (
          <span key={v}>{((v * elapsed) / 1000).toFixed(2)}s</span>
        ))}
      </div>
      {spans.map(({ trace, from, to, sequence, run }) => (
        <details key={sequence}>
          <summary>
            <div
              className="aip-span"
              title={trace.traceId}
              style={{
                left: (100 * (from - start)) / elapsed + "%",
                width: Math.max(0.15, ((to - from) * 100) / elapsed) + "%",
              }}
            />
            <span>
              <Timer size={14} />#{sequence} · {trace.status} · {to - from} ms
            </span>
          </summary>
          <div className="aip-pad">
            <div className="aip-row wrap">
              Trace {trace.traceId}{" "}
              {trace.traceId && <Copy text={trace.traceId} />}
            </div>
            {trace.models?.map((m, index) => (
              <div className="aip-row wrap" key={index}>
                <Cpu size={15} />
                {m.provider} · {m.latencyMs} ms · {m.inputTokens} in ·{" "}
                {m.outputTokens} out
              </div>
            ))}
            <CodeView
              value={{
                run,
                requestId: trace.requestId,
                version: trace.modelRevision,
                tools: trace.tools,
                events: trace.events,
              }}
            />
          </div>
        </details>
      ))}
    </div>
  );
}
export function SessionLogs({ view }: { view: AipSessionView }) {
  const [term, search] = useState("");
  const rows = view.events
    .flatMap((e) => {
      const items = [
        {
          at: e.createdAt,
          data: e.summary,
          type: e.type as string,
          source: view.name,
          run: e.runId,
        },
      ];
      for (const t of e.data.trace?.events ?? [])
        items.push({
          at: t.at,
          data: e.summary,
          type: t.type,
          source: view.model.alias,
          run: e.runId,
        });
      return items;
    })
    .sort((a, b) => a.at.localeCompare(b.at))
    .filter((row) =>
      JSON.stringify(row).toLowerCase().includes(term.trim().toLowerCase()),
    );
  return (
    <div className="aip-logs">
      <div className="aip-row">
        <Copy label="Copy as JSON" text={JSON.stringify(rows, null, 2)} />
        Copy as JSON
        <span className="aip-dim aip-end">
          세션 및 실행 이벤트 · {rows.length}
        </span>
      </div>
      <label className="aip-search">
        <Search size={16} />
        <input
          aria-label="Search logs"
          type="search"
          value={term}
          placeholder="Search messages and resources"
          onChange={(e) => search(e.target.value)}
        />
      </label>
      <div className="aip-table-scroll">
        <table className="aip-table">
          <thead>
            <tr>
              <th>Timestamp</th>
              <th>Message</th>
              <th>Producing resource</th>
              <th>Status</th>
              <th>Run</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                <td>
                  <span className="aip-row">
                    <Info size={13} />
                    {clockTime(row.at)}
                  </span>
                </td>
                <td>{row.type}</td>
                <td>{row.source}</td>
                <td>{row.data.status}</td>
                <td>
                  {row.run && (
                    <details>
                      <summary>{row.run.slice(-12)}</summary>
                      <CodeView value={{ id: row.run, ...row.data }} />
                    </details>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
