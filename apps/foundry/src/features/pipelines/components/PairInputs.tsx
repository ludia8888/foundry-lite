import { UnionInputs } from "./UnionInputs";
import { ArrowLeftRight, ChevronDown, Plus, X } from "lucide-react";
import { useState } from "react";
import {
  nodeLabel,
  type PipelineCanvasNode,
  type PipelineCanvasGraph,
} from "../pipeline-model";
import { datasetPort } from "../connected-step";
import {
  emptyLink,
  fieldId,
  fieldProjection,
  linkedSources,
  sides,
  swapSides,
  type MatchKeys,
  type StepLink,
} from "../join-columns";

const control =
  "h-8 w-full min-w-0 rounded-sm border bg-white px-2 text-xs disabled:bg-slate-100";
type Change = { link: StepLink; change: (value: StepLink) => void };
type Sources = { left?: PipelineCanvasNode; right?: PipelineCanvasNode };
const types = [
  [
    "inner",
    "일치하는 행만 (Inner)",
    "두 입력에서 조건이 모두 일치하는 행만 남깁니다.",
  ],
  [
    "left",
    "왼쪽 모두 (Left)",
    "왼쪽 행을 모두 남기고 일치하는 오른쪽 행을 붙입니다.",
  ],
  [
    "right",
    "오른쪽 모두 (Right)",
    "오른쪽 행을 모두 남기고 일치하는 왼쪽 행을 붙입니다.",
  ],
  [
    "full outer",
    "양쪽 모두 (Full outer)",
    "두 입력의 모든 행을 남깁니다. 짝이 없는 쪽은 빈 값으로 표시합니다.",
  ],
];

