import { useState } from "react";
import {
  Bot,
  CircleArrowDown,
  CircleArrowUp,
  FileText,
  FolderOpen,
  History,
  Lightbulb,
  MessagesSquare,
  PanelLeft,
  PanelRight,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import type {
  AipModelChoice,
  AipSessionView,
  ResourceItem,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useScreenQuery } from "@/lib/use-screen-query";
import { Busy, IconButton, Issue } from "../studio/common";
import { ChatPanel } from "../studio/ChatPanel";
import { ExecutionTrace } from "../studio/Trace";
import { Configuration } from "./Configuration";
import { Documents, useCatalog } from "./Documents";
import { exportThread } from "./export";
import type { Config, Prefs } from "./use-options";
import "../studio/inspector.css";

type Props = {
  config: Config;
  models: AipModelChoice[];
  bots: ResourceItem[];
  initial?: AipSessionView;
  defaults: Prefs;
  panel: boolean;
  toggle: () => void;
  start: (next?: Config) => void;
  onView: (view: AipSessionView) => void;
};

export function ThreadRoom({
  config,
  models,
  bots,
  initial,
  defaults,
  panel,
  toggle,
  start,
  onView,
}: Props) {
  const client = useFoundryLiteClient();
  const [options, configure] = useState(config);
  const [view, set] = useState(initial);
  const [menu, display] = useState<"model" | "chatbot" | null>(null);
  const [upload, uploading] = useState(false);
  const [working, mark] = useState(false);
  const [exporting, download] = useState(false);
  const [failure, fail] = useState<unknown>(null);
  const [side, show] = useState(
    () => !window.matchMedia("(max-width: 760px)").matches,
  );
  const [trace, inspect] = useState(false);
  const ref = options.bot || "_threads";
  const mode = ref === "_threads";
  const catalog = useCatalog();
  const file = useScreenQuery(
    ["thread-file", client.requestContext, ref, initial?.session.version],
    async () => {
      const result = await client.aip.studio.get(ref, {
        version: initial?.session.version ?? undefined,
      });
      if (result.kind === "logic") throw Error("대화 파일을 선택하세요.");
      return result;
    },
  );
  const alias = mode ? options.alias : file.data?.model.alias;
  const model = models.find((m) => m.alias === alias);
  const locked = working || !!view;
  const pdf = options.pdfContext;
  const hasDocs = !!pdf.versionIds.length;
  const tools = !(view?.session.status === "running" || working);
  function patch(change: Partial<Config>) {
    if (!locked) configure((old) => ({ ...old, ...change }));
  }
  async function save(type: "json" | "pdf") {
    if (!view || exporting) return;
    download(true);
    fail(null);
    try {
      const current = await client.aip.studio.session(view.session.id);
      if (
        current.session.origin !== "threads" ||
        current.session.id !== view.session.id
      )
        throw Error("대화를 확인할 수 없습니다.");
      await exportThread(current, type);
    } catch (e) {
      fail(e);
    } finally {
      download(false);
    }
  }
  const forModel = {
    pdfContext: pdf,
    temperature: options.temperature,
    instructions: options.instructions,
  };
  const waiting = file.isLoading || !model;
  return (
    <>
      <div className="threads-bar aip-row">
        <MessagesSquare size={19} />
        <strong>AIP Threads</strong>
        <span className="aip-end" />
        {mode && !locked ? (
          <button
            className="aip-quiet"
            disabled={!catalog.data || pdf.versionIds.length >= 8}
            onClick={() => {
              uploading(true);
              inspect(false);
              show(true);
            }}
          >
            <CircleArrowUp size={15} />
            Upload documents
          </button>
        ) : (
          <button className="aip-quiet" onClick={() => start(options)}>
            <History size={14} />
            같은 설정으로 시작
          </button>
        )}
      </div>
      <section className="thread-interaction">
        <div className="thread-actions">
          <div className="aip-row">
            <IconButton
              icon={PanelLeft}
              label="Toggle thread history"
              aria-pressed={panel}
              onClick={toggle}
            />
            <IconButton
              icon={Plus}
              label="New thread"
              onClick={() => start()}
            />
            <details className="threads-export">
              <summary title="Export" aria-label="Export">
                <CircleArrowDown size={16} />
              </summary>
              <div>
                <strong>Export</strong>
                {(["json", "pdf"] as const).map((type) => (
                  <button
                    key={type}
                    className="aip-quiet"
                    disabled={
                      !tools || exporting || !view || view.session.revision < 2
                    }
                    onClick={(e) => {
                      e.currentTarget
                        .closest("details")
                        ?.removeAttribute("open");
                      void save(type);
                    }}
                  >
                    Download {type.toUpperCase()}
                  </button>
                ))}
              </div>
            </details>
          </div>
          <Configuration
            open={menu}
            show={display}
            file={file.data ?? undefined}
            options={options}
            patch={patch}
            models={models}
            bots={bots}
            defaults={defaults}
            locked={locked}
            copy={() => start(options)}
          />
          <div className="aip-row">
            <IconButton
              icon={PanelRight}
              label="Toggle context panel"
              aria-pressed={side}
              onClick={() => show(!side)}
            />
          </div>
        </div>
        <Issue error={failure} onClose={() => fail(null)} />
        {file.error ? (
          <Issue error={file.error} onRetry={file.reload} />
        ) : file.isLoading ? (
          <Busy />
        ) : (
          file.data && (
            <>
              {!model && (
                <div className="aip-warn">
                  모델에 접근할 수 없습니다. 새 대화에서 다른 모델을 선택하세요.
                </div>
              )}
              <ChatPanel
                key={ref}
                origin="threads"
                isViewer
                model={model}
                file={file.data}
                initial={initial}
                modelAlias={mode ? alias : undefined}
                unavailable={waiting}
                thread={{
                  retention: options.retention,
                  ...(mode ? forModel : {}),
                }}
                onReset={() => start()}
                onChange={(next) => {
                  set(next);
                  onView(next);
                }}
                onPending={mark}
                welcome={
                  mode ? (
                    <div className="threads-welcome">
                      <div>
                        <Sparkles size={20} />
                      </div>
                      <h2>
                        {hasDocs
                          ? "Explore documents"
                          : "Get answers from your organization’s data"}
                      </h2>
                      <p>
                        {hasDocs
                          ? "선택한 PDF에서 궁금한 내용을 물어보세요."
                          : "문서를 올리거나 이미 만든 챗봇을 선택해 대화를 시작하세요."}
                      </p>
                      {!hasDocs && (
                        <div className="thread-starters">
                          {bots.slice(0, 2).map((bot) => (
                            <button
                              key={bot.rid}
                              onClick={() => patch({ bot: bot.sourceRef })}
                            >
                              <Bot size={22} />
                              <span>
                                <b>{bot.displayName}</b>
                                <small>
                                  AIP Chatbot · v
                                  {Number(bot.metadata.publishedVersion)}
                                </small>
                              </span>
                            </button>
                          ))}
                          <button
                            className="pick"
                            onClick={() => display("chatbot")}
                          >
                            <Plus size={15} />
                            Select an AIP Chatbot
                          </button>
                          <button
                            className="pick"
                            onClick={() => {
                              inspect(false);
                              show(true);
                            }}
                          >
                            <FolderOpen size={15} />
                            Documents
                          </button>
                        </div>
                      )}
                    </div>
                  ) : undefined
                }
              />
            </>
          )
        )}
      </section>
      {side && (
        <section className="threads-right" aria-label="Thread context">
          <div className="aip-row threads-switch">
            {mode && (
              <button aria-pressed={!trace} onClick={() => inspect(false)}>
                <FileText size={14} />
                Documents
              </button>
            )}
            <button aria-pressed={trace || !mode} onClick={() => inspect(true)}>
              <Lightbulb size={14} />
              Reasoning
            </button>
            <span className="aip-end" />
            <IconButton
              icon={X}
              label="Close context"
              onClick={() => show(false)}
            />
          </div>
          {mode && !trace ? (
            <Documents
              catalog={catalog}
              context={pdf}
              set={(pdfContext) => patch({ pdfContext })}
              locked={locked}
              pinned={view?.events[0]?.data.pdfDocuments}
              upload={upload}
              uploading={uploading}
            />
          ) : (
            <div className="thread-trace">
              <strong>Execution trace</strong>
              <p>
                모델이 읽은 자료와 호출 시간 등 확인할 수 있는 실행 기록입니다.
              </p>
              {view ? (
                <>
                  <ExecutionTrace view={view} />
                  {view.events
                    .filter((e) => e.type === "assistantMessage")
                    .map((e) => (
                      <div key={e.sequence} className="thread-sources">
                        <b>
                          답변 {e.sequence} · {e.data.sources?.length ?? 0}개
                          자료
                        </b>
                        {e.data.sources?.map((s) => (
                          <p key={s.contextId}>
                            {s.pdf
                              ? s.pdf.title + " · " + s.pdf.page + "쪽"
                              : s.ref}{" "}
                            · {s.method}
                          </p>
                        ))}
                      </div>
                    ))}
                </>
              ) : (
                <p>첫 질문을 보내면 실행 기록이 여기에 표시됩니다.</p>
              )}
            </div>
          )}
        </section>
      )}
    </>
  );
}
