import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import type {
  AipSessionInfo,
  AipSessionView,
  AipStudioFile,
  ResourceItem,
} from "@foundry-lite/sdk";
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpenText,
  Bot,
  ChevronDown,
  CodeXml,
  History,
  MessagesSquare,
  Plus,
  RefreshCcw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { getScreenByRoute } from "@/lib/screens";
import { useScreenQuery } from "@/lib/use-screen-query";
import { chatbotHome } from "@/lib/aip-paths";
import { Busy, IconButton, Issue, timeLabel } from "./common";
import { ChatPanel } from "./ChatPanel";
import "./studio.css";
import "./conversation.css";
import "./chatbot.css";
import "./assist.css";

const modes = [
  {
    ref: "_assist",
    name: "AIP Assist",
    detail: "현재 앱과 개발 방법에 맞는 도움말",
    icon: Sparkles,
  },
  {
    ref: "_platform",
    name: "Platform Documentation Assist",
    detail: "데이터 탐색과 업무 앱 사용법",
    icon: BookOpenText,
  },
  {
    ref: "_developer",
    name: "Developer Assist",
    detail: "SDK, API와 코드 변경 검토",
    icon: CodeXml,
  },
];
const suggestions: Record<string, string[]> = {
  projects: [
    "프로젝트에서 파일을 공유하려면?",
    "챗봇을 공개할 때 어떤 권한이 필요해?",
  ],
  code: [
    "SQL 브랜치 변경의 영향을 어떻게 확인하지?",
    "변경안을 검토하는 방법을 알려줘.",
  ],
  pipelines: [
    "파이프라인에 변환 단계를 추가하려면?",
    "입력 데이터의 계보는 어떻게 보지?",
  ],
  datasets: [
    "데이터셋 열을 필터링하려면?",
    "원본 데이터의 계보를 어떻게 확인할까?",
  ],
  objects: [
    "객체를 검색하고 연결을 확인하려면?",
    "객체를 변경하려면 승인이 필요해?",
  ],
  "agent-builder": [
    "에이전트에 입력 변수를 추가하려면?",
    "에이전트 대화의 출처를 검토하려면?",
  ],
  "chatbot-studio": [
    "챗봇 공개와 노출 방법을 알려줘.",
    "챗봇의 사용량은 어디에서 확인해?",
  ],
  developer: ["API로 챗봇 대화를 시작하려면?", "SDK로 객체 집합을 조회하려면?"],
  home: [
    "챗봇을 만들려면 어디서 시작하지?",
    "객체의 출처는 어떻게 찾지?",
    "프로젝트에서 파일을 공유하려면?",
  ],
};
type Props = { onClose: () => void; immersive: boolean };
type Selection = { ref: string; id?: string; screen: string; nonce: number };

export default function AssistPanel(props: Props) {
  const client = useFoundryLiteClient();
  const key = JSON.stringify(client.requestContext);
  return <Assistant key={key} {...props} />;
}

