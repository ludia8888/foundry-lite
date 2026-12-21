import { Component, useEffect, useState, type ReactNode } from "react";
import { useParams, Link } from "react-router";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import type { AipLogicFile } from "@foundry-lite/sdk";
import {
  Bug,
  ChevronsLeftRight,
  CircleAlert,
  History,
  ListChecks,
  PanelRight,
  Play,
  Settings2,
  Waypoints,
  ChartNoAxesColumn,
} from "lucide-react";
import { logicHome } from "@/lib/aip-paths";
import { useScreenQuery } from "@/lib/use-screen-query";
import { Busy, IconButton, Issue, Modal, CodeView } from "../studio/common";
import { FileDialog } from "../studio/FileDialog";
import { LogicLibrary } from "./LogicLibrary";
import { useLogicFile, type Editor } from "./use-function";
import { useRuns, type Runner } from "./use-runs";
import { TestsPanel } from "./TestsPanel";
import { Canvas } from "./Canvas";
import { RunPanel } from "./RunPanel";
import { Debugger } from "./Debugger";
import { HistoryPanel, VersionsPanel, SettingsPanel } from "./Panels";
import "../studio/studio.css";
import "./logic.css";
import "./blocks.css";
import "./run.css";

import { Toolbar } from "./Toolbar";

const panels = [
  { id: "run", title: "Run", icon: Play },
  { id: "tests", title: "Unit tests", icon: ListChecks },
  { id: "history", title: "Run history", icon: ChartNoAxesColumn },
  { id: "versions", title: "Version history", icon: History },
  { id: "settings", title: "Settings", icon: Settings2 },
] as const;
export type Panel = (typeof panels)[number]["id"];
type Screen = "edit" | "details" | "debug";
export type Dialog =
  | "new"
  | "copy"
  | "publish"
  | "reload"
  | "definition"
  | "settings"
  | "note";

export default function LogicPage() {
  const { ref } = useParams();
  const client = useFoundryLiteClient();
  const file = useScreenQuery(
    ["logic", client.requestContext, ref],
    async () => {
      const item = await client.aip.studio.get(ref!);
      if (item.kind !== "logic") throw Error("AIP Logic 파일을 선택하세요.");
      return item;
    },
    { enabled: !!ref },
  );
  const identity = JSON.stringify([client.requestContext, ref]);
  return (
    <div className="aip-ui aip-workspace lg-page" key={identity}>
      {!ref ? (
        <LogicLibrary />
      ) : file.isLoading ? (
        <Busy />
      ) : file.data ? (
        <Workspace file={file.data} refresh={file.reload} />
      ) : (
        <>
          <header className="lg-toolbar">
            <Link to={logicHome}>AIP Logic</Link>
          </header>
          <Issue error={file.error} onRetry={file.reload} />
        </>
      )}
    </div>
  );
}
class RecoverFile extends Component<
  { children: ReactNode; onOpen: () => void },
  { bad: boolean }
