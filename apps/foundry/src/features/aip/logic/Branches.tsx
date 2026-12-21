import { VariableName } from "./VariableName";
import { changedBinding, references } from "./bindings";
import type {
  AipLogicBranch,
  AipLogicComparison,
  AipLogicExpression,
} from "@foundry-lite/sdk";
import { CirclePlus, X } from "lucide-react";
import { Expression } from "./Expressions";
import { IconButton } from "../studio/common";
import {
  label,
  childScope,
  expressionType,
  visible,
  type Block,
  type Shape,
} from "./values";
import type { ReactNode } from "react";

type PathProps = {
  scope: Shape[];
  blocks: Block[];
  change: (values: Block[]) => void;
};
type Render = (props: PathProps) => ReactNode;
function Branch({
  name,
  b,
  scope,
  change,
  path,
}: {
  name: string;
  b: AipLogicBranch;
  scope: Shape[];
  change: (v: AipLogicBranch) => void;
  path: Render;
}) {
  const blocks = b.blocks ?? [];
  const vars = visible(blocks, scope);
  function define(list: Block[]) {
    const moved = changedBinding(blocks, list);
    const value =
      moved && b.value
        ? references(moved.from, moved.to).expression(b.value)
        : b.value;
    change({ blocks: list, value });
  }
  return (
    <div className="lg-branch">
      <div className="aip-row">
        <strong>{name}</strong>
        <span className="lg-flex" />
        <button
          type="button"
          className="aip-link"
          onClick={() => change({ value: { literal: "" } })}
        >
          Clear
        </button>
      </div>
      {b.blocks && path({ blocks, scope, change: define })}
      <div className="lg-path-value">
        {!b.blocks && (
          <button
            type="button"
            className="aip-btn"
            onClick={() => change({ blocks: [] })}
          >
            <CirclePlus size={14} />
            Define a path
          </button>
        )}
        {b.blocks && <small>Return</small>}
        {b.skipEdits ? (
          <span className="lg-tag">No edits</span>
        ) : b.blocks && !b.value ? (
          <button
            type="button"
            className="aip-btn"
            onClick={() =>
              change({ ...b, value: { ref: vars.at(-1)?.name ?? "" } })
            }
          >
            Last result · {blocks.at(-1)?.name ?? "–"}
          </button>
        ) : (
          <Expression
            label={name + " value"}
            value={b.value ?? { literal: "" }}
            scope={vars}
            change={(value) => change({ ...b, value })}
          />
        )}
        {b.blocks && b.value && (
          <IconButton
            label="Use last block result"
            icon={X}
            onClick={() => change({ blocks: b.blocks })}
          />
        )}
      </div>
      {!b.blocks && !b.skipEdits && (
        <button
          type="button"
          className="aip-link lg-minor"
          onClick={() => change({ skipEdits: true })}
        >
          Return no edits
        </button>
      )}
    </div>
  );
}
const comparisons: AipLogicComparison[] = [
  "equals",
  "notEquals",
  "isEmpty",
  "isPresent",
  "contains",
  "greater",
  "greaterOrEqual",
  "less",
  "lessOrEqual",
];
type Conditional = Extract<Block, { kind: "condition" }>;
function defaultRight(
  left: AipLogicExpression,
  scope: Shape[],
): AipLogicExpression {
  const type = expressionType(left, scope)?.type;
  return {
    literal:
      type === "double" || type === "integer"
        ? 0
        : type === "boolean"
          ? true
          : "",
  };
}
export function Branches({
  b,
  scope,
  change,
  path,
}: {
  b: Extract<Block, { kind: "condition" | "loop" }>;
  scope: Shape[];
  change: (v: Block) => void;
  path: Render;
}) {
  if (b.kind === "loop") {
    return (
      <>
        <div className="lg-stack">
          <strong>Elements</strong>
          <Expression
            onlyRef
            value={b.source}
            scope={scope.filter((s) => s.collection)}
            change={(source) => change({ ...b, source })}
            label="Elements"
          />
          <div className="lg-series">
            <label>
              Element
              <VariableName
                value={b.element}
                change={(element) =>
                  change({
                    ...b,
                    element,
                    body: references(b.element, element).branch(b.body),
                  })
                }
              />
            </label>
            <label>
              Index
              <VariableName
                value={b.index}
                change={(index) =>
                  change({
                    ...b,
                    index,
                    body: references(b.index, index).branch(b.body),
                  })
                }
              />
            </label>
          </div>
        </div>
        <Branch
          name="For each"
          b={b.body}
          scope={childScope(b, scope)}
          change={(body) => change({ ...b, body })}
          path={path}
        />
      </>
    );
  }
  const one = (op: Conditional["op"]) => op === "isPresent" || op === "isEmpty";
  return (
    <>
      <div className="lg-stack">
        <strong>When</strong>
        <div className="lg-condition">
          <Expression
            label="Left operand"
            scope={scope}
            value={b.left}
            change={(left) => change({ ...b, left })}
          />
          <select
            aria-label="Condition"
            value={b.op}
            onChange={(e) => {
              const op = e.target.value as Conditional["op"];
              change({
                ...b,
                op,
                right: one(op)
                  ? undefined
                  : (b.right ?? defaultRight(b.left, scope)),
              });
            }}
          >
            {comparisons.map((op) => (
              <option key={op} value={op}>
                {label(op)}
              </option>
            ))}
          </select>
          {!one(b.op) && (
            <Expression
              label="Right operand"
              value={b.right ?? defaultRight(b.left, scope)}
              scope={scope}
              change={(right) => change({ ...b, right })}
            />
          )}
        </div>
      </div>
      <Branch
        name="Then"
        b={b.yes}
        scope={scope}
        change={(yes) => change({ ...b, yes })}
        path={path}
      />
      <Branch
        name="Else"
        b={b.no}
        scope={scope}
        change={(no) => change({ ...b, no })}
        path={path}
      />
    </>
  );
}
