import { VariableName } from "./VariableName";
import { replaceStep } from "./bindings";
import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  CircleMinus,
  Copy,
  Ellipsis,
  Play,
} from "lucide-react";
import { IconButton } from "../studio/common";
import { VarPill } from "./Fields";
import { AddBlock, icons } from "./Palette";
import { ModelFields } from "./ModelFields";
import { LeafFields } from "./LeafFields";
import { Branches } from "./Branches";
import {
  defaultsFor,
  nextName,
  titles,
  typeTitle,
  visible,
  type Shape,
  type Block,
  type Kind,
} from "./values";
import type { Editor } from "./use-function";

type SequenceProps = {
  editor: Editor;
  blocks: Block[];
  scope: Shape[];
  change: (list: Block[], output?: string) => void;
  depth: number;
  compact: boolean;
  run: () => void;
};
export function Sequence({
  editor,
  blocks,
  scope,
  change,
  depth,
  compact,
  run,
}: SequenceProps) {
  const all = visible(blocks, scope);
  const output = editor.definition.output;
  const prefix: Record<Kind, string> = {
    variable: "variable",
    llm: "answer",
    property: "property",
    logic: "result",
    action: "edits",
    function: "result",
    condition: "condition",
    loop: "loop",
    transform: "result",
  };
  function insert(kind: Kind, i = blocks.length, source?: Block) {
    const name = nextName(
      source ? source.name.slice(0, 54) + "_copy" : prefix[kind],
      all,
    );
    const before = all.slice(0, scope.length + i);
    const block = source
      ? { ...source, name }
      : defaultsFor(kind, before, name);
    const nextOutput =
      !output || (i === blocks.length && blocks.at(-1)?.name === output)
        ? name
        : output;
    change([...blocks.slice(0, i), block, ...blocks.slice(i)], nextOutput);
    if (!depth)
      requestAnimationFrame(() =>
        document
          .getElementById("logic-" + name)
          ?.scrollIntoView({ block: "center", behavior: "smooth" }),
      );
  }
  function move(i: number, d: number) {
    const items = blocks.slice();
    const [step] = items.splice(i, 1);
    items.splice(i + d, 0, step);
    change(items);
  }
  function remove(index: number) {
    const next = blocks.filter((_, i) => i !== index);
    change(
      next,
      output === blocks[index].name ? (next.at(-1)?.name ?? "") : output,
    );
  }
  return (
    <>
      {blocks.map((step, i) => {
        const result = all[scope.length + i];
        function patch(next: Block) {
          change(
            replaceStep(blocks, i, next),
            step.name === output ? next.name : output,
          );
        }
        return (
          <div key={i} className="lg-chain-item">
            {editor.editable && (
              <AddBlock
                at={step.name || String(i + 1)}
                add={(kind) => insert(kind, i)}
              />
            )}
            <Step
              {...{ step, editor, result, depth, compact, patch, run }}
              scope={all.slice(0, scope.length + i)}
              isOutput={!depth && step.name === output}
              up={i ? () => move(i, -1) : undefined}
              down={i < blocks.length - 1 ? () => move(i, 1) : undefined}
              duplicate={() => insert(step.kind, i + 1, step)}
              remove={() => remove(i)}
            />
          </div>
        );
      })}
      {editor.editable && depth <= 5 && (
        <AddBlock compact={depth > 0} add={(k) => insert(k)} />
      )}
    </>
  );
}
type CardProps = {
  step: Block;
  editor: Editor;
  result: Shape;
  scope: Shape[];
  depth: number;
  compact: boolean;
  isOutput: boolean;
  patch: (b: Block) => void;
  run: () => void;
  up?: () => void;
  down?: () => void;
  duplicate: () => void;
  remove: () => void;
};
function Step({
  step,
  editor,
  scope,
  result,
  depth,
  compact,
  isOutput,
  patch,
  run,
  up,
  down,
  duplicate,
  remove,
}: CardProps) {
  const [closed, fold] = useState(compact);
  const [menu, toggle] = useState(false);
  useEffect(() => fold(compact), [compact]);
  const Icon = icons[step.kind];
  const llm = step.kind === "llm";
  return (
    <article
      id={!depth ? "logic-" + step.name : undefined}
      tabIndex={-1}
      data-block={step.kind}
      aria-label={titles[step.kind] + " " + step.name}
      className="lg-block"
    >
      <div className="lg-card-top">
        <span data-kind={step.kind} className="lg-kind">
          <Icon size={15} />
        </span>
        <button
          className="lg-block-name"
          type="button"
          title={titles[step.kind] + " · " + step.name}
          onClick={() => fold(!closed)}
        >
          <strong>{step.name || titles[step.kind]}</strong>
          <span>{titles[step.kind]}</span>
        </button>
        {isOutput && <span className="lg-tag">Function output</span>}
        <span className="lg-flex" />
        {isOutput && (
          <IconButton
            icon={Play}
            label="Run through output"
            disabled={!!editor.problems.length}
            onClick={run}
          />
        )}
        {editor.editable && (
          <>
            <IconButton
              icon={Ellipsis}
              label={"Block options " + step.name}
              aria-expanded={menu}
              onClick={() => toggle((x) => !x)}
            />
            <IconButton
              icon={CircleMinus}
              label={"Remove block " + step.name}
              onClick={remove}
            />
          </>
        )}
        <i />
        <IconButton
          icon={closed ? ChevronDown : ChevronUp}
          label={(closed ? "Expand " : "Collapse ") + step.name}
          onClick={() => fold((x) => !x)}
        />
      </div>
      {menu && (
        <div
          className="lg-inline-menu aip-row wrap"
          onClick={() => toggle(false)}
        >
          <button
            className="aip-quiet"
            type="button"
            disabled={!up}
            onClick={up}
          >
            <ArrowUp size={14} />
            Move up
          </button>
          <button
            className="aip-quiet"
            type="button"
            disabled={!down}
            onClick={down}
          >
            <ArrowDown size={14} />
            Move down
          </button>
          <button className="aip-quiet" type="button" onClick={duplicate}>
            <Copy size={14} />
            Duplicate
          </button>
          {!depth && (
            <button
              type="button"
              className="aip-quiet"
              onClick={() => editor.configure({ output: step.name })}
            >
              <ArrowUpRight size={14} />
              Set as output
            </button>
          )}
        </div>
      )}
      {closed ? (
        <div className="lg-folded aip-row wrap">
          <small>Output</small>
          <VarPill item={result} />
          <small>{typeTitle(result)}</small>
        </div>
      ) : (
        <fieldset disabled={!editor.editable}>
          {llm ? (
            <ModelFields
              editor={editor}
              scope={scope}
              value={step}
              change={patch}
            />
          ) : (
            <div className="lg-segment lg-stack">
              {step.kind === "condition" || step.kind === "loop" ? (
                <Branches
                  b={step}
                  scope={scope}
                  change={patch}
                  path={(props) => (
                    <Sequence
                      {...props}
                      editor={editor}
                      depth={depth + 1}
                      compact={compact}
                      run={run}
                    />
                  )}
                />
              ) : (
                <LeafFields
                  editor={editor}
                  value={step}
                  change={patch}
                  scope={scope}
                />
              )}
              <div className="lg-series lg-output-value">
                <label>
                  Variable name
                  <VariableName
                    value={step.name}
                    change={(name) => patch({ ...step, name })}
                  />
                </label>
                <span>
                  <small>Output type</small>
                  <span>{typeTitle(result)}</span>
                </span>
              </div>
            </div>
          )}
        </fieldset>
      )}
    </article>
  );
}
