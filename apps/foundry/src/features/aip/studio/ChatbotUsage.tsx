import { useState } from "react";
import { Link } from "react-router";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import type { AipStudioMonitoring, AipStudioUsage } from "@foundry-lite/sdk";
import {
  ArrowUpRight,
  ChartColumn,
  RefreshCcw,
  ThumbsDown,
  ThumbsUp,
  Users,
} from "lucide-react";
import { useScreenQuery } from "@/lib/use-screen-query";
import type { Editor } from "./use-draft";
import { Busy, IconButton, Issue, fileUrl } from "./common";

function percent(n: number, total: number) {
  return total === 0 ? "—" : ((100 * n) / total).toFixed(1) + "%";
}
const channel: Record<string, string> = {
  preview: "Studio preview",
  manager: "Agent Manager",
  workshop: "Workshop applications",
  threads: "AIP Threads",
  assist: "AIP Assist",
  evals: "AIP Evals",
};

export function ChatbotUsage({
  editor,
  mode,
}: {
  editor: Editor;
  mode: "Monitoring" | "Usage";
}) {
  const { file, ref } = editor;
  const [active, pick] = useState(file.publications[0]?.sourceRef ?? ref);
  const [days, period] = useState(7);
  const client = useFoundryLiteClient();
  const { data, error, isLoading, reload, isRefreshing } = useScreenQuery(
    ["studio-monitoring", client.requestContext, active, days],
    () => client.aip.studio.monitoring(active, days),
  );
  const targets = file.publications.filter((r) => r.sourceRef === active);
  const draft = active === ref;
  return (
    <>
      {mode === "Usage" && (
        <div className="bot-group">
          <strong>Published chatbots</strong>
          {file.publications.length === 0 ? (
            <p>저장한 챗봇을 공개하면 사용처를 확인할 수 있습니다.</p>
          ) : (
            file.publications.map((r) => (
              <Link className="bot-wide" key={r.id} to={fileUrl(r)}>
                {r.displayName} · v{Number(r.metadata.publishedVersion)}
                <ArrowUpRight className="aip-end" size={14} />
              </Link>
            ))
          )}
        </div>
      )}
      <div className="bot-group">
        <div className="aip-row">
          <strong>Sessions</strong>
          <span className="aip-end" />
          <IconButton
            icon={RefreshCcw}
            label="Refresh metrics"
            onClick={() => void reload()}
            disabled={isRefreshing}
          />
        </div>
        <select
          aria-label="Metric scope"
          value={active}
          onChange={(e) => pick(e.target.value)}
        >
          <option value={ref}>Studio previews</option>
          {file.publications.map((r) => (
            <option key={r.id} value={r.sourceRef}>
              {r.displayName}
            </option>
          ))}
        </select>
        <div className="aip-row">
          <div className="aip-toggle">
            {[7, 30, 90].map((n) => (
              <button
                key={n}
                aria-pressed={days === n}
                onClick={() => period(n)}
              >
                {n}d
              </button>
            ))}
          </div>
          <span className="aip-end aip-dim">UTC</span>
        </div>
        <p>
          {draft
            ? "편집자가 시작한 미리보기만 집계합니다."
            : (targets[0]?.displayName ?? "") +
              " 공개본에서 시작한 대화를 집계합니다."}
        </p>
        {data && (
          <small>
            {data.from} – {data.through}
          </small>
        )}
        {data?.isTruncated && (
          <p className="aip-warn">최근 {data.limit}건만 표시합니다.</p>
        )}
        <Issue error={error} onRetry={reload} />
        {isLoading && <Busy />}
      </div>
      {data && (
        <>
          {mode === "Monitoring" ? (
            <Monitoring data={data} />
          ) : (
            <Channels data={data} />
          )}
        </>
      )}
    </>
  );
}

function Monitoring({ data }: { data: AipStudioMonitoring }) {
  const t = data.overall;
  const [metric, pick] = useState<keyof AipStudioUsage>("sessions");
  const max = Math.max(1, ...data.daily.map((v) => v[metric]));
  return (
    <>
      <div className="bot-group">
        <div className="bot-counts">
          <div>
            <Users size={14} /> Users<strong>{t.users}</strong>
          </div>
          <div>
            <ChartColumn size={14} /> Sessions<strong>{t.sessions}</strong>
          </div>
          <div>
            <ThumbsUp size={14} /> Helpful
            <strong>{percent(t.helpful, t.sessions)}</strong>
          </div>
          <div>
            <ThumbsDown size={14} /> Unhelpful
            <strong>{percent(t.unhelpful, t.sessions)}</strong>
          </div>
        </div>
        <small>
          대화마다 마지막으로 남은 평가 하나를 반영합니다. 미평가{" "}
          {t.sessions - t.helpful - t.unhelpful}건
        </small>
      </div>
      <div className="bot-group">
        <label>
          Activity
          <select
            aria-label="Activity measure"
            value={metric}
            onChange={(e) => pick(e.target.value as keyof AipStudioUsage)}
          >
            <option value="sessions">Sessions</option>
            <option value="users">Users</option>
            <option value="responses">Responses</option>
            <option value="failures">Failed turns</option>
            <option value="inputTokens">Input tokens</option>
            <option value="outputTokens">Output tokens</option>
          </select>
        </label>
        <div
          className="bot-chart"
          role="img"
          aria-label={metric + " · " + t[metric]}
        >
          {data.daily.map((day) => (
            <div key={day.date} title={day.date + " · " + day[metric]}>
              <i style={{ height: (day[metric] / max) * 100 + "%" }} />
            </div>
          ))}
        </div>
        <div className="aip-row">
          <small>{data.from.slice(5)}</small>
          <small className="aip-end">{data.through.slice(5)}</small>
        </div>
        <details>
          <summary>
            Daily counts{" "}
            <span className="aip-end">{t[metric].toLocaleString()}</span>
          </summary>
          {data.daily.map((row) => (
            <div key={row.date} className="aip-row">
              {row.date}
              <strong className="aip-end">{row[metric]}</strong>
            </div>
          ))}
        </details>
      </div>
      <div className="bot-group">
        <strong>By version</strong>
        {data.byVersion.map((item) => (
          <div key={item.version} className="aip-row">
            v{item.version}
            <span className="aip-end">
              {item.sessions} sessions · {item.responses} answers
            </span>
          </div>
        ))}
        {!t.sessions && <p>이 기간에 시작한 대화가 없습니다.</p>}
      </div>
    </>
  );
}
function Channels({ data }: { data: AipStudioMonitoring }) {
  return (
    <div className="bot-group">
      <strong>Sessions by application</strong>
      {data.byOrigin.map((row) => (
        <div className="aip-row" key={row.origin}>
          {channel[row.origin] ?? row.origin}
          <strong className="aip-end">{row.sessions}</strong>
        </div>
      ))}
      {!data.byOrigin.length && <p>선택한 기간에 기록된 대화가 없습니다.</p>}
      <p>
        세션을 시작할 때 기록한 사용처를 표시합니다. 외부 설치 여부는 확인하지
        않습니다.
      </p>
    </div>
  );
}
