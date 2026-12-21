import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUp,
  CircleAlert,
  CopyPlus,
  ExternalLink,
  History,
  PanelRight,
  Redo2,
  Save,
  Share2,
  SlidersVertical,
  Sparkles,
  Undo2,
} from "lucide-react";
import { managerHome } from "@/lib/aip-paths";
import { ChatbotEditor } from "./ChatbotEditor";
import { AgentFields } from "./AgentFields";
import { FileDialog, Favorite, type EditableFile } from "./FileDialog";
import {
  Busy,
  Copy,
  IconButton,
  Issue,
  Mark,
  Modal,
  fileUrl,
  modes,
  timeLabel,
} from "./common";
import { type Editor, useDraft } from "./use-draft";
import { ModelPicker } from "./ModelPicker";
import { PromptEditor } from "./PromptEditor";
import { Conversation } from "./Conversation";

export function Builder({
  file,
  refresh,
}: {
  file: EditableFile;
  refresh: () => Promise<void>;
}) {
  const editor = useDraft(file, refresh);
  const { base, current, problems, patch, busy } = editor;
  const [preview, showPreview] = useState(true);
  const [mobile, panel] = useState<"setup" | "write" | "preview">("write");
  const [history, showHistory] = useState(false);
  const [issues, expand] = useState(false);
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        e.isComposing ||
        document.querySelector("[role=dialog]") ||
        !(e.metaKey || e.ctrlKey)
      )
        return;
      if (e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (!busy && editor.dirty) void editor.save();
      }
      if (e.key.toLowerCase() === "z" && !busy) {
        e.preventDefault();
        if (e.shiftKey) editor.redo();
        else editor.undo();
      }
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, [editor, busy]);
  if (file.kind === "chatbot")
    return (
      <ChatbotEditor
        editor={editor}
        header={BuilderHeader}
        history={VersionHistory}
      />
    );
  return (
    <>
      <BuilderHeader
        editor={editor}
        preview={preview}
        toggle={() => showPreview(!preview)}
      />
      <div className="aip-tabs aip-mobile-tabs">
        <button
          aria-pressed={mobile === "setup"}
          onClick={() => panel("setup")}
        >
          Configuration
        </button>
        <button
          aria-pressed={mobile === "write"}
          onClick={() => panel("write")}
        >
          Prompt
        </button>
        <button
          aria-pressed={mobile === "preview"}
          onClick={() => {
            showPreview(true);
            panel("preview");
          }}
        >
          Preview
        </button>
      </div>
      <div
        className={"aip-builder " + (preview ? "" : "no-preview")}
        data-panel={mobile}
      >
        <aside className="aip-tools">
          <IconButton
            icon={SlidersVertical}
            label="Configuration"
            aria-pressed={!history}
            onClick={() => showHistory(false)}
          />
          <IconButton
            icon={History}
            label="Version history"
            aria-pressed={history}
            onClick={() => showHistory(true)}
          />
        </aside>
        <aside className="aip-config" inert={busy}>
          {history ? (
            <VersionHistory editor={editor} back={() => showHistory(false)} />
          ) : (
            <AgentFields editor={editor} />
          )}
        </aside>
        <section className="aip-editor" inert={busy}>
          <div className="aip-title">
            <div className="aip-ident">
              <input
                aria-label="Agent name"
                maxLength={128}
                value={current.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
              <input
                aria-label="Description"
                maxLength={1500}
                placeholder="Add a description…"
                value={current.description}
                onChange={(e) => patch({ description: e.target.value })}
              />
            </div>
            <ModelPicker editor={editor} />
          </div>
          <Issue error={editor.error} onClose={() => editor.setError(null)} />
          {editor.changedElsewhere && (
            <div className="aip-warn">
              새 버전이 있습니다. 내 편집 내용을 복사하거나 최신 버전을
              불러오세요.
            </div>
          )}
          <div className="aip-edit-body">
            <PromptEditor editor={editor} />
          </div>
          <div className="aip-problems">
            <button onClick={() => expand(!issues)} aria-expanded={issues}>
              {problems.length ? (
                <CircleAlert size={14} className="text-orange-600" />
              ) : (
                <Check size={15} className="text-green-600" />
              )}
              Problems {problems.length > 0 && "(" + problems.length + ")"}
              <ChevronsUp
                className={"aip-end " + (issues ? "rotate-180" : "")}
                size={14}
              />
            </button>
            {issues &&
              (problems.length ? (
                problems.map((p) => <p key={p}>{p}</p>)
              ) : (
                <p>확인된 구성 문제가 없습니다.</p>
              ))}
          </div>
        </section>
        {preview && (
          <aside className="aip-preview">
            <Conversation
              file={base}
              origin="preview"
              key={base.revision}
              dirty={editor.dirty}
              unavailable={problems.length > 0 || busy}
              onSave={() => editor.save()}
              onHide={() => {
                showPreview(false);
                panel("write");
              }}
            />
          </aside>
        )}
      </div>
    </>
  );
}

