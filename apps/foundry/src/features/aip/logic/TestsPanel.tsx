import { useState } from "react";
import {
  CircleCheck,
  CircleX,
  ChevronDown,
  CirclePlus,
  Circle,
  FileClock,
  Play,
  Square,
  Trash2,
} from "lucide-react";
import type { AipLogicData, AipLogicTest } from "@foundry-lite/sdk";
import { IconButton, Issue, CodeView, Modal } from "../studio/common";
import { InputForm } from "./InputForm";
import { RunStatus } from "./RunPanel";
import type { SideProps } from "./LogicPage";
import { argumentsFor, formatArgs, scalar, textOf, visible } from "./values";

type Check = NonNullable<AipLogicTest["expect"]>;
function TestEditor({
  editor,
  runs,
  index,
  original,
  close,
}: SideProps & { index: number; original?: AipLogicTest; close: () => void }) {
  const { definition } = editor;
  const tests = definition.tests ?? [];
  const [name, set] = useState(original?.name ?? "Test " + (index + 1));
  const [values, update] = useState(
    original ? formatArgs(original.inputs) : runs.inputs,
  );
  const [kind, select] = useState<Check["kind"]>(
    original?.expect?.kind ?? "succeeds",
  );
  const [value, expect] = useState(
    textOf(original?.expect?.value ?? runs.result?.output),
  );
  const [upper, max] = useState(textOf(original?.expect?.upper));
  const [error, fail] = useState<unknown>();
  const result = visible(definition.blocks, definition.inputs).find(
    (s) => s.name === definition.output,
  );
  function parse(): Check {
    if (kind === "succeeds") return { kind };
    if (kind === "contains") return { kind, value };
    if (kind === "between")
      return {
        kind,
        value: scalar(value, "double"),
        upper: Number(scalar(upper, "double")),
      };
    if (!result || result.type === "edits" || result.type === "object")
      throw Error("결과의 형식을 확인해 주세요.");
    const check: AipLogicData = result.collection
      ? JSON.parse(value)
      : scalar(value, result.type);
    return { kind, value: check };
  }
  function save() {
    try {
      const test = {
        name: name.trim(),
        inputs: argumentsFor(definition.inputs, values),
        expect: parse(),
      };
      const next = tests.slice();
      next[index] = test;
      editor.configure({ tests: next });
      close();
    } catch (e) {
      fail(e);
    }
  }
  return (
    <Modal
      title={original ? "Edit test" : "New test"}
      detail="시험 입력은 함수의 모든 편집자가 볼 수 있습니다. 민감한 정보를 포함하지 마세요."
      onClose={close}
    >
      <form
        className="aip-form"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label>
          Test name
          <input
            maxLength={128}
            required
            autoFocus
            value={name}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <InputForm fields={definition.inputs} values={values} change={update} />
        <label>
          Expected result
          <select
            value={kind}
            onChange={(e) => select(e.target.value as Check["kind"])}
          >
            <option value="succeeds">Runs successfully</option>
            {result && result.type !== "edits" && result.type !== "object" && (
              <option value="equals">Equals</option>
            )}
            {result?.type === "string" && !result.collection && (
              <option value="contains">Contains text</option>
            )}
            {result &&
              !result.collection &&
              ["integer", "double"].includes(result.type) && (
                <option value="between">Within range</option>
              )}
          </select>
        </label>
        {kind !== "succeeds" && (
          <label>
            {kind === "between" ? "Minimum" : "Expected value"}
            <textarea
              rows={2}
              value={value}
              onChange={(e) => expect(e.target.value)}
            />
          </label>
        )}
        {kind === "between" && (
          <label>
            Maximum
            <input
              type="number"
              step="any"
              value={upper}
              onChange={(e) => max(e.target.value)}
            />
          </label>
        )}
        <Issue error={error} />
        <div className="aip-row justify-end">
          <button type="button" className="aip-btn" onClick={close}>
            Cancel
          </button>
          <button className="aip-btn primary" disabled={!name.trim()}>
            Save test
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function TestsPanel(
  props: SideProps & { capture: boolean; doneCapture: () => void },
) {
  const { editor, runs } = props;
  const tests = editor.definition.tests ?? [];
  const [index, edit] = useState<number | null>(
    props.capture ? tests.length : null,
  );
  const disabled =
    runs.pending || editor.saving || !!editor.problems.length || runs.stopping;
  function remove(i: number) {
    editor.configure({ tests: tests.filter((_, j) => j !== i) });
  }
  const active = runs.active?.index;
  return (
    <div className="lg-scroll">
      <div className="lg-panel-header">
        <strong>Unit tests</strong>
        <p>게시하려면 현재 저장한 버전의 시험을 모두 통과해야 합니다.</p>
        <div className="aip-row wrap">
          <button
            className="aip-btn"
            disabled={!tests.length || disabled}
            onClick={() => void runs.start({ all: true })}
          >
            <Play size={13} fill="currentColor" /> Run all
          </button>
          {editor.editable && (
            <button
              type="button"
              className="aip-quiet"
              disabled={runs.pending || tests.length >= 30}
              onClick={() => edit(tests.length)}
            >
              <CirclePlus size={14} /> New test
            </button>
          )}
        </div>
        {editor.dirty ? (
          <div className="lg-warning">
            저장 전 실행은 게시 조건에 포함되지 않습니다.
            {!!runs.previewTests.size && (
              <div>
                Preview ·{" "}
                {[...runs.previewTests.values()].filter((r) => r.passed).length}{" "}
                / {tests.length} passed
              </div>
            )}
          </div>
        ) : (
          tests.length > 0 && (
            <small>
              {tests.length - runs.tests.missing.length} / {tests.length} passed
              · {editor.file.isPublished ? "v" + editor.v : "Draft " + editor.v}
            </small>
          )
        )}
        {active != null && (
          <div className="aip-row">
            <small>Running · {tests[active]?.name} …</small>
            {runs.mine && (
              <button
                className="aip-quiet"
                disabled={runs.stopping}
                onClick={() => void runs.control(runs.mine!)}
              >
                <Square size={13} />
                Stop
              </button>
            )}
          </div>
        )}
      </div>
      {tests.map((test, i) => {
        const run = editor.dirty
          ? runs.previewTests.get(i)
          : runs.tests.latest.get(i);
        return (
          <div className="lg-unit" key={i}>
            <div className="aip-row">
              <details>
                <summary>
                  {run?.passed ? (
                    <CircleCheck size={15} className="lg-ok" />
                  ) : run ? (
                    <CircleX size={15} className="lg-error" />
                  ) : (
                    <Circle size={14} />
                  )}
                  <strong>{test.name}</strong>
                  <ChevronDown size={13} />
                </summary>
                <div className="lg-stack">
                  <strong>Inputs</strong>
                  <CodeView value={test.inputs} />
                  <strong>Expected</strong>
                  <CodeView value={test.expect ?? { kind: "succeeds" }} />
                  {run && (
                    <>
                      <RunStatus row={run} />
                      <button
                        className="aip-link"
                        disabled={runs.pending}
                        onClick={() => {
                          props.select("run");
                          void runs.inspect(run.id);
                        }}
                      >
                        View result
                      </button>
                    </>
                  )}
                  {editor.editable && (
                    <div className="aip-row">
                      <button
                        type="button"
                        className="aip-btn"
                        disabled={runs.pending}
                        onClick={() => edit(i)}
                      >
                        Edit test
                      </button>
                      <IconButton
                        label={"Delete " + test.name}
                        disabled={runs.pending}
                        icon={Trash2}
                        onClick={() => remove(i)}
                      />
                    </div>
                  )}
                </div>
              </details>
              <IconButton
                icon={Play}
                label={"Run " + test.name}
                disabled={disabled}
                onClick={() => void runs.start({ test: i })}
              />
            </div>
          </div>
        );
      })}
      {!tests.length && (
        <div className="lg-empty">
          <FileClock size={24} />
          입력을 저장해 같은 조건으로 다시 실행하세요.
        </div>
      )}
      {index !== null && editor.editable && (
        <TestEditor
          {...props}
          index={index}
          original={tests[index]}
          close={() => {
            edit(null);
            props.doneCapture();
          }}
        />
      )}
    </div>
  );
}