function Assistant({ onClose, immersive }: Props) {
  const client = useFoundryLiteClient();
  const { pathname } = useLocation();
  const current = getScreenByRoute(pathname);
  const [selection, select] = useState<Selection>();
  const [overlay, display] = useState<"modes" | "history" | null>("modes");
  const [remembered, remember] = useState<AipSessionInfo>();
  const element = useRef<HTMLElement>(null);
  useEffect(() => {
    const cameFrom = document.activeElement;
    element.current?.focus();
    return () => {
      if (cameFrom instanceof HTMLElement && cameFrom.isConnected)
        cameFrom.focus();
    };
  }, []);
  const selectRef = selection?.ref;
  const files = useScreenQuery(["assist-picker", client.requestContext], () =>
    client.aip.studio.list(),
  );
  const visible = files.data?.items.filter(isAssistant) ?? [];
  const fileName =
    modes.find((m) => m.ref === selectRef)?.name ??
    visible.find((f) => f.sourceRef === selectRef)?.displayName;
  function choose(ref: string, id?: string) {
    select((old) => ({
      ref,
      id,
      screen: current?.id ?? "home",
      nonce: (old?.nonce ?? 0) + 1,
    }));
    remember(undefined);
    display(null);
  }
  function modesList() {
    display("modes");
    void files.reload();
  }
  const title =
    selection && overlay !== "modes"
      ? (fileName ?? "AIP Assist")
      : "AIP Assist";
  return (
    <aside
      tabIndex={-1}
      className={"aip-ui assist-panel" + (immersive ? " immersive" : "")}
      aria-label="AIP Assist"
    >
      <header className="aip-row">
        {selection && overlay ? (
          <IconButton
            icon={ArrowLeft}
            label="Back to conversation"
            onClick={() => display(null)}
          />
        ) : (
          <Sparkles size={17} />
        )}
        <button
          disabled={!selection || overlay === "modes"}
          onClick={modesList}
          className="assist-title"
          aria-label="Select assistant"
        >
          <strong>{title}</strong>
          {selection && overlay !== "modes" && <ChevronDown size={14} />}
        </button>
        <span className="aip-end" />
        {selection && (
          <>
            <IconButton
              label="New assist conversation"
              icon={Plus}
              onClick={() => choose(selection.ref)}
            />
            <IconButton
              label="Conversation history"
              icon={History}
              aria-pressed={overlay === "history"}
              onClick={() => display(overlay === "history" ? null : "history")}
            />
          </>
        )}
        <IconButton label="Close AIP Assist" icon={X} onClick={onClose} />
      </header>
      <div className="assist-area">
        {selection && (
          <div className="assist-chat" hidden={!!overlay}>
            <Conversation
              key={selection.nonce}
              selection={selection}
              onChange={(v) => remember(v.session)}
              onNew={() => choose(selection.ref)}
            />
          </div>
        )}
        {overlay === "modes" && (
          <div className="assist-overlay">
            <ModePicker
              choose={choose}
              chatbots={visible}
              onClose={onClose}
              loading={files.isLoading || files.isRefreshing}
              error={files.error}
              refresh={files.reload}
              screen={current?.title ?? "홈"}
            />
          </div>
        )}
        {selection && overlay === "history" && (
          <div className="assist-overlay">
            <AssistHistory
              selection={selection}
              currentId={remembered?.id ?? selection.id}
              choose={choose}
            />
          </div>
        )}
      </div>
      <footer className="aip-row">
        <kbd>⌘ / Ctrl ⇧ U</kbd>
        <Link to="/aip" className="aip-link aip-end" onClick={onClose}>
          AIP 홈 <ArrowUpRight size={13} />
        </Link>
      </footer>
    </aside>
  );
}
function isAssistant(f: ResourceItem) {
  return (
    f.resourceType === "aip_publication" &&
    f.metadata.studioKind === "chatbot" &&
    f.metadata.assistEnabled === true
  );
}

type PickerProps = {
  choose: (ref: string) => void;
  chatbots: ResourceItem[];
  onClose: () => void;
  refresh: () => Promise<void>;
  error: unknown;
  loading: boolean;
  screen: string;
};
function ModePicker({
  choose,
  chatbots,
  onClose,
  refresh,
  error,
  loading,
  screen,
}: PickerProps) {
  const [query, set] = useState("");
  const search = query.toLowerCase().trim();
  const visible = chatbots.filter((f) =>
    f.displayName.toLowerCase().includes(search),
  );
  return (
    <>
      <div className="assist-brand">
        <Sparkles size={23} />
      </div>
      <h2>Select your assistant</h2>
      <p>현재 앱 · {screen}</p>
      <label className="aip-search">
        <Search size={15} />
        <input
          type="search"
          placeholder="Search modes and chatbots…"
          aria-label="Search modes and chatbots"
          value={query}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      {!search && (
        <div className="assist-list">
          {modes.map((m) => (
            <button
              key={m.ref}
              onClick={() => choose(m.ref)}
              aria-label={m.name}
            >
              <m.icon size={19} />
              <span>
                <strong>{m.name}</strong>
                <small>{m.detail}</small>
              </span>
            </button>
          ))}
        </div>
      )}
      {search &&
        modes
          .filter((m) =>
            (m.name + " " + m.detail).toLowerCase().includes(search),
          )
          .map((m) => (
            <button
              className="bot-wide"
              key={m.ref}
              onClick={() => choose(m.ref)}
            >
              {m.name}
            </button>
          ))}
      <div className="assist-caption aip-row">
        <MessagesSquare size={16} />
        Chat with a chatbot
        <IconButton
          icon={RefreshCcw}
          label="Refresh assistants"
          className="aip-end"
          onClick={() => void refresh()}
        />
      </div>
      <Issue error={error} onRetry={refresh} />
      {loading ? (
        <Busy />
      ) : !visible.length ? (
        <p>
          {search
            ? "일치하는 챗봇이 없습니다."
            : "현재 선택할 수 있는 공개 챗봇이 없습니다."}
        </p>
      ) : (
        <div className="assist-list">
          {visible.map((f) => (
            <button
              key={f.id}
              onClick={() => choose(f.sourceRef)}
              aria-label={f.displayName}
            >
              <Bot size={19} />
              <span>
                <strong>{f.displayName}</strong>
                <small>
                  v{Number(f.metadata.publishedVersion)} · AIP Chatbot
                </small>
              </span>
            </button>
          ))}
        </div>
      )}
      <Link to={chatbotHome} className="aip-link" onClick={onClose}>
        AIP Chatbot Studio 열기 <ArrowUpRight size={13} />
      </Link>
      <p className="assist-disclaimer">
        기본 도움말은 이 제품에 맞춰 작성한 문서를 검색합니다. 공개 챗봇은
        연결된 업무 자료를 사용자 권한으로 조회할 수 있습니다. 중요한 답변은
        출처를 확인하세요.
      </p>
    </>
  );
}

