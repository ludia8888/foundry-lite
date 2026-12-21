import type {
  AipAgentTool,
  AipParameter,
  AipVariable,
  AipScalar,
} from "@foundry-lite/sdk";
import {
  ArrowDown,
  ArrowUp,
  Binary,
  Boxes,
  Braces,
  ChevronRight,
  Hash,
  Pencil,
  Plus,
  Quote,
  Search,
  ToggleLeft,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import type { Editor } from "./use-draft";
import { IconButton, Issue } from "./common";
import { VariableFields, ToolFields } from "./VariableFields";

type Slot = "inputs" | "variables" | "tools" | "outputFields";
type Item = AipParameter | AipVariable | AipAgentTool;
type Selection = { slot: Slot; index: number; top: number };
const labels = {
  inputs: "Inputs",
  variables: "Pre-computed variables",
  tools: "Tools",
  outputFields: "Output fields",
};
const defaults = {
  inputs: "input",
  variables: "variable",
  tools: "tool",
  outputFields: "field",
};
const descriptions = {
  inputs: "대화를 시작할 때 받을 값입니다.",
  variables: "답변 전에 필요한 객체와 숫자를 계산합니다.",
  tools: "에이전트가 사용할 수 있는 작업을 지정합니다.",
  outputFields: "반환할 값의 이름과 형식을 선택하세요.",
};
const actions = {
  inputs: "Add input",
  variables: "Add variable",
  tools: "Add tool",
  outputFields: "Add output field",
};
export const typeOptions: Record<AipScalar, string> = {
  string: "String",
  boolean: "Boolean",
  integer: "Integer",
  double: "Double",
};
export function FieldIcon({ item }: { item: Item }) {
  const Icon =
    "type" in item
      ? item.type === "string"
        ? Quote
        : item.type === "boolean"
          ? ToggleLeft
          : Binary
      : item.kind === "action"
        ? Pencil
        : item.kind === "search"
          ? Search
          : item.kind === "lookup"
            ? Wrench
            : item.kind === "count" || item.kind === "sum"
              ? Hash
              : Boxes;
  return (
    <span className={"aip-field-glyph " + ("type" in item ? "" : "accent")}>
      <Icon size={13} />
    </span>
  );
}
function newItem(slot: Slot, editor: Editor): Item {
  const { d, catalog } = editor;
  const names = new Set(
    [
      ...(d.inputs ?? []),
      ...(d.variables ?? []),
      ...(d.tools ?? []),
      ...(d.outputFields ?? []),
    ].map((f) => f.name),
  );
  let i = 1;
  while (names.has(defaults[slot] + i)) i++;
  const name = defaults[slot] + i;
  const objectType = catalog?.objectTypes[0]?.apiName ?? "";
  if (slot === "variables")
    return { kind: "object", name, objectType, input: d.inputs?.[0]?.name };
  if (slot === "tools") return { kind: "lookup", name, objectType };
  return { name, type: "string", required: true };
}

export function AgentFields({
  editor,
  slots,
}: {
  editor: Editor;
  slots?: Slot[];
}) {
  const [active, select] = useState<Selection | null>(null);
  const { d, configure } = editor;
  const section = (slot: Slot) => {
    const fields: Item[] = d[slot] ?? [];
    function choose(index: number, button: HTMLElement) {
      const r = button.getBoundingClientRect();
      const top = Math.max(
        57,
        Math.min(
          window.innerHeight - (slot === "inputs" ? 305 : 480),
          r.top - 5,
        ),
      );
      select({ slot, index, top });
    }
    return (
      <div className="aip-section">
        {slot === "variables" && <h4>Before agent run</h4>}
        {slot === "tools" && <h4>During agent run</h4>}
        <div className="aip-row">
          <span className="aip-hint" title={descriptions[slot]}>
            {labels[slot]}
          </span>
          <IconButton
            icon={Plus}
            className="aip-end"
            label={actions[slot]}
            disabled={
              fields.length >=
              (slot === "variables" || slot === "tools" ? 12 : 24)
            }
            onClick={(e) => choose(fields.length, e.currentTarget)}
          />
        </div>
        {!fields.length && <p>{descriptions[slot]}</p>}
        {fields.map((field, index) => (
          <button
            key={index}
            className="aip-field-row"
            aria-pressed={active?.slot === slot && active.index === index}
            onClick={(e) => choose(index, e.currentTarget)}
          >
            <FieldIcon item={field} />
            <span>
              {field.name}
              {"type" in field &&
                field.required !== false &&
                slot === "inputs" && <sup>*</sup>}
            </span>
            <ChevronRight size={12} />
          </button>
        ))}
      </div>
    );
  };
  if (slots)
    return (
      <div className="aip-fields">
        {slots.map((slot) => (
          <div key={slot}>{section(slot)}</div>
        ))}
        {active && (
          <FieldEditor
            key={active.slot + active.index}
            selection={active}
            editor={editor}
            close={() => select(null)}
          />
        )}
      </div>
    );
  const output = d.completion === "output";
  return (
    <div className="aip-fields">
      <h3 className="aip-panel-head">Configuration</h3>
      {section("inputs")}
      {section("variables")}
      {section("tools")}
      <div className="aip-section">
        <h4>Session completion</h4>
        <select
          aria-label="Session completion"
          value={d.completion ?? "open"}
          onChange={(e) =>
            configure({
              completion: e.target.value === "open" ? "open" : "output",
            })
          }
        >
          <option value="open">Stays open</option>
          <option value="output">Ends after first valid output</option>
        </select>
        {output && (
          <label>
            Agent output type
            <select
              value={d.outputType ?? "string"}
              onChange={(e) =>
                configure({
                  outputType: e.target.value as "struct" | AipScalar,
                })
              }
            >
              {Object.entries(typeOptions).map(([v, name]) => (
                <option key={v} value={v}>
                  {name}
                </option>
              ))}
              <option value="struct">Struct</option>
            </select>
          </label>
        )}
      </div>
      {output && d.outputType === "struct" && section("outputFields")}
      <div className="aip-section">
        <h4>Context</h4>
        <label className="aip-check">
          <input
            type="checkbox"
            checked={!!d.citations}
            onChange={(e) => configure({ citations: e.target.checked })}
          />
          Citations
        </label>
        <label className="aip-check">
          <input
            type="checkbox"
            checked={!!d.searchDocuments}
            onChange={(e) => configure({ searchDocuments: e.target.checked })}
          />
          Search documents
        </label>
        <p>조회 권한이 있는 색인 문서만 검색합니다.</p>
      </div>
      {active && (
        <FieldEditor
          key={active.slot + active.index}
          selection={active}
          editor={editor}
          close={() => select(null)}
        />
      )}
    </div>
  );
}

function FieldEditor({
  selection: { slot, index, top },
  editor,
  close,
}: {
  selection: Selection;
  editor: Editor;
  close: () => void;
}) {
  const { d, configure } = editor;
  const fields: Item[] = d[slot] ?? [];
  const [draft, set] = useState<Item>(
    () => fields[index] ?? newItem(slot, editor),
  );
  const [issue, report] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.select();
  }, []);
  function move(offset: number) {
    const entries = fields.slice();
    entries.splice(index, 1);
    if (offset) entries.splice(index + offset, 0, fields[index]);
    configure({ [slot]: entries });
    close();
  }
  function commit() {
    if (
      !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(draft.name) ||
      ["constructor", "prototype"].includes(draft.name)
    ) {
      report(
        "영문자로 시작하는 이름을 사용하세요. 숫자와 밑줄을 포함할 수 있습니다.",
      );
      return;
    }
    if (
      fields.some((f, i) => i !== index && f.name === draft.name) ||
      (slot === "inputs" && d.variables?.some((f) => f.name === draft.name)) ||
      (slot === "variables" && d.inputs?.some((f) => f.name === draft.name))
    ) {
      report("이미 사용 중인 이름입니다.");
      return;
    }
    const entries = fields.slice();
    entries[index] = draft;
    const prior = fields[index]?.name;
    if (
      prior &&
      prior !== draft.name &&
      (slot === "inputs" || slot === "variables")
    ) {
      const rename = (s: string) =>
        s.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (raw, key) =>
          key === prior ? "{{" + draft.name + "}}" : raw,
        );
      const variables =
        slot === "variables" ? (entries as AipVariable[]) : d.variables;
      configure({
        [slot]: entries,
        systemPrompt: rename(d.systemPrompt),
        initialMessage: rename(d.initialMessage ?? ""),
        variables: variables?.map((v) => ({
          ...v,
          input: v.input === prior ? draft.name : v.input,
          source: v.source === prior ? draft.name : v.source,
        })),
      });
    } else configure({ [slot]: entries });
    close();
  }
  const list = editor.catalog?.objectTypes ?? [];
  return (
    <>
      <button
        aria-label="Dismiss settings"
        className="aip-field-overlay"
        onClick={close}
        type="button"
      />
      <form
        role="dialog"
        aria-label={labels[slot] + " settings"}
        className="aip-flyout aip-form"
        style={{ "--anchor": top + "px" } as CSSProperties}
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          commit();
        }}
      >
        <div className="aip-row">
          <FieldIcon item={draft} />
          <input
            ref={input}
            autoFocus
            aria-label="Field name"
            value={draft.name}
            onChange={(e) => set({ ...draft, name: e.target.value })}
            maxLength={64}
          />
          {fields[index] && (
            <IconButton
              icon={Trash2}
              label="Delete field"
              onClick={() => move(0)}
            />
          )}
          <IconButton icon={X} label="Close settings" onClick={close} />
        </div>
        {"type" in draft ? (
          <ParameterFields
            field={draft}
            set={set}
            isOutput={slot === "outputFields"}
          />
        ) : slot === "variables" ? (
          <VariableFields
            field={draft as AipVariable}
            set={set}
            editor={editor}
            index={index}
          />
        ) : (
          <ToolFields field={draft as AipAgentTool} set={set} objects={list} />
        )}
        {slot !== "inputs" &&
          slot !== "outputFields" &&
          editor.catalogError && (
            <Issue error="온톨로지를 불러오지 못했습니다." />
          )}
        <Issue error={issue} />
        <div className="aip-row">
          {fields[index] && (
            <>
              <IconButton
                icon={ArrowUp}
                label="Move up"
                disabled={!index}
                onClick={() => move(-1)}
              />
              <IconButton
                icon={ArrowDown}
                label="Move down"
                disabled={index === fields.length - 1}
                onClick={() => move(1)}
              />
            </>
          )}
          <button type="button" className="aip-btn aip-end" onClick={close}>
            Cancel
          </button>
          <button className="aip-btn primary" disabled={!draft.name.trim()}>
            <Braces size={14} />
            Apply
          </button>
        </div>
      </form>
    </>
  );
}

function ParameterFields({
  field,
  set,
  isOutput,
}: {
  field: AipParameter;
  set: (v: AipParameter) => void;
  isOutput: boolean;
}) {
  return (
    <>
      <label>
        Type
        <select
          value={field.type}
          onChange={(e) => set({ ...field, type: e.target.value as AipScalar })}
        >
          {Object.entries(typeOptions).map(([v, name]) => (
            <option key={v} value={v}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {!isOutput && (
        <div className="aip-toggle">
          <button
            type="button"
            aria-pressed={field.required !== false}
            onClick={() => set({ ...field, required: true })}
          >
            Required
          </button>
          <button
            type="button"
            aria-pressed={field.required === false}
            onClick={() => set({ ...field, required: false })}
          >
            Optional
          </button>
        </div>
      )}
      <label>
        Description
        <input
          maxLength={500}
          value={field.description ?? ""}
          onChange={(e) => set({ ...field, description: e.target.value })}
          placeholder="입력 방법이나 예시"
        />
      </label>
    </>
  );
}
