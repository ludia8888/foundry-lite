import type {
  AipRating,
  AipSessionSource,
  AipSessionEvent,
  AipSessionView,
} from "@foundry-lite/sdk";
import {
  ArrowUpRight,
  BookOpen,
  Box,
  Check,
  ChevronDown,
  Clock,
  FileText,
  Flag,
  MessageSquareText,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  UserRound,
  Wrench,
} from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { Link } from "react-router";
import { SCREENS } from "@/lib/screens";
import { CodeView, Copy, IconButton, Modal, timeLabel } from "./common";
import { SafeMarkdown } from "./PromptEditor";
import type { Chat } from "./use-conversation";

const PdfReader = lazy(() => import("../threads/PdfReader"));

export function Source({
  item,
  number,
  cited,
}: {
  item: AipSessionSource;
  number?: number;
  cited?: boolean;
}) {
  const { object } = item;
  const [open, toggle] = useState(false);
  const title = object
    ? object.objectType + " · " + object.objectId
    : item.pdf
      ? item.pdf.title + " · " + item.pdf.page + "쪽"
      : (item.guide?.title ?? item.ref);
  const destination = SCREENS.find((s) => s.id === item.guide?.screenId);
  return (
    <>
      <button
        type="button"
        className={"aip-source " + (cited ? "cited" : "")}
        onClick={() => toggle(true)}
        title={item.ref}
      >
        {object ? <Box size={13} /> : <FileText size={13} />}
        {number && <b>{number}</b>}
        <span>{title}</span>
      </button>
      {open && item.pdf && (
        <Suspense fallback={<span>PDF 여는 중…</span>}>
          <PdfReader
            {...item.pdf}
            excerpt={item.excerpt}
            close={() => toggle(false)}
          />
        </Suspense>
      )}
      {open && !item.pdf && (
        <Modal
          title={title}
          detail={
            (cited ? "모델이 인용한 자료" : "조회된 자료") +
            " · 버전 " +
            item.version
          }
          onClose={() => toggle(false)}
        >
          {object ? (
            <>
              <dl className="aip-props">
                {Object.entries(object.properties).map(([key, val]) => (
                  <div key={key} className="contents">
                    <dt>{key}</dt>
                    <dd>
                      {val === null
                        ? "NULL"
                        : typeof val === "string"
                          ? val
                          : JSON.stringify(val)}
                    </dd>
                  </div>
                ))}
              </dl>
              <Link
                className="aip-link"
                to={
                  "/objects?" +
                  new URLSearchParams({
                    objectType: object.objectType,
                    objectId: object.objectId,
                  })
                }
              >
                Object Explorer에서 열기 <ArrowUpRight size={14} />
              </Link>
            </>
          ) : (
            <>
              <p className="aip-excerpt">{item.excerpt}</p>
              {item.guide && (
                <div className="aip-row wrap">
                  {destination && (
                    <Link
                      to={destination.route}
                      className="aip-btn"
                      onClick={() => toggle(false)}
                    >
                      {destination.title} 열기
                    </Link>
                  )}
                  {item.guide.officialUrl.startsWith(
                    "https://www.palantir.com/docs/foundry/",
                  ) && (
                    <a
                      className="aip-link"
                      href={item.guide.officialUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      공식 가이드 <ArrowUpRight size={13} />
                    </a>
                  )}
                </div>
              )}
            </>
          )}
          <details>
            <summary>
              Source details <ChevronDown size={13} />
            </summary>
            <dl className="aip-props">
              <dt>Reference</dt>
              <dd>{item.ref}</dd>
              <dt>Context ID</dt>
              <dd>{item.contextId}</dd>
              <dt>Hash</dt>
              <dd>{item.hash}</dd>
              <dt>Method</dt>
              <dd>{item.method}</dd>
            </dl>
          </details>
        </Modal>
      )}
    </>
  );
}

export function Evidence({ event }: { event: AipSessionEvent }) {
  const sources = [
    ...new Map(event.data.sources?.map((s) => [s.contextId, s])).values(),
  ];
  if (!sources.length) return null;
  const cited = event.data.references ?? [];
  const rest = sources.filter((s) => !cited.includes(s.contextId));
  return (
    <div className="aip-evidence">
      {cited.length > 0 && (
        <>
          <h4>
            <BookOpen size={13} />
            Citations
          </h4>
          {cited.map((id, i) => {
            const source = sources.find((s) => s.contextId === id);
            return (
              source && <Source key={id} item={source} number={i + 1} cited />
            );
          })}
        </>
      )}
      {rest.length > 0 && (
        <details>
          <summary>
            <BookOpen size={13} />
            조회한 자료 ({rest.length}) <ChevronDown size={12} />
          </summary>
          {rest.map((source) => (
            <Source key={source.contextId} item={source} />
          ))}
        </details>
      )}
    </div>
  );
}
type Props = { view: AipSessionView; chat?: Chat };
function ToolResult({ event, view, chat }: Props & { event: AipSessionEvent }) {
  const tool = event.data.tool;
  const [confirm, setConfirm] = useState(false);
  if (!tool) return null;
  const action = tool.kind === "action";
  const plan = tool.result.plan;
  const sent = view.events.find(
    (e) => e.type === "reviewRequested" && e.data.target === event.sequence,
  );
  const canSubmit =
    action &&
    chat &&
    !sent &&
    ["manager", "workshop", "assist"].includes(view.session.origin) &&
    ["open", "completed"].includes(view.session.status);
  return (
    <div className="aip-tool-result">
      <details open={action}>
        <summary>
          <Wrench size={14} /> {tool.name} <ChevronDown size={14} />
        </summary>
        <CodeView value={action ? plan : tool.result} />
      </details>
      {action && !sent && (
        <p>제안 단계입니다. 원본 데이터는 바뀌지 않았습니다.</p>
      )}
      {canSubmit && (
        <button
          type="button"
          className="aip-btn"
          disabled={chat.busy}
          onClick={() => setConfirm(true)}
        >
          <Flag size={14} />
          Request review
        </button>
      )}
      {confirm && canSubmit && (
        <Modal
          title="검토 요청 보내기"
          detail="내용을 확인하면 승인 검토함에 제안이 등록됩니다. 이 단계에서 작업을 실행하지 않습니다."
          onClose={() => setConfirm(false)}
        >
          <CodeView value={plan} />
          <div className="aip-row justify-end">
            <button className="aip-btn" onClick={() => setConfirm(false)}>
              Cancel
            </button>
            <button
              className="aip-btn primary"
              disabled={chat.busy}
              onClick={() => {
                setConfirm(false);
                void chat.change({
                  operation: "review",
                  target: event.sequence,
                });
              }}
            >
              Send for review
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Feedback({
  view,
  chat,
  event,
}: {
  view: AipSessionView;
  chat: Chat;
  event: AipSessionEvent;
}) {
  const [note, comment] = useState("");
  const [rating, rate] = useState<AipRating>();
  const last = view.events
    .filter((e) => e.type === "feedback" && e.data.target === event.sequence)
    .at(-1);
  const active = last?.data.rating;
  const choose = (choice: AipRating) => {
    if (active === choice) {
      void chat.change({
        operation: "feedback",
        target: event.sequence,
        rating: "clear",
      });
      return;
    }
    comment("");
    rate(choice);
  };
  return (
    <>
      <IconButton
        icon={ThumbsUp}
        aria-pressed={active === "positive"}
        label="Helpful"
        disabled={chat.busy}
        onClick={() => choose("positive")}
      />
      <IconButton
        icon={ThumbsDown}
        aria-pressed={active === "negative"}
        label="Not helpful"
        disabled={chat.busy}
        onClick={() => choose("negative")}
      />
      {active && active !== "clear" && <Check size={13} color="green" />}
      {rating && (
        <Modal
          title="답변 평가"
          detail={
            rating === "positive" ? "도움이 됐습니다" : "개선이 필요합니다"
          }
          onClose={() => rate(undefined)}
        >
          <label>
            의견 (선택)
            <textarea
              autoFocus
              maxLength={1000}
              value={note}
              onChange={(e) => comment(e.target.value)}
            />
          </label>
          <button
            className="aip-btn primary"
            onClick={() => {
              void chat.change({
                operation: "feedback",
                target: event.sequence,
                rating,
                message: note,
              });
              rate(undefined);
            }}
          >
            Submit feedback
          </button>
        </Modal>
      )}
    </>
  );
}

export function Messages({
  view,
  chat,
  onSteps,
}: Props & { onSteps?: (sequence: number) => void }) {
  return (
    <>
      {view.events.map((event) => {
        const { sequence, type, data } = event;
        if (type === "userMessage")
          return (
            <article key={sequence} className="aip-msg user">
              <div>
                <UserRound size={14} />
                <strong>You</strong>
                <time>{timeLabel(event.createdAt)}</time>
              </div>
              <p>{data.message}</p>
            </article>
          );
        if (type === "assistantMessage")
          return (
            <article className="aip-msg" key={sequence}>
              <div>
                <Sparkles size={15} color="#7961db" />
                <strong>{view.name}</strong>
                <time>{timeLabel(event.createdAt)}</time>
              </div>
              <ToolResult event={event} view={view} chat={chat} />
              {data.output ? (
                <CodeView value={data.output} />
              ) : (
                <SafeMarkdown value={data.message ?? ""} />
              )}
              <Evidence event={event} />
              <div className="aip-msg-actions">
                {onSteps && (
                  <button className="aip-btn" onClick={() => onSteps(sequence)}>
                    View steps
                  </button>
                )}
                <Copy label="Copy response" text={data.message ?? ""} />
                {chat && view.session.status !== "cancelled" && (
                  <Feedback view={view} event={event} chat={chat} />
                )}
              </div>
            </article>
          );
        if (type === "runFailed")
          return (
            <div className="aip-issue" key={sequence} role="alert">
              응답을 만들지 못했습니다. {data.reason}
            </div>
          );
        if (type === "reviewRequested")
          return (
            <Link
              key={sequence}
              className="aip-link"
              to={
                "/approvals?source=insights&proposalId=" +
                encodeURIComponent(data.reviewId ?? "")
              }
            >
              <Clock size={14} />
              {data.actionType} · 검토함에서 보기 <ArrowUpRight size={14} />
            </Link>
          );
        if (type === "feedback" && !chat)
          return (
            <div key={sequence} className="aip-notice">
              <MessageSquareText size={15} />
              {data.rating} {data.message}
            </div>
          );
        if (type === "sessionCancelled")
          return (
            <p className="aip-notice" key={sequence}>
              이 대화가 취소되었습니다.
            </p>
          );
        return null;
      })}
    </>
  );
}
