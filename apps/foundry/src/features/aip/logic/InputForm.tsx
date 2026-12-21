import { useEffect, useId, useState } from "react";
import type { AipLogicScalar } from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import {
  Boxes,
  Check,
  ChevronDown,
  Copy,
  SquareArrowOutUpRight,
} from "lucide-react";
import { Link } from "react-router";
import { useScreenQuery } from "@/lib/use-screen-query";
import { IconButton } from "../studio/common";
import {
  label,
  scalars,
  typeTitle,
  textOf,
  type Field,
  type RawInputs,
} from "./values";

function ObjectInput({
  type,
  id,
  value,
  update,
}: {
  type: string;
  id: string;
  value: string;
  update: (s: string) => void;
}) {
  const client = useFoundryLiteClient();
  const [filter, set] = useState("");
  const [query, search] = useState("");
  const [open, expand] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => search(filter.trim()), 220);
    return () => clearTimeout(t);
  }, [filter]);
  const options = useScreenQuery(
    ["logic-entry", client.requestContext, type, query],
    () =>
      client.objects.generic.query(type, {
        limit: 20,
        ...(query ? { search: query } : {}),
      }),
    { enabled: open && !!type },
  );
  return (
    <div
      className="lg-obj"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) expand(false);
      }}
    >
      <div className="aip-row">
        <span className="lg-obj-field">
          <Boxes size={14} />
          <input
            id={id}
            autoComplete="off"
            value={value}
            placeholder={type + " ID"}
            onChange={(e) => {
              set(e.target.value);
              update(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") expand(false);
              if (e.key === "ArrowDown") expand(true);
            }}
          />
          {value && (
            <Link
              title="Open object"
              to={
                "/objects?objectType=" +
                encodeURIComponent(type) +
                "&objectId=" +
                encodeURIComponent(value)
              }
              target="_blank"
            >
              <SquareArrowOutUpRight size={14} />
            </Link>
          )}
          <IconButton
            icon={ChevronDown}
            label={"Choose " + type}
            aria-expanded={open}
            onClick={() => {
              set("");
              expand((v) => !v);
            }}
          />
        </span>
        <IconButton
          icon={Copy}
          label="Copy object ID"
          disabled={!value}
          onClick={() =>
            void navigator.clipboard.writeText(value).catch(() => undefined)
          }
        />
      </div>
      {open && (
        <div className="lg-obj-list">
          <input
            aria-label={"Find " + type}
            placeholder="Search…"
            value={filter}
            onChange={(e) => set(e.target.value)}
          />
          {options.data?.items.map((row) => (
            <button
              type="button"
              key={row.objectId}
              onClick={() => {
                update(row.objectId);
                expand(false);
              }}
            >
              <Boxes size={13} />
              {row.objectId}
              {row.objectId === value && <Check size={14} />}
            </button>
          ))}
          {!options.data?.items.length && (
            <small>
              {options.isLoading
                ? "Loading…"
                : options.error
                  ? "목록을 읽을 수 없습니다. ID를 입력하세요."
                  : "검색 결과가 없습니다."}
            </small>
          )}
        </div>
      )}
    </div>
  );
}
export function ScalarType({
  value,
  change,
  title = "Type",
}: {
  value: AipLogicScalar;
  change: (v: AipLogicScalar) => void;
  title?: string;
}) {
  return (
    <label>
      {title}
      <select
        value={value}
        onChange={(e) => change(e.target.value as AipLogicScalar)}
      >
        {scalars.map((s) => (
          <option key={s} value={s}>
            {label(s)}
          </option>
        ))}
      </select>
    </label>
  );
}
function Entry({
  field,
  value,
  update,
}: {
  field: Field;
  value: string;
  update: (s: string) => void;
}) {
  const id = useId();
  const placeholder =
    field.default != null
      ? textOf(field.default)
      : field.collection
        ? "쉼표로 구분하거나 배열을 입력하세요"
        : field.type === "timestamp"
          ? "2026-02-01T12:00:00Z"
          : "";
  return (
    <div className="lg-entry">
      <label htmlFor={id}>
        {field.name}
        {field.required !== false && field.default == null && (
          <b aria-hidden="true"> *</b>
        )}{" "}
        <small>{typeTitle(field)}</small>
      </label>
      {field.collection ? (
        <textarea
          id={id}
          rows={2}
          value={value}
          placeholder={placeholder}
          onChange={(e) => update(e.target.value)}
        />
      ) : field.type === "object" ? (
        <ObjectInput type={field.objectType ?? ""} {...{ id, value, update }} />
      ) : field.type === "boolean" ? (
        <select id={id} value={value} onChange={(e) => update(e.target.value)}>
          <option value="">{placeholder || "Choose…"}</option>
          <option value="true">True</option>
          <option value="false">False</option>
        </select>
      ) : field.type === "string" ? (
        <textarea
          id={id}
          rows={2}
          value={value}
          placeholder={placeholder}
          onChange={(e) => update(e.target.value)}
        />
      ) : (
        <input
          id={id}
          type={field.type === "date" ? "date" : "text"}
          inputMode={
            ["double", "integer"].includes(field.type) ? "decimal" : "text"
          }
          value={value}
          placeholder={placeholder}
          onChange={(e) => update(e.target.value)}
        />
      )}
      {field.description && <small>{field.description}</small>}
    </div>
  );
}
export function InputForm({
  fields,
  values,
  change,
  disabled = false,
}: {
  fields: Field[];
  values: RawInputs;
  change: (v: RawInputs) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="lg-stack">
      {fields.length ? (
        fields.map((f, i) => (
          <Entry
            key={i}
            field={f}
            value={Object.hasOwn(values, f.name) ? values[f.name] : ""}
            update={(v) => change({ ...values, [f.name]: v })}
          />
        ))
      ) : (
        <small>No inputs</small>
      )}
    </fieldset>
  );
}
