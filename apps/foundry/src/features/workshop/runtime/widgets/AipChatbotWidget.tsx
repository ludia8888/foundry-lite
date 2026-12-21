import { useContext, useRef, useState } from "react";
import { Bot, RefreshCw, Anchor, Lightbulb } from "lucide-react";
import type {
  AipSessionView,
  AipStudioFile,
  AipWorkshopSession,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useScreenQuery } from "@/lib/use-screen-query";
import { ChatPanel } from "@/features/aip/studio/ChatPanel";
import { Busy, Issue, IconButton } from "@/features/aip/studio/common";
import { ExecutionTrace } from "@/features/aip/studio/Trace";
import { useRuntimeDispatch, useRuntimeState } from "../../lib/runtime-state";
import { WorkshopChatContext } from "../../lib/ChatContext";
import type { ChatbotConfig } from "../../lib/chat-config";
import { outputs, readChatState } from "../../lib/chat-state";
import { ChatbotSessions } from "./ChatbotSessions";
import { WidgetFrame, type WidgetRuntimeProps } from "./widget-kit";
import "@/features/aip/studio/studio.css";
import "@/features/aip/studio/conversation.css";
import "@/features/aip/studio/chatbot.css";
import "@/features/aip/studio/inspector.css";
import "./chat.css";

export function AipChatbotWidget({ widget }: WidgetRuntimeProps) {
  const config = widget.config.chatbot;
  const saved = useContext(WorkshopChatContext);
  if (!config || !saved)
    return (
      <WidgetFrame
        title={widget.config.title || "AI 업무 도우미"}
        actions={<Bot size={16} />}
      >
        <div className="p-4 text-[13px] text-muted-foreground">
          {config
            ? "이 화면을 저장한 후 미리보기에서 챗봇을 사용할 수 있습니다."
            : "편집 화면의 AIP Chatbot 설정에서 게시된 챗봇을 연결하세요."}
        </div>
      </WidgetFrame>
    );
  return (
    <ConnectedChat
      widgetId={widget.id}
      config={config}
      title={widget.config.title}
      saved={{ ...saved, widgetId: widget.id }}
    />
  );
}

type Connected = {
  config: ChatbotConfig;
  title?: string;
  widgetId: string;
  saved: AipWorkshopSession;
};
function ConnectedChat(props: Connected) {
  const { config, title } = props;
  const client = useFoundryLiteClient();
  const [generation, reload] = useState(0);
  const query = useScreenQuery(
    [
      "widget-chat",
      client.requestContext,
      config.sourceRef,
      config.version,
      generation,
    ],
    async () => {
      const [file, models] = await Promise.all([
        client.aip.studio.get(config.sourceRef, { version: config.version }),
        client.aip.models.list(),
      ]);
      if (
        file.kind !== "chatbot" ||
        !file.isPublished ||
        file.resource.sourceRef !== config.sourceRef ||
        !file.version
      )
        throw Error("선택한 챗봇을 열 수 없습니다.");
      const model = models.models.find(
        (m) =>
          m.alias === file.model.alias &&
          m.revision === file.model.revision &&
          m.modelId === file.model.modelId,
      );
      if (!model) throw Error("챗봇에 연결된 모델 버전을 확인하세요.");
      return { file, model };
    },
  );
  return (
    <WidgetFrame
      className="ws-chat-frame"
      title={title || query.data?.file.name || "AIP Chatbot"}
      subtitle={query.data ? "v" + query.data.file.version : undefined}
      actions={
        <span className="aip-ui ws-bot-actions">
          <IconButton
            icon={RefreshCw}
            label="Reload chatbot"
            onClick={() => reload((n) => n + 1)}
          />
        </span>
      }
      bodyClassName="aip-ui ws-chat"
    >
      {query.error ? (
        <Issue error={query.error} onRetry={query.reload} />
      ) : !query.data ? (
        <Busy>챗봇을 불러오고 있습니다</Busy>
      ) : (
        <WithSelection key={generation} {...props} {...query.data} />
      )}
    </WidgetFrame>
  );
}
type Live = Connected & {
  file: AipStudioFile;
  model: NonNullable<React.ComponentProps<typeof ChatPanel>["model"]>;
};
function WithSelection(props: Live) {
  const { file, config } = props;
  const state = useRuntimeState();
  const current = readChatState(state, file, config);
  const key = JSON.stringify([
    file.resource.rid,
    file.version,
    props.saved,
    current.inputs,
    current.sets,
  ]);
  return (
    <>
      {current.labels.length > 0 && (
        <div className="ws-chat-context">
          <Anchor size={13} />
          <span>{current.labels.join(" · ")}</span>
        </div>
      )}
      {current.issues.length ? (
        <div className="ws-chat-empty" role="status">
          <Bot size={30} />
          <strong>{file.name}</strong>
          {current.issues.map((issue) => (
            <p key={issue}>{issue}</p>
          ))}
        </div>
      ) : (
        <LiveConversation key={key} {...props} bound={current} />
      )}
    </>
  );
}

function LiveConversation({
  file,
  config,
  saved,
  model,
  bound,
}: Live & { bound: ReturnType<typeof readChatState> }) {
  const [result, show] = useState<AipSessionView>();
  const [resumed, resume] = useState<{
    view: AipSessionView;
    generation: number;
  }>();
  const state = useRuntimeState();
  const dispatch = useRuntimeDispatch();
  const last = useRef(new Map<string, string | number | boolean>());
  const external = config.textbox
    ? state.variableInput?.[config.textbox]
    : undefined;
  function copy(next: AipSessionView) {
    if (next.session.origin !== "workshop" || next.isHistorical) return;
    show(next);
    const values = outputs(next, file, config);
    for (const [id, value] of values) {
      if (last.current.get(id) !== value)
        dispatch({ type: "setVariable", id, value });
    }
    last.current = values;
  }
  function text(value: string) {
    if (config.textbox)
      dispatch({ type: "setVariable", id: config.textbox, value });
  }
  return (
    <>
      <ChatPanel
        key={resumed?.generation ?? 0}
        initial={resumed?.view}
        controls={(busy) => (
          <ChatbotSessions
            busy={busy}
            saved={saved}
            file={file}
            bound={bound}
            result={result}
            open={(view) => {
              last.current = outputs(view, file, config);
              show(view);
              resume((prev) => ({
                view,
                generation: (prev?.generation ?? 0) + 1,
              }));
            }}
          />
        )}
        welcomeText={
          bound.labels.length
            ? "선택한 항목이 연결되었습니다. 궁금한 내용을 물어보세요."
            : undefined
        }
        origin="workshop"
        file={file}
        isViewer
        model={model}
        workshop={saved}
        boundInputs={bound.inputs}
        boundSelections={bound.sets}
        onChange={copy}
        onReset={() => {
          show(undefined);
          last.current.clear();
        }}
        externalMessage={external}
        onTextChange={text}
        hint={
          config.textbox
            ? "연결된 입력 위젯에서 값을 선택하면 질문을 전송합니다."
            : undefined
        }
      />
      {config.showReasoning && result && (
        <details className="ws-chat-trace">
          <summary>
            <Lightbulb size={13} />
            Reasoning · 실행 기록
          </summary>
          <ExecutionTrace view={result} />
        </details>
      )}
    </>
  );
}
