import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { RefreshCw } from "lucide-react";
import { Link } from "react-router";
import { ErrorState } from "@/components/shared/ErrorState";
import { LoadingState } from "@/components/shared/LoadingState";
import { StatusPill } from "@/components/shared/StatusPill";
import { Button } from "@/components/ui/button";
import { useLineageQuery } from "./use-lineage-query";
import type { GraphView } from "./graph-session";
import { datasetNodeId } from "./lineage-model";
const reason: Record<string, string> = {
  up_to_date: "입력이 최신 상태입니다",
  input_version_missing: "필요한 입력 버전이 없습니다",
  input_version_changed: "입력 버전이 변경됐습니다",
  active_run: "진행 중인 실행이 있습니다",
  disabled: "일시 중지",
  not_due: "예정 시간 전",
  due: "실행 예정",
  never_succeeded: "첫 실행 대기",
};
export function SchedulePanel({
  view,
  onSelectNode,
}: {
  view: GraphView;
  onSelectNode: (id: string) => void;
}) {
  const client = useFoundryLiteClient();
  const tx = useLineageQuery(["lineage", "due"], () =>
    client.transforms.previewDue(),
  );
  const sync = useLineageQuery(["lineage", "due", "sync"], () =>
    client.sources.scheduler.previewDue(),
  );
  const decisions = [
    ...(tx.data?.due ?? []),
    ...(tx.data?.skipped ?? []),
  ].filter((d) => view.model.nodesById.has(datasetNodeId(d.outputDatasetRef)));
  return (
    <section className="space-y-2 p-3 text-xs">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">빌드 일정</h2>
        <Button
          size="sm"
          className="h-6 gap-1 px-2 text-[11px]"
          variant="outline"
          disabled={tx.isRefreshing || sync.isRefreshing}
          onClick={() => {
            void tx.reload();
            void sync.reload();
          }}
        >
          <RefreshCw className="size-3" />
          다시 확인
        </Button>
      </div>
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        등록된 스케줄러의 현재 판단입니다. 그래프에서 선택한 과거 버전이나
        브랜치를 기준으로 다시 계산하지 않습니다.
      </p>
      {tx.isLoading ? (
        <LoadingState rowCount={3} />
      ) : tx.error ? (
        <ErrorState error={tx.error} onRetry={() => void tx.reload()} />
      ) : (
        <>
          <p className="section-label">
            변환 {decisions.length}개 · 실행 대상{" "}
            {decisions.filter((d) => d.due).length}개
          </p>
          {decisions.map((d) => (
            <div
              key={d.transformId}
              className="space-y-1.5 rounded-sm border p-2"
            >
              <div className="flex items-center justify-between gap-1.5">
                <strong className="truncate font-mono text-[11px]">
                  {d.apiName}
                </strong>
                <StatusPill intent={d.due ? "info" : "neutral"}>
                  {d.due ? "실행 대상" : "대기"}
                </StatusPill>
              </div>
              <button
                className="block max-w-full truncate text-primary hover:underline"
                type="button"
                onClick={() => onSelectNode(datasetNodeId(d.outputDatasetRef))}
              >
                {d.outputDatasetRef}
              </button>
              <p className="text-[11px] text-muted-foreground">
                {reason[d.reason] ?? d.reason}
              </p>
              {[...d.missingInputRefs, ...d.changedInputRefs]
                .filter((ref) => view.model.nodesById.has(datasetNodeId(ref)))
                .map((ref) => (
                  <button
                    type="button"
                    key={ref}
                    onClick={() => onSelectNode(datasetNodeId(ref))}
                    className="text-[11px] text-primary"
                  >
                    {ref}
                  </button>
                ))}
            </div>
          ))}
        </>
      )}
      <p className="section-label border-t pt-3">소스 동기화</p>
      {sync.isLoading ? (
        <LoadingState rowCount={2} />
      ) : sync.error ? (
        <ErrorState error={sync.error} onRetry={() => void sync.reload()} />
      ) : sync.data?.decisions.length ? (
        sync.data.decisions.map((d) => (
          <div key={d.syncName} className="space-y-1 rounded-sm border p-2">
            <b>{d.syncName}</b>
            <p>{reason[d.reason] ?? d.reason}</p>
            {d.nextDueAt && (
              <p className="text-muted-foreground">
                다음 실행 {new Date(d.nextDueAt).toLocaleString("ko-KR")}
              </p>
            )}
          </div>
        ))
      ) : (
        <p className="text-muted-foreground">예약한 동기화가 없습니다.</p>
      )}
      <Link
        className="block text-primary hover:underline"
        to="/data/connections?tab=syncs"
      >
        데이터 연결에서 관리 ↗
      </Link>
    </section>
  );
}
