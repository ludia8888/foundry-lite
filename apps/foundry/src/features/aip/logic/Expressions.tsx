import { useEffect, useRef, useState } from "react";
import type {
  AipLogicScalar,
  AipLogicParameters,
  AipLogicValue,
} from "@foundry-lite/sdk";
import { AtSign, Plus, X } from "lucide-react";
import { IconButton } from "../studio/common";
import {
  inputValue,
  nextName,
  typeTitle,
  type Expr,
  type Shape,
} from "./values";

type TaskProps = {
  text: string;
  set: (value: string) => void;
  scope: Shape[];
  label?: string;
  rows?: number;
};
export function Task({
  text,
  set,
  scope,
  label = "Task prompt",
  rows = 3,
}: TaskProps) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [cursor, open] = useState<number>();
  const [current, select] = useState(0);
  const values = scope.flatMap((item) =>
    item.type === "edits"
      ? []
      : [
          item.name,
          ...(!item.collection
            ? (item.properties ?? []).map((p) => item.name + "." + p)
            : []),
        ],
  );
  const active = cursor !== undefined;
  function insert(key: string) {
    const node = input.current;
    if (!node) return;
    const marker = "{{" + key + "}}";
    const start = cursor ?? node.selectionStart;
    const end = cursor === undefined ? node.selectionEnd : start + 1;
    set(text.slice(0, start) + marker + text.slice(end));
    open(undefined);
    requestAnimationFrame(() => {
      node.focus();
      node.setSelectionRange(start + marker.length, start + marker.length);
    });
  }
  return (
    <div
      className="lg-token"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) open(undefined);
      }}
    >
      <textarea
        ref={input}
        rows={rows}
        value={text}
        maxLength={8000}
        aria-label={label}
        placeholder={
          values.length ? "Press / to insert a variable…" : "Enter text…"
        }
        onChange={(e) => {
          const body = e.target.value,
            pos = e.target.selectionStart;
          set(body);
          select(0);
          open(body[pos - 1] === "/" && values.length ? pos - 1 : undefined);
        }}
        onKeyDown={(e) => {
          if (!active) return;
          if (e.key === "Escape") {
            e.preventDefault();
            open(undefined);
          }
          if (e.key === "Enter") {
            e.preventDefault();
            insert(values[current]);
          }
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            select(
              (current + (e.key === "ArrowUp" ? -1 : 1) + values.length) %
                values.length,
            );
          }
        }}
      />
      {active && (
        <div role="listbox" aria-label="Insert variable" className="lg-tokens">
          {values.map((key, i) => (
            <button
              key={key + i}
              type="button"
              role="option"
              aria-selected={current === i}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insert(key)}
            >
              <AtSign size={13} />
              {key}
            </button>
          ))}
        </div>
      )}
      <div className="aip-row wrap">
        <small>Press ‘/’ to insert a variable</small>
        {scope
          .filter((item) => item.type !== "edits")
          .map((item, i) => (
            <button
              className="lg-variable"
              key={i}
              type="button"
              title={typeTitle(item)}
              onClick={() => insert(item.name)}
            >
              ƒx {item.name}
            </button>
          ))}
      </div>
    </div>
  );
}

function literalType(value: Expr) {
  if ("ref" in value) return "ref";
  if ("template" in value) return "template";
  if (Array.isArray(value.literal)) return "array";
  if (typeof value.literal === "string") return "string";
  return typeof value.literal === "boolean" ? "boolean" : "number";
}
type ExprProps = {
  scope: Shape[];
  value: Expr;
  change: (v: Expr) => void;
  label: string;
  kind?: AipLogicScalar;
  array?: boolean;
  onlyRef?: boolean;
};

function LiteralArray({
  kind,
  values,
  set,
  label,
}: {
  kind?: AipLogicScalar;
  values: AipLogicValue[];
  set: (v: Expr) => void;
  label: string;
}) {
  const [raw, edit] = useState(JSON.stringify(values));
  const [problem, flag] = useState(false);
  useEffect(() => {
    if (!problem && JSON.stringify(values) !== raw) {
      try {
        if (JSON.stringify(JSON.parse(raw)) !== JSON.stringify(values))
          edit(JSON.stringify(values));
      } catch {
        edit(JSON.stringify(values));
      }
    }
  }, [values]);
  return (
    <div className="lg-stack">
      <input
        aria-label={label}
        value={raw}
        aria-invalid={problem}
        onChange={(e) => {
          const text = e.target.value;
          edit(text);
          try {
            const list = kind
              ? inputValue(text, {
                  name: "literal",
                  type: kind,
                  collection: "list",
                })
              : JSON.parse(text);
            if (
              !Array.isArray(list) ||
              list.some(
                (v) => !["number", "string", "boolean"].includes(typeof v),
              )
            )
              throw Error();
            set({ literal: list });
            flag(false);
          } catch {
            flag(true);
          }
        }}
      />
      {problem && (
        <small role="alert">
          올바른 목록을 입력하세요. 마지막으로 확인한 값이 유지됩니다.
        </small>
      )}
    </div>
  );
}

