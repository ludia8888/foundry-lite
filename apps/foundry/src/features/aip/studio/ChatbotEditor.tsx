import { useState, type ComponentType } from "react";
import {
  BarChart3,
  Bot,
  Box,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  CircleCheck,
  Cpu,
  Database,
  History,
  MessagesSquare,
  MinusCircle,
  PanelLeft,
  PlusCircle,
  Search,
  Variable,
  Workflow,
} from "lucide-react";
import type { AipAgentDefinition } from "@foundry-lite/sdk";
import type { Editor } from "./use-draft";
import { PromptEditor } from "./PromptEditor";
import { AgentFields } from "./AgentFields";
import { ModelPicker } from "./ModelPicker";
import { IconButton, Issue } from "./common";
import { ChatPanel } from "./ChatPanel";
import { useVisitedChatbot } from "./ChatbotHome";
import { ChatbotUsage } from "./ChatbotUsage";
import { PdfConfiguration } from "../threads/Documents";

const tabs = [
  ["Chatbot configuration", PanelLeft],
  ["Context", Search],
  ["Model information", Cpu],
  ["Application state", Variable],
  ["Conversation settings", MessagesSquare],
  ["Monitoring", BarChart3],
  ["Usage", Workflow],
  ["Version history", History],
] as const;
type Tab = (typeof tabs)[number][0];
type Props = {
  editor: Editor;
  header: ComponentType<{
    editor: Editor;
    preview: boolean;
    toggle: () => void;
  }>;
  history: ComponentType<{ editor: Editor; back: () => void }>;
};

export function ChatbotEditor({
  editor,
  header: Header,
  history: HistoryPanel,
}: Props) {
  const [tab, select] = useState<Tab>("Chatbot configuration");
  const [fold, setFold] = useState(false);
  const [viewer, view] = useState(false);
  const [focus, show] = useState<"edit" | "preview">("edit");
  const { base, current, d, dirty, problems, busy } = editor;
  useVisitedChatbot(base.resource.id);
  const active: AipAgentDefinition = {
    ...d,
    suggestions: d.suggestions?.map((s) => s.trim()).filter(Boolean),
    initialMessage: d.initialMessage?.trim() || undefined,
  };
  const file = { ...base, ...current, definition: active };
  function choose(name: Tab) {
    select(name);
    setFold(false);
    show("edit");
  }
  return (
    <>
      <Header
        editor={editor}
        preview={viewer}
        toggle={() => {
          view(!viewer);
          show(viewer ? "edit" : "preview");
        }}
      />
      {!viewer && (
        <div className="bot-mobile aip-tabs">
          <button aria-pressed={focus === "edit"} onClick={() => show("edit")}>
            Configuration
          </button>
          <button
            aria-pressed={focus === "preview"}
            onClick={() => show("preview")}
          >
            Preview
          </button>
        </div>
      )}
      <div
        className={
          "bot-editor" + (fold ? " folded" : "") + (viewer ? " as-user" : "")
        }
        data-focus={focus}
      >
        {!viewer && (
          <>
            <aside aria-label="Chatbot studio settings" className="bot-rail">
              {tabs.map(([label, Icon]) => (
                <IconButton
                  icon={Icon}
                  key={label}
                  label={label}
                  aria-pressed={tab === label && !fold}
                  onClick={() => choose(label)}
                />
              ))}
              {fold && (
                <IconButton
                  icon={ChevronsRight}
                  label="Expand configuration"
                  onClick={() => setFold(false)}
                />
              )}
            </aside>
            {!fold && (
              <section className="bot-settings">
                <div className="aip-panel-head">
                  {tab}
                  <IconButton
                    className="aip-end"
                    label="Collapse configuration"
                    icon={ChevronsLeft}
                    onClick={() => setFold(true)}
                  />
                </div>
                <div className="bot-settings-scroll" inert={busy} key={tab}>
                  <Issue
                    error={editor.error}
                    onClose={() => editor.setError(null)}
                  />
                  {editor.changedElsewhere && (
                    <div className="aip-warn">
                      다른 창에서 저장했습니다. 내 편집을 복사한 뒤 새 버전을
                      불러오세요.
                    </div>
                  )}
                  {tab === "Chatbot configuration" && (
                    <Setup editor={editor} choose={choose} />
                  )}
                  {tab === "Model information" && <ModelForm editor={editor} />}
                  {tab === "Conversation settings" && (
                    <Starters editor={editor} />
                  )}
                  {tab === "Application state" && (
                    <>
                      <div className="bot-group">
                        <p>
                          사용자가 대화를 시작할 때 전달하는 값입니다.
                          프롬프트에서 <code>{"{{name}}"}</code>으로 참조하세요.
                        </p>
                      </div>
                      <AgentFields
                        editor={editor}
                        slots={["inputs", "variables"]}
                      />
                    </>
                  )}
                  {tab === "Context" && <Context editor={editor} />}
                  {(tab === "Usage" || tab === "Monitoring") && (
                    <ChatbotUsage editor={editor} mode={tab} />
                  )}
                  {tab === "Version history" && (
                    <HistoryPanel
                      editor={editor}
                      back={() => choose("Chatbot configuration")}
                    />
                  )}
                </div>
                {problems.length > 0 && (
                  <details className="bot-checks">
                    <summary>
                      {problems.length}개 설정을 확인하세요{" "}
                      <ChevronDown size={12} />
                    </summary>
                    {problems.map((msg, i) => (
                      <p key={i}>{msg}</p>
                    ))}
                  </details>
                )}
              </section>
            )}
          </>
        )}
        <div className="bot-stage">
          <ChatPanel
            key={base.revision}
            file={file}
            origin="preview"
            model={editor.model}
            isViewer={viewer}
            previewDefinition={dirty ? active : undefined}
            unavailable={problems.length > 0 || busy}
            hint={problems[0]}
          />
        </div>
      </div>
    </>
  );
}

