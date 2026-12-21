import { VariableName } from "./VariableName";
import { useState } from "react";
import type {
  AipLogicInput,
  OntologyCatalog,
  OntologyCatalogObject,
} from "@foundry-lite/sdk";
import { Boxes, ChevronDown, ChevronUp, CirclePlus, X } from "lucide-react";
import { IconButton } from "../studio/common";
import {
  label,
  nextName,
  scalars,
  typeTitle,
  type Field,
  type Shape,
} from "./values";

export function PropertyList({
  item,
  selected = [],
  change,
}: {
  item?: OntologyCatalogObject;
  selected?: string[];
  change: (v: string[]) => void;
}) {
  if (!item) return null;
  return (
    <details className="lg-props">
      <summary>
        <Boxes size={13} />
        Properties ·{" "}
        {selected.length ? selected.length + " selected" : "All visible"}
        <ChevronDown size={12} />
      </summary>
      <small>
        선택하지 않으면 모델에 허용된 속성을 모두 가져옵니다. 실제 접근 권한은
        실행할 때 다시 확인합니다.
      </small>
      <div>
        {item.properties.map((p) => (
          <label key={p.apiName} title={p.displayName}>
            <input
              type="checkbox"
              checked={selected.includes(p.apiName)}
              onChange={(e) =>
                change(
                  e.target.checked
                    ? [...selected, p.apiName]
                    : selected.filter((key) => key !== p.apiName),
                )
              }
            />
            {p.apiName}
            <small>{p.dataType}</small>
          </label>
        ))}
      </div>
    </details>
  );
}
function FieldRow({
  item,
  change,
  remove,
  objects,
  index,
}: {
  item: Field;
  change: (v: Field) => void;
  remove: () => void;
  objects: OntologyCatalogObject[];
  index: number;
}) {
  const [expanded, show] = useState(false);
  const object = objects.find((o) => o.apiName === item.objectType);
  const isObject = item.type === "object";
  function update(type: Field["type"]) {
    const next = { ...item, type, default: undefined };
    if (type === "object")
      change({
        ...next,
        objectType: objects[0]?.apiName ?? "",
        properties: [],
      });
    else
      change({
        ...next,
        collection: next.collection === "set" ? "list" : next.collection,
        properties: undefined,
        objectType: undefined,
      });
  }
  return (
    <div
      className="lg-input-def"
      aria-label={"Input " + (index + 1)}
      role="group"
    >
      <div className="lg-series">
        <label>
          Variable name
          <VariableName
            label={"Input name " + (index + 1)}
            value={item.name}
            change={(name) => change({ ...item, name })}
          />
        </label>
        <label>
          Type
          <select
            aria-label={"Input type " + (index + 1)}
            value={item.type}
            onChange={(e) => update(e.target.value as Field["type"])}
          >
            {[...scalars, "object"].map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Collection
          <select
            value={item.collection ?? ""}
            onChange={(e) =>
              change({
                ...item,
                collection: (e.target.value ||
                  undefined) as Field["collection"],
                default: undefined,
              })
            }
          >
            <option value="">Single</option>
            <option value="list">List</option>
            <option value="array">Array</option>
            {isObject && <option value="set">Object set</option>}
          </select>
        </label>
        <div className="aip-row lg-row-tools">
          <IconButton
            icon={expanded ? ChevronUp : ChevronDown}
            label={"Details for " + item.name}
            onClick={() => show((x) => !x)}
          />
          <IconButton
            icon={X}
            label={"Remove input " + (index + 1)}
            onClick={remove}
          />
        </div>
      </div>
      {isObject && (
        <div className="lg-stack">
          <label>
            Object type
            <select
              value={item.objectType ?? ""}
              onChange={(e) =>
                change({ ...item, objectType: e.target.value, properties: [] })
              }
            >
              {!object && (
                <option value={item.objectType ?? ""}>
                  {item.objectType || "Choose object type"}
                </option>
              )}
              {objects.map((o) => (
                <option value={o.apiName} key={o.apiName}>
                  {o.apiName}
                </option>
              ))}
            </select>
          </label>
          <PropertyList
            item={object}
            selected={item.properties}
            change={(properties) => change({ ...item, properties })}
          />
        </div>
      )}
      {expanded && (
        <div className="lg-series">
          <label>
            Description
            <input
              maxLength={500}
              value={item.description ?? ""}
              onChange={(e) => change({ ...item, description: e.target.value })}
            />
          </label>
          <label>
            Requirement
            <select
              value={item.required === false ? "optional" : "required"}
              onChange={(e) =>
                change({ ...item, required: e.target.value === "required" })
              }
            >
              <option value="required">Required</option>
              <option value="optional">Optional</option>
            </select>
          </label>
        </div>
      )}
    </div>
  );
}
export function FieldEditor({
  inputs,
  update,
  catalog,
}: {
  inputs: AipLogicInput[];
  update: (args: Field[]) => void;
  catalog: OntologyCatalog | null;
}) {
  function append() {
    update([
      ...inputs,
      { name: nextName("input", inputs), type: "string", required: true },
    ]);
  }
  if (!inputs.length)
    return (
      <div className="lg-blank">
        <div className="lg-mini-graphic" aria-hidden="true">
          <span />
          <div />
          <span />
        </div>
        <div>
          함수에 필요한 값이나 객체를 입력으로 지정하세요.
          <br />
          <button type="button" className="aip-btn" onClick={append}>
            <CirclePlus size={14} /> Add function inputs
          </button>
        </div>
      </div>
    );
  return (
    <div className="lg-inputs">
      {inputs.map((item, i) => (
        <FieldRow
          key={i}
          index={i}
          item={item}
          objects={catalog?.objectTypes ?? []}
          change={(field) =>
            update(inputs.map((v, j) => (i === j ? field : v)))
          }
          remove={() => update(inputs.filter((_, j) => i !== j))}
        />
      ))}
      <button
        type="button"
        className="aip-btn"
        disabled={inputs.length >= 24}
        onClick={append}
      >
        <CirclePlus size={14} />
        Add input
      </button>
    </div>
  );
}
export function VarPill({ item }: { item: Shape }) {
  return (
    <span className="lg-variable" title={typeTitle(item)}>
      <small data-type={item.type}>
        {item.type === "object" ? (
          <Boxes size={13} />
        ) : item.type === "string" ? (
          "”"
        ) : item.type === "boolean" ? (
          "✓"
        ) : (
          "ƒx"
        )}
      </small>
      {item.name}
    </span>
  );
}