function AssistHistory({
  selection,
  currentId,
  choose,
}: {
  selection: Selection;
  currentId?: string;
  choose: (ref: string, id: string) => void;
}) {
  const client = useFoundryLiteClient();
  const { data, error, isLoading, reload } = useScreenQuery(
    ["assist-history", client.requestContext, selection.ref],
    () => client.aip.studio.sessions(selection.ref),
  );
  const history = data?.sessions.filter((s) => s.origin === "assist") ?? [];
  return (
    <>
      <h2>Conversation history</h2>
      <p>이 도우미와 나눈 내 대화</p>
      <Issue error={error} onRetry={reload} />
      {isLoading ? (
        <Busy />
      ) : !history.length ? (
        <p>저장된 대화가 없습니다.</p>
      ) : (
        <div className="assist-list">
          {history.map((s) => (
            <button
              key={s.id}
              onClick={() => choose(selection.ref, s.id)}
              aria-pressed={s.id === currentId}
            >
              <History size={16} />
              <span>
                {timeLabel(s.updatedAt)}
                <small>
                  v{s.version} · {s.status} · #{s.id.slice(-6)}
                </small>
              </span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function Conversation({
  selection,
  onChange,
  onNew,
}: {
  selection: Selection;
  onChange: (v: AipSessionView) => void;
  onNew: () => void;
}) {
  const { id, ref, screen } = selection;
  const client = useFoundryLiteClient();
  const { studio } = client.aip;
  const { data, error, isLoading, reload } = useScreenQuery(
    ["assist-session", client.requestContext, ref, id],
    async () => {
      const session = id ? await studio.session(id) : undefined;
      if (
        session &&
        (session.session.ref !== ref || session.session.origin !== "assist")
      )
        throw Error("대화를 열 수 없습니다.");
      const file = await studio.get(ref, {
        version: session?.session.version ?? undefined,
      });
      if (file.kind !== "chatbot" || !isAssistant(file.resource))
        throw Error("AIP Assist에 공개되지 않은 챗봇입니다.");
      return { file, session };
    },
  );
  const models = useScreenQuery(["assist-models", client.requestContext], () =>
    client.aip.models.list(),
  );
  if (isLoading) return <Busy />;
  if (error || !data)
    return (
      <Issue error={error ?? "도우미를 열 수 없습니다."} onRetry={reload} />
    );
  const builtin = data.file.resource.metadata.isBuiltin === true;
  const model = models.data?.models.find(
    (m) => m.alias === (data.session?.model.alias ?? data.file.model.alias),
  );
  const file = builtin ? withSuggestions(data.file, ref, screen) : data.file;
  return (
    <ChatPanel
      file={file}
      model={model}
      origin="assist"
      initial={data.session}
      isViewer
      screenId={builtin ? screen : undefined}
      modelAlias={builtin ? file.model.alias : undefined}
      onReset={onNew}
      onChange={onChange}
    />
  );
}

function withSuggestions(
  file: AipStudioFile,
  ref: string,
  screen: string,
): AipStudioFile {
  const topic =
    ref === "_developer"
      ? "developer"
      : ref === "_platform" && ["code", "developer"].includes(screen)
        ? "home"
        : screen;
  const items = suggestions[topic] ?? suggestions.home;
  if (file.canReviewSource) return file;
  return { ...file, definition: { ...file.definition, suggestions: items } };
}
