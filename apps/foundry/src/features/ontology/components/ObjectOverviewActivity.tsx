import { Database, ExternalLink } from "lucide-react";
import { Link } from "react-router";
import {
  useFoundryLiteClient,
  useFoundryLiteQuery,
} from "@foundry-lite/sdk/react";
import type { ObjectTypeDatasource } from "../lib/object-type-draft";
import {
  ActivityChart,
  activitySeries,
  useActivityCursor,
} from "./ObjectUsage";

interface OverviewProps {
  apiName: string;
  sources: ObjectTypeDatasource[];
  onSources: () => void;
  onUsage: () => void;
}

function UsageSummary({
  apiName,
  onUsage,
}: Pick<OverviewProps, "apiName" | "onUsage">) {
  const client = useFoundryLiteClient();
  // The overview needs only the counts. Discovering published applications is deferred to Usage.
  const query = useFoundryLiteQuery(
    ["ontology", "resources", "object_type", apiName, "usage", 30],
    () =>
      client.ontology.resources.usage("object_type", apiName, {
        windowDays: 30,
      }),
  );
  const rows = query.data?.apiName === apiName ? (query.data.daily ?? []) : [];
  const chart = useActivityCursor(rows);
  return (
    <section
      className="min-w-0 rounded border bg-card text-xs"
      aria-label="사용량 요약"
    >
      <header className="flex items-center justify-between border-b px-3 py-2.5">
        <h3 className="font-semibold">사용량 · 최근 30일</h3>
        <button
          type="button"
          aria-label="사용량과 연결된 앱 보기"
          className="text-primary hover:underline"
          onClick={onUsage}
        >
          자세히 보기
        </button>
      </header>
      {query.error ? (
        <p className="p-3" role="alert">
          사용량 조회 실패
          <button
            className="ml-3 text-primary hover:underline"
            type="button"
            onClick={() => void query.reload()}
            disabled={query.isLoading}
          >
            재시도
          </button>
        </p>
      ) : rows.length ? (
        <ActivityChart
          title="일별 실행"
          {...chart}
          measures={activitySeries.slice(0, 2)}
          embedded
        />
      ) : (
        <p className="p-3 text-muted-foreground" role="status">
          {query.isLoading
            ? "사용량을 불러오는 중…"
            : "일별 기록을 제공하지 않는 버전입니다."}
        </p>
      )}
    </section>
  );
}

export function ObjectOverviewActivity({
  apiName,
  sources,
  onSources,
  onUsage,
}: OverviewProps) {
  return (
    <div className="grid min-w-0 gap-3 xl:grid-cols-[minmax(0,1fr)_360px]">
      <section
        className="min-w-0 rounded border bg-card text-xs"
        aria-label="연결 데이터"
      >
        <header className="flex items-center justify-between border-b px-3 py-2.5">
          <h3 className="font-semibold">데이터 ({sources.length})</h3>
          <button
            type="button"
            onClick={onSources}
            className="text-primary hover:underline"
          >
            열 연결 보기
          </button>
        </header>
        {!sources.length && (
          <p className="p-3 text-muted-foreground">
            연결된 데이터셋이 없습니다.
          </p>
        )}
        <ul className="space-y-2 p-3">
          {sources.map((source) => (
            <li
              key={source.name}
              className="flex min-w-0 flex-wrap items-center gap-2 rounded-sm border p-3"
            >
              <Database className="size-4 text-muted-foreground" />
              {source.dataset ? (
                <Link
                  to={
                    "/datasets?" + new URLSearchParams({ ref: source.dataset })
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-w-0 items-center gap-1 break-all font-medium text-primary hover:underline"
                >
                  {source.dataset}
                  <ExternalLink className="size-3 shrink-0" />
                </Link>
              ) : (
                <span>데이터셋 미지정</span>
              )}
              <span className="ml-auto break-all text-muted-foreground">
                {source.name}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <UsageSummary key={apiName} apiName={apiName} onUsage={onUsage} />
    </div>
  );
}