export function Expression({
  scope,
  value,
  change,
  label,
  kind,
  array,
  onlyRef,
}: ExprProps) {
  const mode = literalType(value);
  function select(choice: string) {
    if (choice === "ref") change({ ref: scope[0]?.name ?? "" });
    else if (choice === "template") change({ template: "" });
    else
      change({
        literal:
          choice === "boolean"
            ? false
            : choice === "number"
              ? 0
              : choice === "array"
                ? []
                : "",
      });
  }
  const allowed = array
    ? ["array"]
    : kind
      ? ["integer", "double"].includes(kind)
        ? ["number"]
        : kind === "boolean"
          ? ["boolean"]
          : kind === "string"
            ? ["string", "template"]
            : ["string"]
      : ["string", "number", "boolean", "array", "template"];
  const labels: Record<string, string> = {
    string: "Text",
    number: "Number",
    boolean: "Boolean",
    array: "List",
    template: "Template",
  };
  return (
    <div className="lg-expr">
      {!onlyRef && (
        <select
          aria-label={label + " mode"}
          value={mode}
          onChange={(e) => select(e.target.value)}
        >
          <option value="ref">ƒx Variable</option>
          {allowed.map((v) => (
            <option key={v} value={v}>
              {labels[v]}
            </option>
          ))}
        </select>
      )}
      {"ref" in value ? (
        <select
          aria-label={label}
          value={value.ref}
          onChange={(e) => change({ ref: e.target.value })}
        >
          <option value="">Choose a variable…</option>
          {value.ref && !scope.some((s) => s.name === value.ref) && (
            <option value={value.ref}>{value.ref} · unavailable</option>
          )}
          {scope.map((v, i) => (
            <option key={i} value={v.name}>
              {v.name} · {typeTitle(v)}
            </option>
          ))}
        </select>
      ) : "template" in value ? (
        <Task
          label={label}
          text={value.template}
          set={(template) => change({ template })}
          scope={scope}
          rows={2}
        />
      ) : Array.isArray(value.literal) ? (
        <LiteralArray
          label={label}
          values={value.literal}
          set={change}
          kind={kind}
        />
      ) : typeof value.literal === "boolean" ? (
        <select
          aria-label={label}
          value={String(value.literal)}
          onChange={(e) => change({ literal: e.target.value === "true" })}
        >
          <option value="true">True</option>
          <option value="false">False</option>
        </select>
      ) : typeof value.literal === "number" ? (
        <NumberEditor
          n={value.literal}
          set={(literal) => change({ literal })}
          label={label}
        />
      ) : (
        <input
          aria-label={label}
          placeholder="Enter a value…"
          value={value.literal}
          onChange={(e) => change({ literal: e.target.value })}
        />
      )}
    </div>
  );
}
function NumberEditor({
  n,
  set,
  label,
}: {
  n: number;
  set: (value: number) => void;
  label: string;
}) {
  const [raw, edit] = useState(String(n));
  useEffect(() => {
    if (Number(raw) !== n) edit(String(n));
  }, [n]);
  return (
    <input
      type="number"
      step="any"
      aria-label={label}
      value={raw}
      onBlur={() => edit(String(n))}
      onChange={(e) => {
        edit(e.target.value);
        if (Number.isFinite(e.target.valueAsNumber))
          set(e.target.valueAsNumber);
      }}
    />
  );
}

export function Bindings({
  scope,
  value = {},
  change,
  title = "Arguments",
}: {
  scope: Shape[];
  value?: AipLogicParameters;
  change: (v: AipLogicParameters) => void;
  title?: string;
}) {
  const entries = Object.entries(value);
  const replace = (i: number, k: string, v: Expr) =>
    change(
      Object.fromEntries(
        entries.map(([key, expr], j) => (i === j ? [k, v] : [key, expr])),
      ),
    );
  return (
    <div className="lg-stack">
      <strong>{title}</strong>
      {entries.map(([key, v], i) => (
        <div className="lg-binding" key={i}>
          <input
            aria-label={"Parameter " + (i + 1)}
            value={key}
            placeholder="Name"
            onChange={(e) => {
              if (!Object.hasOwn(value, e.target.value))
                replace(i, e.target.value, v);
            }}
          />
          <Expression
            value={v}
            scope={scope}
            change={(expr) => replace(i, key, expr)}
            label={"Value for " + key}
          />
          <IconButton
            icon={X}
            label={"Remove " + key}
            onClick={() =>
              change(Object.fromEntries(entries.filter((_, j) => j !== i)))
            }
          />
        </div>
      ))}
      <button
        type="button"
        className="aip-btn"
        onClick={() =>
          change({
            ...value,
            [nextName(
              "input",
              Object.keys(value).map((name) => ({ name })),
            )]: { literal: "" },
          })
        }
      >
        <Plus size={14} /> Add parameter
      </button>
    </div>
  );
}