> {
  state = { bad: false };
  static getDerivedStateFromError() {
    return { bad: true };
  }
  render() {
    return this.state.bad ? (
      <div className="lg-empty">
        <CircleAlert />
        블록 형식을 열 수 없습니다.
        <button className="aip-btn" onClick={this.props.onOpen}>
          저장된 정의 확인
        </button>
      </div>
    ) : (
      this.props.children
    );
  }
}
function Workspace({
  file,
  refresh,
}: {
  file: AipLogicFile;
  refresh: () => Promise<void>;
}) {
  const editor = useLogicFile(file);
  const runs = useRuns(editor);
  const { editable, dirty, current, definition } = editor;
  const release = editor.file.isPublished;
  const [panel, pick] = useState<Panel>("run");
  const [dialog, open] = useState<Dialog>();
  const [screen, focus] = useState<Screen>(release ? "details" : "edit");
  const [wide, expand] = useState(false);
  const [started, setStarted] = useState(false);
  const [note, write] = useState("");
  const disabled = editor.saving || runs.pending || runs.stopping;
  function select(p: Panel) {
    pick(p);
    focus("details");
    expand(false);
  }
  function run() {
    select("run");
    void runs.start();
  }
  function close() {
    open(undefined);
  }
  useEffect(() => {
    function command(e: KeyboardEvent) {
      if (dialog || (!e.metaKey && !e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === "s") {
        e.preventDefault();
        if (editable && !disabled) void editor.save();
      }
      if (e.shiftKey && key === "d") {
        e.preventDefault();
        if (!disabled && !editor.problems.length) run();
      }
      if (
        key === "z" &&
        editable &&
        !(
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement
        )
      ) {
        e.preventDefault();
        if (!disabled) e.shiftKey ? editor.redo() : editor.undo();
      }
    }
    window.addEventListener("keydown", command);
    return () => window.removeEventListener("keydown", command);
  });
  useEffect(() => {
    function dismiss(e: Event) {
      document
        .querySelectorAll<HTMLDetailsElement>(
          ".lg-page details.aip-popup[open]",
        )
        .forEach((node) => {
          if (
            e instanceof KeyboardEvent
              ? e.key === "Escape"
              : !node.contains(e.target as Node)
          )
            node.open = false;
        });
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", dismiss);
    };
  }, []);
  function publish() {
    if (dirty || editor.problems.length) {
      editor.fail("블록 설정을 마치고 먼저 저장하세요.");
      return;
    }
    if (runs.tests.missing.length) {
      select("tests");
      editor.fail("현재 버전의 모든 시험을 통과한 뒤 게시할 수 있습니다.");
      return;
    }
    open("publish");
  }
  function showDebug() {
    runs.debuggerOpen(true);
    focus("debug");
    expand(false);
  }
  const side = { editor, runs, select, showDebug };
  function saveTest() {
    setStarted(true);
    select("tests");
  }
  function inspect(path: string) {
    if (window.matchMedia("(max-width:1120px)").matches)
      runs.debuggerOpen(false);
    focus("edit");
    requestAnimationFrame(() => {
      const name = path.split(/[.\[]/)[0];
      const block = document.getElementById("logic-" + name);
      if (!block) return;
      block.scrollIntoView({ block: "center", behavior: "smooth" });
      block.focus({ preventScroll: true });
    });
  }
  const liveDebug = runs.debug && runs.result?.canDebug && !wide;
  const showScreen = screen === "debug" && !liveDebug ? "details" : screen;
  return (
    <>
      <Toolbar
        {...side}
        open={open}
        disabled={disabled}
        publish={publish}
        refresh={refresh}
      />
      <div className="lg-mobile-tabs">
        <button
          aria-pressed={showScreen === "edit"}
          onClick={() => focus("edit")}
        >
          <Waypoints size={14} />
          Function
        </button>
        <button
          disabled={!runs.result?.canDebug}
          aria-pressed={showScreen === "debug"}
          onClick={showDebug}
        >
          <Bug size={14} />
          Debugger
        </button>
        <button
          aria-pressed={showScreen === "details"}
          onClick={() => {
            expand(false);
            focus("details");
          }}
        >
          <PanelRight size={14} />
          {panels.find((p) => p.id === panel)?.title}
        </button>
      </div>
      <Issue error={editor.error} onClose={() => editor.fail(null)} />
      <div
        className="lg-layout"
        data-screen={showScreen}
        data-wide={wide}
        data-debug={!!liveDebug}
      >
        <RecoverFile key={editor.v} onOpen={() => open("definition")}>
          <Canvas
            editor={editor}
            disabled={disabled}
            versions={() => select("versions")}
            run={run}
          />
        </RecoverFile>
        {liveDebug && (
          <Debugger
            editor={editor}
            result={runs.result!}
            close={() => {
              runs.debuggerOpen(false);
              focus("details");
            }}
            inspect={inspect}
          />
        )}
        <aside className="lg-side" aria-label="Function details">
          <nav aria-label="Logic tools">
            {panels
              .filter((p) => editor.file.canReviewSource || p.id !== "tests")
              .map((item) => (
                <IconButton
                  key={item.id}
                  label={item.title}
                  icon={item.icon}
                  aria-pressed={!wide && panel === item.id}
                  onClick={() => select(item.id)}
                />
              ))}
            <span className="lg-flex" />
            {runs.result?.canDebug && (
              <IconButton
                label="Toggle debugger"
                className="lg-desktop"
                icon={Bug}
                aria-pressed={!!liveDebug}
                onClick={() => {
                  expand(false);
                  if (
                    liveDebug &&
                    !window.matchMedia("(max-width:850px)").matches
                  ) {
                    runs.debuggerOpen(false);
                    focus("details");
                  } else showDebug();
                }}
              />
            )}
            <IconButton
              className="lg-desktop"
              icon={ChevronsLeftRight}
              label="Toggle canvas width"
              aria-pressed={wide}
              onClick={() => expand((x) => !x)}
            />
          </nav>
          <div className="lg-deck">
            <Issue error={runs.error} onClose={() => runs.fail(null)} />
            {panel === "run" && <RunPanel {...side} saveTest={saveTest} />}
            {panel === "tests" && (
              <TestsPanel
                {...side}
                capture={started}
                doneCapture={() => setStarted(false)}
              />
            )}
            {panel === "history" && <HistoryPanel {...side} />}
            {panel === "versions" && <VersionsPanel {...side} />}
            {panel === "settings" && <SettingsPanel {...side} />}
          </div>
        </aside>
      </div>
      {dialog === "publish" && (
        <FileDialog kind="logic" source={editor.file} close={close} />
      )}
      {dialog === "new" && <FileDialog kind="logic" close={close} />}
      {dialog === "copy" && editor.file.canReviewSource && (
        <FileDialog
          kind="logic"
          source={editor.file}
          copy={definition}
          close={close}
        />
      )}
      {dialog === "definition" && (
        <Modal title="Function definition" onClose={close} wide>
          <CodeView
            value={
              editor.file.canReviewSource ? definition : editor.file.definition
            }
          />
        </Modal>
      )}
      {dialog === "reload" && (
        <Modal
          title="저장된 최신 버전을 불러올까요?"
          detail="저장하지 않은 변경 사항은 사라집니다."
          onClose={close}
        >
          <div className="aip-row justify-end">
            <button className="aip-btn" onClick={close}>
              취소
            </button>
            <button
              className="aip-btn primary"
              onClick={() => {
                close();
                runs.clear();
                void editor.reload();
              }}
            >
              불러오기
            </button>
          </div>
        </Modal>
      )}
      {dialog === "note" && (
        <Modal title="Save a version" onClose={close} detail={current.name}>
          <label>
            Version description
            <textarea
              maxLength={500}
              value={note}
              onChange={(e) => write(e.target.value)}
              autoFocus
            />
          </label>
          <button
            className="aip-btn primary"
            onClick={() => {
              void editor.save(note);
              close();
              write("");
            }}
          >
            Save
          </button>
        </Modal>
      )}
    </>
  );
}
export type SideProps = {
  editor: Editor;
  runs: Runner;
  select: (p: Panel) => void;
  showDebug: () => void;
};
