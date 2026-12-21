import { useState, useRef, useEffect } from "react";
import {
  Download,
  History,
  MessagesSquare,
  ChevronRight,
  FileJson,
  FileText,
} from "lucide-react";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import type {
  AipSessionInfo,
  AipSessionView,
  AipWorkshopSession,
  AipStudioFile,
  AipInputs,
  AipSelections,
} from "@foundry-lite/sdk";
import {
  Busy,
  Issue,
  IconButton,
  Modal,
  timeLabel,
} from "@/features/aip/studio/common";
import { exportThread } from "@/features/aip/threads/export";
import { fromHistory, parseIds } from "@/features/aip/studio/SelectionInputs";
import { useScreenQuery } from "@/lib/use-screen-query";
import type { readChatState } from "../../lib/chat-state";

type Props = {
  saved: AipWorkshopSession;
  bound: ReturnType<typeof readChatState>;
  file: AipStudioFile;
  result?: AipSessionView;
  open: (view: AipSessionView) => void;
  busy: boolean;
};

function sameInput(
  { bound }: Props,
  inputs: AipInputs = {},
  sets: AipSelections = {},
) {
  return (
    Object.entries(bound.inputs).every(
      ([name, value]) => inputs[name] === value,
    ) &&
    Object.entries(bound.sets).every(
      ([name, values]) => JSON.stringify(values) === JSON.stringify(sets[name]),
    )
  );
}
function matching(props: Props, entry: AipSessionInfo) {
  return (
    entry.origin === "workshop" &&
    entry.version === props.file.version &&
    entry.ref === props.file.resource.sourceRef
  );
}
function sameSession(props: Props, view: AipSessionView) {
  const first = view.events[0]?.data;
  const source = first?.workshop;
  const { saved, bound } = props;
  const selections = Object.fromEntries(
    Object.keys(bound.sets).map((name) => [
      name,
      parseIds(fromHistory(view, name)),
    ]),
  );
  return (
    !view.isHistorical &&
    matching(props, view.session) &&
    source?.isPreview === saved.isPreview &&
    source.widgetId === saved.widgetId &&
    source.sourceRef === saved.sourceRef &&
    source.version === saved.version &&
    sameInput(props, first?.inputs, selections)
  );
}

export function ChatbotSessions(props: Props) {
  const [mode, set] = useState<"history" | "export">();
  return (
    <>
      <IconButton
        icon={History}
        label="Workshop session history"
        disabled={props.busy}
        onClick={() => set("history")}
      />
      {props.result && (
        <IconButton
          icon={Download}
          label="Download workshop conversation"
          disabled={props.busy}
          onClick={() => set("export")}
        />
      )}
      {mode && (
        <SessionDialog {...props} mode={mode} close={() => set(undefined)} />
      )}
    </>
  );
}

type DialogProps = Props & { mode: "history" | "export"; close: () => void };
function SessionDialog(props: DialogProps) {
  const { saved, result, mode, close, file } = props;
  const client = useFoundryLiteClient();
  const [error, report] = useState<unknown>();
  const [pending, wait] = useState("");
  const retired = useRef(false);
  useEffect(() => {
    retired.current = false;
    return () => {
      retired.current = true;
    };
  }, []);
  const query = useScreenQuery(
    [
      "workshop-sessions",
      client.requestContext,
      saved,
      file.resource.sourceRef,
    ],
    () => client.aip.studio.sessions(file.resource.sourceRef, saved),
    { enabled: mode === "history" },
  );
  const entries =
    query.data?.sessions.filter(
      (entry) =>
        matching(props, entry) &&
        entry.appState &&
        sameInput(props, entry.appState.inputs, entry.appState.selections),
    ) ?? [];
  async function choose(id: string, format?: "json" | "pdf") {
    if (pending) return;
    wait(id);
    report(undefined);
    try {
      const view = await client.aip.studio.session(id);
      if (retired.current) return;
      if (view.session.id !== id || !sameSession(props, view))
        throw "선택한 대상이나 버전이 바뀌었습니다. 화면을 새로고침해 주세요.";
      if (format) await exportThread(view, format);
      else props.open(view);
      close();
    } catch (e) {
      report(e);
    } finally {
      wait("");
    }
  }
  return (
    <Modal
      title={mode === "history" ? "Sessions" : "Download conversation"}
      onClose={close}
      detail={
        mode === "history"
          ? "현재 화면에서 선택한 항목과 입력값이 일치하는 내 대화입니다."
          : "화면에 표시한 질문과 답변, 인용한 자료를 저장합니다."
      }
    >
      {mode === "history" ? (
        <>
          <p className="ws-history-label">
            {file.name} · v{file.version} {saved.isPreview ? "· 미리보기" : ""}
          </p>
          {query.error ? (
            <Issue error={query.error} onRetry={query.reload} />
          ) : query.isLoading ? (
            <Busy>대화 기록을 확인하고 있습니다</Busy>
          ) : !entries.length ? (
            <p className="ws-history-note">다시 열 수 있는 대화가 없습니다.</p>
          ) : (
            <div className="ws-session-list">
              {entries.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  disabled={!!pending}
                  onClick={() => void choose(entry.id)}
                  aria-label={"Open session " + entry.id}
                >
                  <MessagesSquare size={16} />
                  <span>
                    <strong>{timeLabel(entry.updatedAt)}</strong>
                    <small>
                      {entry.id.slice(-6)} · {entry.status}{" "}
                      {result?.session.id === entry.id ? " · 현재 대화" : ""}
                    </small>
                  </span>
                  <ChevronRight size={16} />
                </button>
              ))}
            </div>
          )}
          <small className="ws-history-label">
            최근 100개 세션에서 이 앱과 챗봇 버전에 연결된 대화만 표시합니다.
          </small>
        </>
      ) : (
        result && (
          <div className="ws-history-buttons">
            <button
              className="aip-btn"
              type="button"
              disabled={!!pending}
              onClick={() => void choose(result.session.id, "pdf")}
            >
              <FileText size={15} />
              Download PDF
            </button>
            <button
              className="aip-btn"
              type="button"
              disabled={!!pending}
              onClick={() => void choose(result.session.id, "json")}
            >
              <FileJson size={15} />
              Download JSON
            </button>
          </div>
        )
      )}
      {pending && <Busy>기록과 현재 권한을 확인하고 있습니다</Busy>}
      <Issue error={error} />
    </Modal>
  );
}
