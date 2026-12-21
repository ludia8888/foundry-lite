import { Link } from "react-router";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  LoaderCircle,
  Plus,
  Redo2,
  RefreshCw,
  Save,
  Settings2,
  Undo2,
  Waypoints,
  FolderOpen,
  Files,
  FileInput,
  Code2,
} from "lucide-react";
import { logicHome } from "@/lib/aip-paths";
import { IconButton, timeLabel } from "../studio/common";
import { Favorite } from "../studio/FileDialog";
import type { Dialog, SideProps } from "./LogicPage";

export function Toolbar({
  editor,
  runs,
  open,
  disabled,
  publish,
  select,
  refresh,
}: SideProps & {
  open: (d: Dialog) => void;
  disabled: boolean;
  publish: () => void;
  refresh: () => Promise<void>;
}) {
  const { file, current, editable, dirty } = editor;
  const latest = timeLabel(
    file.history.find((h) => h.revision === file.revision)?.createdAt ??
      file.resource.updatedAt,
  );
  return (
    <header className="lg-toolbar">
      <Link to={logicHome} title="All functions" className="lg-logo">
        <Waypoints size={20} />
      </Link>
      <div className="lg-title">
        <div className="aip-row">
          <Link to={logicHome}>AIP Logic</Link>
          <ChevronRight size={12} />
          <button
            title={current.name}
            className="lg-name"
            onClick={() => select("settings")}
          >
            {current.name}
          </button>
          {!dirty && <Favorite item={file.resource} after={refresh} />}
        </div>
        <div className="aip-row">
          <details className="aip-popup">
            <summary>
              File <ChevronDown size={11} />
            </summary>
            <div
              className="aip-menu"
              onClick={(e) =>
                e.currentTarget.closest("details")?.removeAttribute("open")
              }
            >
              <button onClick={() => open("new")} disabled={dirty}>
                <Plus size={14} />
                New function
              </button>
              {editable && (
                <button disabled={disabled} onClick={() => open("note")}>
                  <Save size={14} />
                  Save with description
                </button>
              )}
              {file.canReviewSource && (
                <button disabled={disabled} onClick={() => open("copy")}>
                  <Files size={14} />
                  Save as…
                </button>
              )}
              <button onClick={() => open("definition")}>
                <Code2 size={14} />
                View definition
              </button>
              <button
                disabled={disabled}
                onClick={() =>
                  dirty ? open("reload") : (runs.clear(), void editor.reload())
                }
              >
                <RefreshCw size={14} />
                Reload
              </button>
              <Link
                to={"/projects?rid=" + encodeURIComponent(file.resource.rid)}
              >
                <FolderOpen size={14} />
                Show in Compass
              </Link>
              {file.isPublished && file.sourceRef && (
                <Link to={logicHome + "/" + file.sourceRef}>
                  <FileInput size={14} />
                  Open source file
                </Link>
              )}
            </div>
          </details>
          <a
            className="lg-help"
            href="https://www.palantir.com/docs/foundry/logic/blocks/"
            target="_blank"
            rel="noreferrer"
          >
            <BookOpen size={12} /> Help
          </a>
          <i />
          <button className="lg-revision" onClick={() => select("versions")}>
            {file.version
              ? "Published v" + file.version
              : "Draft · " + file.revision}
          </button>
          <small className="lg-last">
            {dirty ? "Unsaved changes" : "Last saved " + latest}
          </small>
        </div>
      </div>
      <div className="aip-row lg-actions">
        {editable ? (
          <>
            <IconButton
              icon={Undo2}
              label="Undo"
              disabled={disabled || !editor.canUndo}
              onClick={editor.undo}
            />
            <IconButton
              icon={Redo2}
              label="Redo"
              disabled={disabled || !editor.canRedo}
              onClick={editor.redo}
            />
            <i />
            <button
              className="aip-btn"
              title="Save · Ctrl S"
              disabled={disabled || !dirty}
              onClick={() => void editor.save()}
            >
              {editor.saving ? (
                <LoaderCircle className="animate-spin" size={14} />
              ) : dirty ? (
                <Save size={14} />
              ) : (
                <Check size={14} />
              )}
              {dirty ? "Save" : "Saved"}
            </button>
            <button
              className="aip-btn primary"
              disabled={disabled}
              onClick={publish}
            >
              Publish
            </button>
          </>
        ) : file.sourceRef ? (
          <Link className="aip-btn" to={logicHome + "/" + file.sourceRef}>
            <FileInput size={14} />
            Open draft
          </Link>
        ) : null}
        <IconButton
          icon={Settings2}
          label="Function settings"
          onClick={() => select("settings")}
        />
      </div>
    </header>
  );
}