function Setup({
  editor,
  choose,
}: {
  editor: Editor;
  choose: (name: Tab) => void;
}) {
  const { current, patch } = editor;
  const [name, edit] = useState(false);
  return (
    <>
      <div className="bot-group bot-profile">
        <button onClick={() => edit(!name)} aria-expanded={name}>
          <Bot size={24} />
          <strong>{current.name}</strong>
          <ChevronDown className="aip-end" size={14} />
        </button>
        {name && (
          <>
            <label>
              Name
              <input
                value={current.name}
                maxLength={128}
                onChange={(e) => patch({ name: e.target.value })}
              />
            </label>
            <label>
              Description
              <textarea
                value={current.description}
                rows={3}
                maxLength={1500}
                onChange={(e) => patch({ description: e.target.value })}
              />
            </label>
          </>
        )}
      </div>
      <ModelForm editor={editor} compact />
      <div className="bot-group">
        <strong>System prompt</strong>
        <PromptEditor editor={editor} compact />
      </div>
      <div className="bot-group">
        <button className="bot-wide" onClick={() => choose("Context")}>
          <Database size={15} />
          Retrieval context and tools{" "}
          <ChevronsRight className="aip-end" size={14} />
        </button>
        <button
          className="bot-wide"
          onClick={() => choose("Application state")}
        >
          <Variable size={15} />
          Application state <ChevronsRight className="aip-end" size={14} />
        </button>
        <button
          className="bot-wide"
          onClick={() => choose("Conversation settings")}
        >
          <MessagesSquare size={15} />
          Conversation settings <ChevronsRight className="aip-end" size={14} />
        </button>
      </div>
    </>
  );
}
function ModelForm({
  editor,
  compact = false,
}: {
  editor: Editor;
  compact?: boolean;
}) {
  const { d, configure, model } = editor;
  return (
    <>
      <div className="bot-strategy">
        {d.tools?.length ? (
          <>
            <Workflow size={14} /> Native tool calling
          </>
        ) : (
          <>
            <CircleCheck size={14} /> Single completion
          </>
        )}
      </div>
      <div className="bot-group">
        <strong>Model</strong>
        <ModelPicker editor={editor} />
        <Issue error={editor.modelError} />
        {!compact && model && (
          <>
            <p>
              {model.provider} · {model.revision}
            </p>
            <p>Context window · {model.contextLimit.toLocaleString()} tokens</p>
            <label>
              Max output tokens
              <input
                type="number"
                min={1}
                max={Math.min(8192, model.outputLimit)}
                value={d.maxOutputTokens ?? Math.min(512, model.outputLimit)}
                onChange={(e) =>
                  configure({ maxOutputTokens: Number(e.target.value) })
                }
              />
            </label>
          </>
        )}
        <label>
          Temperature · {(d.temperature ?? 0).toFixed(2)}
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={d.temperature ?? 0}
            onChange={(e) => configure({ temperature: Number(e.target.value) })}
          />
        </label>
      </div>
    </>
  );
}

