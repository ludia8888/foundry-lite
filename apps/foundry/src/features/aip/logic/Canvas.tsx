import { Reserved } from "./VariableName";
import { reservedNames, withInputs } from "./bindings";
import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowDownToLine,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  FileLock2,
  LockKeyhole,
  Waypoints,
} from "lucide-react";
import { IconButton, Issue } from "../studio/common";
import { FieldEditor, VarPill } from "./Fields";
import { visible } from "./values";
import type { Editor } from "./use-function";
import { Sequence } from "./Sequence";

type Props = {
  editor: Editor;
  disabled: boolean;
  versions: () => void;
  run: () => void;
};
export function Canvas({ editor, disabled, versions, run }: Props) {
  const { definition, editable, file } = editor;
  const { inputs, blocks, output } = definition;
  const results = visible(blocks, inputs).slice(inputs.length);
  const [compact, fold] = useState(false);
  const [hideInputs, collapse] = useState(false);
  const canvas = useRef<HTMLDivElement>(null);
  const chosen = results.find((r) => r.name === output);
  const lastValue = results
    .slice()
    .reverse()
    .find((r) => r.type !== "edits");
  const lastEdit = results
    .slice()
    .reverse()
    .find((r) => r.type === "edits");
  useEffect(() => {
    function slash(e: KeyboardEvent) {
      if (
        e.key !== "/" ||
        e.ctrlKey ||
        e.metaKey ||
        disabled ||
        !editable ||
        document.querySelector('[role="dialog"]')
      )
        return;
      if (
        e.target instanceof Element &&
        e.target.closest("input,select,textarea,[contenteditable=true]")
      )
        return;
      e.preventDefault();
      canvas.current
        ?.querySelector<HTMLButtonElement>(
          ".lg-add:not(.lg-compact) .lg-palette button",
        )
        ?.click();
    }
    window.addEventListener("keydown", slash);
    return () => window.removeEventListener("keydown", slash);
  }, [editable, disabled]);
  if (!file.canReviewSource)
    return (
      <div className="lg-canvas lg-public">
        <div className="lg-release-card">
          <Waypoints size={27} />
          <span className="lg-tag">Published · v{file.version}</span>
          <h1>{file.name}</h1>
          <p>{file.description}</p>
          <strong>Function inputs</strong>
          <div className="aip-row wrap">
            {inputs.map((i) => (
              <VarPill key={i.name} item={i} />
            ))}
          </div>
          <p className="aip-row">
            <LockKeyhole size={14} />이 함수는 실행할 수 있습니다. 작성 내용은
            편집자만 볼 수 있습니다.
          </p>
          <button className="aip-btn" onClick={versions}>
            Version history
          </button>
        </div>
      </div>
    );
  return (
    <div className="lg-canvas" ref={canvas}>
      <div className="lg-flow">
        <Issue error={editor.catalogError || editor.modelError} />
        {!editable && (
          <div className="lg-info aip-row">
            <FileLock2 size={14} />
            Published v{file.version} · 읽기 전용
          </div>
        )}
        <Reserved.Provider value={reservedNames(editor.definition)}>
          <fieldset disabled={disabled} className="lg-chain">
            <section className="lg-node">
              <div className="lg-card-top">
                <ArrowDownToLine size={14} />
                <strong>Inputs</strong>
                <span className="lg-flex" />
                {!!inputs.length && (
                  <IconButton
                    icon={hideInputs ? ChevronDown : ChevronUp}
                    label="Toggle inputs"
                    onClick={() => collapse((v) => !v)}
                  />
                )}
              </div>
              {!editable || hideInputs ? (
                <div className="lg-segment aip-row wrap">
                  {inputs.length ? (
                    inputs.map((i, n) => <VarPill key={n} item={i} />)
                  ) : (
                    <small>No inputs</small>
                  )}
                </div>
              ) : (
                <FieldEditor
                  inputs={inputs}
                  update={(inputs) =>
                    editor.configure(withInputs(editor.definition, inputs))
                  }
                  catalog={editor.catalog}
                />
              )}
            </section>
            <Sequence
              editor={editor}
              scope={inputs}
              blocks={blocks}
              change={(blocks, out) =>
                editor.configure({ blocks, output: out ?? output })
              }
              depth={0}
              compact={compact}
              run={run}
            />
            <section className="lg-node lg-output">
              <div className="lg-card-top">
                <ArrowUpRight size={14} />
                <strong>Output</strong>
              </div>
              {!blocks.length ? (
                <div className="lg-blank">
                  <span>결과로 반환할 블록을 추가하세요.</span>
                  <div className="lg-mini-graphic" aria-hidden="true">
                    <span />
                    <div />
                    <span />
                  </div>
                </div>
              ) : (
                <div className="lg-segment lg-stack">
                  <small>
                    함수는 하나의 값을 반환합니다. 변경안을 반환하면 검토 전에
                    수정 내용을 확인할 수 있습니다.
                  </small>
                  <div className="lg-series">
                    <label>
                      Select block
                      <select
                        disabled={!editable}
                        value={output}
                        onChange={(e) =>
                          editor.configure({ output: e.target.value })
                        }
                      >
                        <option value="">Choose output…</option>
                        {blocks.map((b, i) => (
                          <option key={i}>{b.name}</option>
                        ))}
                      </select>
                    </label>
                    <div className="lg-stack">
                      <small>Output type</small>
                      <div className="aip-row wrap">
                        <label className="lg-check">
                          <input
                            type="radio"
                            name="output-mode"
                            checked={!!chosen && chosen.type !== "edits"}
                            disabled={!editable || !lastValue}
                            onChange={() =>
                              lastValue &&
                              editor.configure({ output: lastValue.name })
                            }
                          />
                          Value
                        </label>
                        <label className="lg-check">
                          <input
                            type="radio"
                            name="output-mode"
                            checked={!!chosen && chosen.type === "edits"}
                            disabled={!editable || !lastEdit}
                            onChange={() =>
                              lastEdit &&
                              editor.configure({ output: lastEdit.name })
                            }
                          />
                          Ontology edits
                        </label>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </section>
          </fieldset>
        </Reserved.Provider>
        {editor.problems.length > 0 && blocks.length > 0 && (
          <Issue error={editor.problems.join(" ")} />
        )}
      </div>
      <div className="lg-canvas-controls">
        <IconButton
          label={compact ? "Expand all" : "Collapse all"}
          icon={compact ? ChevronsUpDown : ChevronsDownUp}
          onClick={() => fold(!compact)}
        />
        <IconButton
          label="Back to inputs"
          icon={ArrowUp}
          onClick={() =>
            canvas.current?.scrollTo({ top: 0, behavior: "smooth" })
          }
        />
        <IconButton
          label="Go to output"
          icon={ArrowDown}
          onClick={() =>
            canvas.current?.scrollTo({
              top: canvas.current.scrollHeight,
              behavior: "smooth",
            })
          }
        />
      </div>
    </div>
  );
}