function VersionHistory({
  editor,
  back,
}: {
  editor: Editor;
  back: () => void;
}) {
  return (
    <>
      <div className="aip-panel-head">
        <History size={15} />
        Version history
      </div>
      <div className="aip-history">
        {editor.base.history.map((rev) => (
          <div key={rev.revision}>
            <strong>Revision {rev.revision}</strong>
            <p>
              {timeLabel(rev.createdAt)} · {rev.author}
            </p>
            {rev.note && <p>{rev.note}</p>}
            {rev.revision !== editor.base.revision && (
              <button
                className="aip-link"
                onClick={async () => {
                  await editor.revert(rev.revision);
                  back();
                }}
              >
                Restore as draft
              </button>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

function BuilderHeader({
  editor,
  preview,
  toggle,
}: {
  editor: Editor;
  preview: boolean;
  toggle: () => void;
}) {
  const { current, base, file, dirty, save, busy, problems } = editor;
  const [dialog, show] = useState<
    "save" | "publish" | "copy" | "reload" | "share" | null
  >(null);
  const [note, setNote] = useState("");
  const release = file.publications[0];
  const chatbot = file.kind === "chatbot";
  const menu = useRef<HTMLDetailsElement>(null);
  const close = () => show(null);
  const showMenu = (value: typeof dialog) => {
    show(value);
    if (menu.current) menu.current.open = false;
  };
  return (
    <>
      <header className="aip-header builder">
        <Mark />
        <div className="aip-crumbs">
          <div className="aip-row">
            <Link to={modes[file.kind].path}>{modes[file.kind].name}</Link>
            <ChevronRight size={12} />
            <strong title={current.name}>{current.name}</strong>
            {dirty && <span className="aip-dot" title="Unsaved changes" />}
            <Favorite item={file.resource} after={editor.refresh} />
          </div>
          <div className="aip-row">
            <details ref={menu} className="aip-popup">
              <summary>
                File <ChevronDown size={11} />
              </summary>
              <div className="aip-menu">
                <button onClick={() => showMenu("copy")}>
                  <CopyPlus size={14} />
                  Save as…
                </button>
                <button onClick={() => showMenu("reload")}>
                  Reload latest
                </button>
                <Link
                  to={
                    "/projects?projectId=" +
                    encodeURIComponent(base.resource.projectId) +
                    "&rid=" +
                    encodeURIComponent(base.resource.rid)
                  }
                >
                  Open in Files
                </Link>
              </div>
            </details>
            <a
              href={
                file.kind === "chatbot"
                  ? "https://www.palantir.com/docs/foundry/chatbot-studio/getting-started/"
                  : "https://www.palantir.com/docs/foundry/agent-builder/getting-started/"
              }
              rel="noopener noreferrer"
              target="_blank"
              title="공개 사용 안내"
            >
              <BookOpen size={12} />
              Help
            </a>
            <span className="aip-dim">Revision {base.revision}</span>
          </div>
        </div>
        <div className="aip-row aip-h-actions">
          {busy && <Busy>저장 중</Busy>}
          <IconButton
            icon={Undo2}
            label="Undo"
            disabled={!editor.canUndo || busy}
            onClick={editor.undo}
          />
          <IconButton
            icon={Redo2}
            label="Redo"
            disabled={!editor.canRedo || busy}
            onClick={editor.redo}
          />
          <i />
          {chatbot ? (
            <details className="aip-popup bot-view">
              <summary className="aip-btn">
                View <ChevronDown size={13} />
              </summary>
              <div className="aip-menu">
                <button
                  onClick={(event) => {
                    toggle();
                    event.currentTarget
                      .closest("details")
                      ?.removeAttribute("open");
                  }}
                >
                  {preview ? "Edit" : "View as user"}
                </button>
                {file.publications.map((r) => (
                  <Link key={r.id} to={fileUrl(r)}>
                    {r.displayName} · v{Number(r.metadata.publishedVersion)}
                  </Link>
                ))}
              </div>
            </details>
          ) : (
            <Link
              className="aip-btn manager-open"
              to={release ? fileUrl(release) : managerHome}
              title="Open in Agent Manager"
            >
              <Sparkles size={15} color="#846bea" />
              <span>Open in Agent Manager</span>
            </Link>
          )}
          <div className="aip-pair">
            <IconButton
              icon={Save}
              label="Save"
              disabled={!dirty || busy}
              onClick={() => void save()}
            />
            <IconButton
              icon={ChevronDown}
              label="Save options"
              disabled={busy}
              onClick={() => show("save")}
            />
          </div>
          <button
            className="aip-btn primary"
            disabled={busy || dirty || problems.length > 0}
            title={
              dirty ? "먼저 저장하세요" : (problems[0] ?? "저장된 버전 공개")
            }
            onClick={() => show("publish")}
          >
            Publish
          </button>
          <i />
          <button
            className="aip-quiet"
            aria-label="Share"
            onClick={() => show("share")}
          >
            <Share2 size={15} />
            <span>Share</span>
          </button>
          {!chatbot && (
            <IconButton
              icon={PanelRight}
              label="Toggle preview"
              aria-pressed={!preview}
              onClick={toggle}
            />
          )}
        </div>
      </header>
      {dialog === "save" && (
        <Modal title="Save version" onClose={close}>
          <label>
            Version notes
            <textarea
              maxLength={500}
              autoFocus
              placeholder="변경 내용을 기록하세요"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <button
            className="aip-btn primary"
            disabled={busy || !dirty}
            onClick={async () => {
              if (await save(note)) setNote("");
              close();
            }}
          >
            Save
          </button>
        </Modal>
      )}
      {dialog === "reload" && (
        <Modal
          title="Reload latest"
          detail="저장하지 않은 내용은 사라집니다."
          onClose={close}
        >
          <div className="aip-row justify-end">
            <button className="aip-btn" onClick={close}>
              Cancel
            </button>
            <button
              className="aip-btn primary"
              onClick={() => {
                close();
                void editor.revert();
              }}
            >
              Reload
            </button>
          </div>
        </Modal>
      )}
      {dialog === "share" && (
        <Modal
          title="Share"
          detail="링크를 받아도 해당 프로젝트의 접근 권한이 필요합니다."
          onClose={close}
        >
          <div className="aip-row">
            <input aria-label="Link" readOnly value={window.location.href} />
            <Copy text={window.location.href} label="Copy link" />
          </div>
          <Link
            className="aip-link"
            to={
              "/projects?projectId=" +
              encodeURIComponent(base.resource.projectId)
            }
          >
            <ExternalLink size={14} />
            프로젝트 권한 관리
          </Link>
        </Modal>
      )}
      {(dialog === "copy" || dialog === "publish") && (
        <FileDialog
          close={close}
          kind={file.kind}
          source={base}
          copy={dialog === "copy" ? current.definition : undefined}
        />
      )}
    </>
  );
}
