import type {
  AipLogicExpression,
  AipLogicScalar,
  OntologyCatalogProperty,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { Plus, X } from "lucide-react";
import { useScreenQuery } from "@/lib/use-screen-query";
import { IconButton, Issue } from "../studio/common";
import { Bindings, Expression } from "./Expressions";
import { ScalarType } from "./InputForm";
import {
  label,
  listArg,
  transforms,
  unary,
  type Block,
  type Expr,
  type Operation,
  type Shape,
} from "./values";
import type { Editor } from "./use-function";

type Execute = Extract<Block, { kind: "function" | "logic" }>;
type Named = { scope: Shape[]; editor: Editor };
function InvocationFields({
  value: b,
  scope,
  change,
  editor,
}: Named & { value: Execute; change: (v: Block) => void }) {
  const client = useFoundryLiteClient();
  const functions = editor.catalog?.functionTypes ?? [];
  const ref = b.kind === "logic" ? b.ref : "";
  const versions = useScreenQuery(
    ["logic-callee", client.requestContext, ref],
    () => client.aip.studio.get(ref),
    { enabled: !!ref },
  );
  const current = versions.data?.kind === "logic" ? versions.data : undefined;
  const selected = editor.options.find((item) => item.sourceRef === ref);
  return (
    <div className="lg-stack">
      {b.kind === "function" ? (
        <>
          <div className="lg-series">
            <label>
              Ontology function
              <select
                value={b.function}
                onChange={(e) => {
                  const next = functions.find(
                    (f) => f.apiName === e.target.value,
                  );
                  change({
                    ...b,
                    function: e.target.value,
                    version: next?.version ?? "v1",
                    arguments: {},
                  });
                }}
              >
                <option value="">Select a function…</option>
                {functions.map((f) => (
                  <option key={f.apiName} value={f.apiName}>
                    {f.displayName} · {f.apiName}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Version
              <input
                aria-label="Function version"
                value={b.version}
                onChange={(e) => change({ ...b, version: e.target.value })}
              />
            </label>
          </div>
          <label>
            Result property
            <input
              placeholder="Single output"
              value={b.resultKey ?? ""}
              onChange={(e) =>
                change({ ...b, resultKey: e.target.value || undefined })
              }
            />
          </label>
          <small>읽기 전용 함수와 고정 버전을 선택하세요.</small>
        </>
      ) : (
        <>
          <div className="lg-series">
            <label>
              Published Logic function
              <select
                aria-label="Published Logic function"
                value={b.ref}
                onChange={(e) => {
                  const row = editor.options.find(
                    (f) => f.sourceRef === e.target.value,
                  );
                  change({
                    ...b,
                    ref: e.target.value,
                    version: Number(row?.metadata.publishedVersion ?? 1),
                    arguments: {},
                  });
                }}
              >
                <option value="">Select a function…</option>
                {ref && !selected && <option value={ref}>{ref}</option>}
                {editor.options.map((item) => (
                  <option key={item.rid} value={item.sourceRef}>
                    {item.displayName} · v
                    {String(item.metadata.publishedVersion)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Version
              <select
                value={b.version}
                onChange={(e) =>
                  change({ ...b, version: Number(e.target.value) })
                }
              >
                {!current?.history.some((h) => h.version === b.version) && (
                  <option value={b.version}>v{b.version}</option>
                )}
                {current?.history.map((h) => (
                  <option key={h.version} value={h.version}>
                    v{h.version}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <Issue error={versions.error} />
          {current?.definition.inputs.length ? (
            <button
              type="button"
              className="aip-btn"
              onClick={() => {
                const args = Object.fromEntries(
                  current.definition.inputs.map((i) => [
                    i.name,
                    b.arguments?.[i.name] ??
                      (scope.some((s) => s.name === i.name)
                        ? { ref: i.name }
                        : { literal: "" }),
                  ]),
                );
                change({ ...b, arguments: { ...b.arguments, ...args } });
              }}
            >
              Add declared inputs
            </button>
          ) : null}
        </>
      )}
      <Bindings
        value={b.arguments}
        change={(args) => change({ ...b, arguments: args })}
        scope={scope}
      />
      <div className="lg-series">
        <ScalarType
          title="Return type"
          value={b.type}
          change={(type) => change({ ...b, type })}
        />
        <label>
          Collection
          <select
            value={b.collection ?? ""}
            onChange={(e) =>
              change({
                ...b,
                collection: (e.target.value ||
                  undefined) as Execute["collection"],
              })
            }
          >
            <option value="">Single</option>
            <option value="list">List</option>
            <option value="array">Array</option>
          </select>
        </label>
      </div>
    </div>
  );
}

function initial(type: AipLogicScalar, array = false): Expr {
  return {
    literal: array
      ? []
      : type === "boolean"
        ? false
        : ["double", "integer"].includes(type)
          ? 0
          : "",
  };
}
export function inferType(property?: OntologyCatalogProperty): AipLogicScalar {
  const t = property?.dataType.toLowerCase() ?? "";
  if (["integer", "long", "int", "short"].includes(t)) return "integer";
  if (["double", "float", "decimal", "number"].includes(t)) return "double";
  if (["timestamp", "boolean", "date"].includes(t)) return t as AipLogicScalar;
  return "string";
}
function transformDefaults(
  op: Operation,
  scope: Shape[],
): AipLogicExpression[] {
  const numeric = ["add", "subtract", "multiply", "divide"].includes(op);
  const item = scope
    .filter(
      (o) =>
        (listArg(op) ? !!o.collection : !o.collection) &&
        (!numeric || o.type === "double" || o.type === "integer"),
    )
    .at(-1);
  const left: Expr = item
    ? { ref: item.name }
    : { literal: listArg(op) ? [] : numeric ? 0 : "" };
  if (unary(op)) return [left];
  return [left, { literal: numeric ? 1 : op === "join" ? ", " : "" }];
}
type Leaf = Exclude<Block, { kind: "llm" | "loop" | "condition" }>;
export function LeafFields({
  value: b,
  change,
  scope,
  editor,
}: Named & { value: Leaf; change: (v: Block) => void }) {
  const objects = scope.filter((o) => o.type === "object" && !o.collection);
  const target =
    b.kind === "property"
      ? b.source
      : b.kind === "action"
        ? b.target
        : undefined;
  const source = objects.find((o) => o.name === target);
  const object = editor.catalog?.objectTypes.find(
    (o) => o.apiName === source?.objectType,
  );
  if (b.kind === "variable") {
    return (
      <div className="lg-stack">
        <div className="lg-series">
          <ScalarType
            value={b.type}
            change={(type) =>
              change({ ...b, type, value: initial(type, !!b.collection) })
            }
          />
          <label>
            Collection
            <select
              value={b.collection ?? ""}
              onChange={(e) =>
                change({
                  ...b,
                  collection: (e.target.value || undefined) as
                    | "array"
                    | "list"
                    | undefined,
                  value: initial(b.type, !!e.target.value),
                })
              }
            >
              <option value="">Single</option>
              <option value="list">List</option>
              <option value="array">Array</option>
            </select>
          </label>
        </div>
        <label>Value</label>
        <Expression
          value={b.value}
          label="Variable value"
          array={!!b.collection}
          kind={b.type}
          change={(value) => change({ ...b, value })}
          scope={scope}
        />
      </div>
    );
  }
  if (b.kind === "transform")
    return (
      <div className="lg-stack">
        <label>
          Transform
          <select
            value={b.op}
            onChange={(e) => {
              const op = e.target.value as Operation;
              change({ ...b, op, args: transformDefaults(op, scope) });
            }}
          >
            {transforms.map((op) => (
              <option key={op} value={op}>
                {label(op)}
              </option>
            ))}
          </select>
        </label>
        {b.args.map((arg, i) => (
          <div className="aip-row" key={i}>
            <Expression
              value={arg}
              change={(next) =>
                change({
                  ...b,
                  args: b.args.map((x, j) => (i === j ? next : x)),
                })
              }
              label={"Argument " + (i + 1)}
              scope={scope}
            />
            {b.args.length > 2 && (
              <IconButton
                icon={X}
                label={"Remove argument " + (i + 1)}
                onClick={() =>
                  change({ ...b, args: b.args.filter((_, j) => i !== j) })
                }
              />
            )}
          </div>
        ))}
        {b.op === "concat" && b.args.length < 12 && (
          <button
            type="button"
            className="aip-btn"
            onClick={() => change({ ...b, args: [...b.args, { literal: "" }] })}
          >
            <Plus size={14} /> Add argument
          </button>
        )}
      </div>
    );
  if (b.kind === "function" || b.kind === "logic")
    return <InvocationFields value={b} {...{ scope, change, editor }} />;
  return (
    <div className="lg-stack">
      <div className="lg-series">
        <label>
          Object
          <select
            value={target}
            onChange={(e) =>
              change(
                b.kind === "property"
                  ? { ...b, source: e.target.value, property: "" }
                  : { ...b, target: e.target.value, actionType: "" },
              )
            }
          >
            <option value="">Choose object…</option>
            {objects.map((o) => (
              <option value={o.name} key={o.name}>
                {o.name} · {o.objectType}
              </option>
            ))}
          </select>
        </label>
        {b.kind === "property" ? (
          <>
            <label>
              Property
              <select
                value={b.property}
                onChange={(e) =>
                  change({
                    ...b,
                    property: e.target.value,
                    type: inferType(
                      object?.properties.find(
                        (p) => p.apiName === e.target.value,
                      ),
                    ),
                  })
                }
              >
                <option value="">Choose property…</option>
                {object?.properties
                  .filter(
                    (p) =>
                      !source?.properties?.length ||
                      source.properties.includes(p.apiName),
                  )
                  .map((p) => (
                    <option key={p.apiName} value={p.apiName}>
                      {p.apiName}
                    </option>
                  ))}
              </select>
            </label>
            <ScalarType
              value={b.type}
              change={(type) => change({ ...b, type })}
            />
          </>
        ) : (
          <label>
            Action type
            <select
              value={b.actionType}
              onChange={(e) => {
                change({ ...b, actionType: e.target.value, parameters: {} });
              }}
            >
              <option value="">Choose action…</option>
              {object?.actions
                .filter((a) => a.enabled)
                .map((a) => (
                  <option key={a.apiName} value={a.apiName}>
                    {a.displayName} · {a.apiName}
                  </option>
                ))}
            </select>
          </label>
        )}
      </div>
      {!source && (
        <small>입력에 객체를 추가하거나 반복문의 각 항목을 선택하세요.</small>
      )}
      {b.kind === "action" && (
        <>
          <Bindings
            scope={scope}
            title="Parameters"
            value={b.parameters}
            change={(parameters) => change({ ...b, parameters })}
          />
          <div className="lg-info">
            제안만 만듭니다. 검토를 요청하려면 앞에 Use LLM 블록을 두고 이
            제안을 최종 결과로 선택한 뒤 게시된 함수를 실행하세요.
          </div>
        </>
      )}
    </div>
  );
}