function Match({
  inputs,
  pair,
  change,
  index,
  remove,
}: {
  inputs: Sources;
  pair: MatchKeys;
  change: (pair: MatchKeys) => void;
  index: number;
  remove: () => void;
}) {
  const field = (
    key: "leftKey" | "rightKey",
    label: string,
    node?: PipelineCanvasNode,
  ) => (
    <select
      aria-label={label + (index ? " " + (index + 1) : "")}
      className={control}
      disabled={!node}
      value={pair[key]}
      onChange={(event) => change({ ...pair, [key]: event.target.value })}
    >
      <option value="">열 선택</option>
      {node?.schema?.map((column) => (
        <option key={column.name} value={column.name}>
          {column.name} · {column.type}
        </option>
      ))}
    </select>
  );
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_124px_minmax(0,1fr)_26px] items-center gap-2">
      {field("leftKey", "왼쪽 기준 열", inputs.left)}
      <select
        className={control}
        aria-label={"빈 값 처리 " + (index + 1)}
        value={pair.nullSafe ? "safe" : "sql"}
        onChange={(event) =>
          change({
            ...pair,
            nullSafe: event.target.value === "safe" || undefined,
          })
        }
      >
        <option value="sql">같음</option>
        <option value="safe">빈 값도 같음</option>
      </select>
      {field("rightKey", "오른쪽 기준 열", inputs.right)}
      {index > 0 && (
        <button
          type="button"
          className="rounded-sm p-1 hover:bg-slate-100"
          aria-label={"조건 " + (index + 1) + " 삭제"}
          onClick={remove}
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}

function AdvancedJoin({ link, inputs, change }: Change & { inputs: Sources }) {
  const selected = fieldProjection(link, inputs);
  return (
    <div className="space-y-3 rounded border bg-slate-50 p-3">
      <label className="flex flex-wrap items-center gap-2">
        오른쪽 열 이름 접두사
        <input
          className={control + " max-w-48 font-mono"}
          value={link.prefix}
          placeholder="예: customer_"
          onChange={(event) =>
            change({ ...link, prefix: event.target.value, renamed: {} })
          }
        />
        <span className="ml-auto text-muted-foreground">
          결과 {selected.length}열
        </span>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        {sides.map((side) => {
          const columns = inputs[side]?.schema ?? [];
          const ids = columns.map((c) => fieldId(side, c.name));
          const all = ids.every((id) => !link.excluded.includes(id));
          const selectedSide = selected.filter((f) => f.side === side);
          const select = (list: string[], enabled: boolean) => {
            const other = link.excluded.filter((key) => !list.includes(key));
            change({
              ...link,
              excluded: enabled ? other : [...other, ...list],
            });
          };
          const caption = side === "left" ? "왼쪽" : "오른쪽";
          return (
            <section
              key={side}
              className="rounded-sm border bg-white"
              aria-label={caption + " 출력 열"}
            >
              <div className="flex items-center justify-between gap-2 border-b bg-slate-100 px-2 py-1.5">
                <strong className="truncate">
                  {caption} · {inputs[side] ? nodeLabel(inputs[side]!) : ""}
                </strong>
                <button
                  type="button"
                  className="shrink-0 text-primary"
                  onClick={() => select(ids, !all)}
                >
                  {all ? "전체 해제" : "전체 선택"}
                </button>
              </div>
              <div className="max-h-48 overflow-y-auto">
                {columns.map((c) => {
                  const id = fieldId(side, c.name),
                    name = selectedSide.find((f) => f.source === c.name)?.name;
                  return (
                    <label
                      key={id}
                      className="flex items-center gap-1.5 border-b px-2 py-1.5 last:border-0 hover:bg-blue-50"
                    >
                      <input
                        type="checkbox"
                        aria-label={caption + " " + c.name + " 포함"}
                        checked={!!name}
                        onChange={(event) => select([id], event.target.checked)}
                      />
                      <span
                        className="truncate font-mono text-[11px]"
                        title={c.name}
                      >
                        {c.name}
                      </span>
                      {name && name !== c.name && (
                        <span
                          className="ml-auto truncate text-blue-700"
                          title={name}
                        >
                          → {name}
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function JoinOptions({ inputs, link, change }: Change & { inputs: Sources }) {
  const [advanced, setAdvanced] = useState(
    Boolean(
      link.excluded.length || link.prefix || Object.keys(link.renamed).length,
    ),
  );
  const pairs = [
    { leftKey: link.leftKey, rightKey: link.rightKey, nullSafe: link.nullSafe },
    ...link.additionalKeys,
  ];
  return (
    <>
      <div className="grid items-center gap-2 sm:grid-cols-[110px_195px_1fr]">
        <label htmlFor="join-mode" className="font-medium">
          결합 방식
        </label>
        <select
          id="join-mode"
          className={control}
          value={link.joinType}
          onChange={(event) =>
            change({ ...link, joinType: event.target.value })
          }
        >
          {types.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <span className="text-muted-foreground">
          {types.find(([value]) => value === link.joinType)?.[2]}
        </span>
      </div>
      <div className="grid items-start gap-2 border-t pt-3 sm:grid-cols-[110px_1fr]">
        <strong className="pt-2 font-medium">입력 순서</strong>
        <div className="min-w-0 space-y-3">
          <div className="grid grid-cols-[minmax(0,1fr)_124px_minmax(0,1fr)_26px] items-center gap-2">
            <span className="truncate rounded-sm bg-blue-50 px-2 py-2 text-blue-900">
              왼쪽 · {inputs.left ? nodeLabel(inputs.left) : "선택 전"}
            </span>
            <button
              className="flex items-center justify-center gap-1 rounded-sm border p-1 disabled:opacity-50"
              type="button"
              disabled={!inputs.left || !inputs.right}
              onClick={() => change(swapSides(link))}
              aria-label="좌우 바꾸기"
            >
              <ArrowLeftRight className="size-3.5" />
              교환
            </button>
            <span className="truncate rounded-sm bg-teal-50 px-2 py-2 text-teal-900">
              오른쪽 · {inputs.right ? nodeLabel(inputs.right) : "선택 전"}
            </span>
          </div>
          {pairs.map((pair, index) => (
            <Match
              key={index}
              index={index}
              pair={pair}
              inputs={inputs}
              change={(next) =>
                change(
                  index
                    ? {
                        ...link,
                        additionalKeys: link.additionalKeys.map((p, i) =>
                          i === index - 1 ? next : p,
                        ),
                      }
                    : { ...link, ...next },
                )
              }
              remove={() =>
                change({
                  ...link,
                  additionalKeys: link.additionalKeys.filter(
                    (_, i) => i !== index - 1,
                  ),
                })
              }
            />
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="flex items-center gap-1 rounded-sm border px-2 py-1 text-primary disabled:opacity-50"
              disabled={pairs.length >= 16 || !inputs.right}
              onClick={() =>
                change({
                  ...link,
                  additionalKeys: [
                    ...link.additionalKeys,
                    { leftKey: "", rightKey: "" },
                  ],
                })
              }
            >
              <Plus className="size-3.5" />
              결합 조건 추가
            </button>
            <span className="text-muted-foreground">
              모든 조건을 충족해야 합니다. ‘빈 값도 같음’은 두 값이 모두 비었을
              때도 연결합니다.
            </span>
          </div>
        </div>
      </div>
      <div className="space-y-2 border-t pt-3">
        <button
          type="button"
          className="flex items-center gap-1 text-primary"
          disabled={!inputs.right}
          aria-expanded={advanced}
          onClick={() => setAdvanced(!advanced)}
        >
          <ChevronDown className={"size-4 " + (advanced ? "rotate-180" : "")} />
          고급 설정
        </button>
        {advanced && (
          <AdvancedJoin link={link} change={change} inputs={inputs} />
        )}
      </div>
    </>
  );
}

export function PairInputs({
  graph,
  source,
  join,
  link,
  change,
}: Change & {
  graph: PipelineCanvasGraph;
  source: PipelineCanvasNode;
  join: boolean;
}) {
  const others = graph.nodes.filter(
    (node) => node.id !== source.id && datasetPort(node),
  );
  const second = others.find((node) => node.id === link.secondId);
  const more = others.filter((node) => node.id !== link.secondId);
  return (
    <div className="space-y-3 p-4">
      <label className="grid items-center gap-2 sm:grid-cols-[110px_1fr]">
        <span className="font-medium">두 번째 입력</span>
        <select
          className={control}
          value={link.secondId}
          onChange={(event) =>
            change({
              ...emptyLink(),
              secondId: event.target.value,
              unionOthers:
                join || !event.target.value
                  ? []
                  : link.unionOthers.map((id) =>
                      id === event.target.value ? link.secondId : id,
                    ),
              joinType: link.joinType,
            })
          }
        >
          <option value="">데이터 선택</option>
          {others.map((node) => (
            <option key={node.id} value={node.id}>
              {nodeLabel(node)} · {node.id}
            </option>
          ))}
        </select>
      </label>
      {!others.length && <p>먼저 다른 데이터셋을 그래프에 추가하세요.</p>}
      {join ? (
        <JoinOptions
          inputs={linkedSources(source, second, link)}
          link={link}
          change={change}
        />
      ) : (
        <>
          <p>
            이름과 순서, 유형이 일치하는 입력을 합칩니다. 중복 행도 유지됩니다.
          </p>
          {second && (
            <UnionInputs
              key={second.id}
              source={source}
              others={[
                second,
                ...link.unionOthers.flatMap((id) =>
                  more.filter((n) => n.id === id),
                ),
              ]}
            />
          )}
          {second && more.length > 0 && (
            <fieldset className="space-y-2 rounded border p-3">
              <legend className="px-1 font-medium">함께 합칠 입력 선택</legend>
              {more.map((n) => (
                <label key={n.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={link.unionOthers.includes(n.id)}
                    onChange={(event) =>
                      change({
                        ...link,
                        unionOthers: event.target.checked
                          ? [...link.unionOthers, n.id]
                          : link.unionOthers.filter((id) => id !== n.id),
                      })
                    }
                  />
                  {nodeLabel(n)} · {n.id}
                </label>
              ))}
            </fieldset>
          )}
        </>
      )}
    </div>
  );
}