function Context({ editor }: { editor: Editor }) {
  const { configure, d } = editor;
  return (
    <>
      <div className="bot-group">
        <strong>Retrieval context</strong>
        <div className="bot-wide">
          <Box size={15} />
          Ontology context
        </div>
        <p>
          대화 시작 시 권한이 있는 객체와 속성만 읽습니다. 질문마다 문서도
          검색할 수 있습니다.
        </p>
        <label className="aip-check">
          <input
            type="checkbox"
            checked={!!d.searchDocuments}
            disabled={!!d.pdfContext?.versionIds.length}
            onChange={(e) => configure({ searchDocuments: e.target.checked })}
          />
          Document context
        </label>
        {!d.searchDocuments && (
          <PdfConfiguration
            value={d.pdfContext}
            configure={(pdfContext) => configure({ pdfContext })}
          />
        )}
        <label className="aip-check">
          <input
            type="checkbox"
            checked={!!d.citations}
            onChange={(e) => configure({ citations: e.target.checked })}
          />
          Citations
        </label>
      </div>
      <AgentFields editor={editor} slots={["variables", "tools"]} />
    </>
  );
}

function Starters({ editor: { d, configure } }: { editor: Editor }) {
  const list = d.suggestions ?? [];
  const set = (suggestions: string[]) => configure({ suggestions });
  return (
    <>
      <div className="bot-group">
        <strong>Conversation starters</strong>
        <label>
          Welcome message
          <textarea
            rows={3}
            maxLength={2000}
            value={d.welcomeMessage ?? ""}
            onChange={(e) => configure({ welcomeMessage: e.target.value })}
          />
        </label>
        <label>
          Input placeholder
          <input
            maxLength={300}
            value={d.placeholder ?? ""}
            onChange={(e) => configure({ placeholder: e.target.value })}
            placeholder="Ask a question…"
          />
        </label>
      </div>
      <div className="bot-group">
        <strong>Suggested prompts</strong>
        <p>처음 대화를 시작할 때 선택할 수 있는 질문입니다.</p>
        {list.map((s, i) => (
          <div key={i} className="aip-row">
            <input
              value={s}
              aria-label={"Suggested prompt " + (i + 1)}
              maxLength={500}
              onChange={(e) =>
                set(list.map((old, n) => (n === i ? e.target.value : old)))
              }
            />
            <IconButton
              icon={MinusCircle}
              label={"Remove suggested prompt " + (i + 1)}
              onClick={() => set(list.filter((_, n) => n !== i))}
            />
          </div>
        ))}
        <div className="aip-row">
          <button
            className="aip-btn"
            disabled={list.length >= 10}
            onClick={() => set([...list, ""])}
          >
            <PlusCircle size={15} />
            Add suggested prompt
          </button>
          <span className="aip-end aip-dim">{list.length}/10 prompts</span>
        </div>
      </div>
      <div className="bot-group">
        <label>
          Initial message
          <textarea
            rows={2}
            maxLength={8000}
            value={d.initialMessage ?? ""}
            onChange={(e) => configure({ initialMessage: e.target.value })}
          />
        </label>
        <p>입력하면 대화 시작 시 지정한 첫 질문을 사용합니다.</p>
      </div>
    </>
  );
}
