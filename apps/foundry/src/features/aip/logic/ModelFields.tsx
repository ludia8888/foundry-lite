import { VariableName } from "./VariableName";
import type { AipAgentTool, AipScalar } from "@foundry-lite/sdk";
import { useState } from "react";
import {
  BookOpen,
  ChevronDown,
  HelpCircle,
  Plus,
  Search,
  X,
} from "lucide-react";
import { IconButton } from "../studio/common";
import type { Editor } from "./use-function";
import { PropertyList } from "./Fields";
import { Task } from "./Expressions";
import { label, nextName, primitives, type Block, type Shape } from "./values";

type Model = Extract<Block, { kind: "llm" }>;
type Props = {
  editor: Editor;
  scope: Shape[];
  value: Model;
  change: (v: Model) => void;
};
function ToolRows({
  editor,
  tools,
  update,
}: {
  editor: Editor;
  tools: AipAgentTool[];
  update: (items: AipAgentTool[]) => void;
}) {
  const objects = editor.catalog?.objectTypes ?? [];
  function patch(i: number, fields: Partial<AipAgentTool>) {
    update(tools.map((t, j) => (i === j ? { ...t, ...fields } : t)));
  }
  return (
    <>
      {tools.map((tool, i) => (
        <div className="lg-tool" key={i}>
          <div className="lg-series">
            <label>
              Tool name
              <input
                placeholder="Name"
                value={tool.name}
                maxLength={64}
                onChange={(e) => patch(i, { name: e.target.value })}
              />
            </label>
            <label>
              Tool
              <select
                value={tool.kind}
                onChange={(e) =>
                  patch(i, { kind: e.target.value as AipAgentTool["kind"] })
                }
              >
                <option value="search">Query objects</option>
                <option value="lookup">Get one object</option>
              </select>
            </label>
            <label>
              Object type
              <select
                value={tool.objectType}
                onChange={(e) =>
                  patch(i, { objectType: e.target.value, properties: [] })
                }
              >
                <option value="">Choose…</option>
                {objects.map((o) => (
                  <option key={o.apiName}>{o.apiName}</option>
                ))}
              </select>
            </label>
            <IconButton
              icon={X}
              label="Remove tool"
              onClick={() => update(tools.filter((_, j) => i !== j))}
            />
          </div>
          <label>
            Description
            <input
              maxLength={500}
              value={tool.description ?? ""}
              placeholder="이 도구를 언제 사용하나요?"
              onChange={(e) => patch(i, { description: e.target.value })}
            />
          </label>
          <PropertyList
            item={objects.find((o) => o.apiName === tool.objectType)}
            selected={tool.properties}
            change={(properties) => patch(i, { properties })}
          />
        </div>
      ))}
      <button
        className="aip-btn"
        type="button"
        disabled={tools.length >= 8}
        onClick={() =>
          update([
            ...tools,
            {
              name: nextName("query_objects", tools),
              objectType: objects[0]?.apiName ?? "",
              kind: "search",
            },
          ])
        }
      >
        <Plus size={14} />
        Add tool
      </button>
    </>
  );
}
export function ModelFields({ scope, editor, value, change }: Props) {
  const [help, toggle] = useState(false);
  const { modelAlias } = editor.definition;
  const model = editor.models.find((m) => m.alias === modelAlias);
  const max = Math.min(model?.outputLimit ?? 8192, 8192);
  function patch(delta: Partial<Model>) {
    change({ ...value, ...delta });
  }
  return (
    <>
      <div className="lg-segment lg-stack">
        <div className="aip-row">
          <strong>Prompt</strong>
          <span className="lg-flex" />
          <button
            className="aip-link"
            type="button"
            aria-expanded={help}
            onClick={() => toggle((x) => !x)}
          >
            <HelpCircle size={13} />
            {help ? "Hide help" : "Show help"}
          </button>
        </div>
        {help && (
          <div className="lg-info">
            모델의 역할과 지킬 규칙은 Instructions에 적으세요. Task prompt에는
            이번 요청에 사용할 입력값을 연결합니다. 도구가 필요하면 허용할 객체
            유형과 속성을 선택하세요.
          </div>
        )}
        <label>
          Instructions (System prompt) <b>*</b>
          <textarea
            required
            aria-invalid={value.systemPrompt.includes("{{")}
            aria-label="Instructions (System prompt)"
            rows={3}
            placeholder="Define the model’s role and instructions…"
            value={value.systemPrompt}
            maxLength={8000}
            onChange={(e) => patch({ systemPrompt: e.target.value })}
          />
          {value.systemPrompt.includes("{{") && (
            <small className="lg-error" role="alert">
              변수는 아래 Task prompt에 넣으세요. Instructions에는 공통 지침을
              적습니다.
            </small>
          )}
        </label>
        <div className="lg-stack">
          <strong>Tools</strong>
          <small>필요할 때 읽을 수 있는 업무 데이터와 문서를 선택하세요.</small>
          <ToolRows
            editor={editor}
            tools={value.tools ?? []}
            update={(tools) => patch({ tools })}
          />
          <div className="aip-row wrap">
            <label className="lg-check">
              <input
                type="checkbox"
                checked={!!value.searchDocuments}
                onChange={(e) => patch({ searchDocuments: e.target.checked })}
              />
              <Search size={13} />
              Search documents
            </label>
            <label className="lg-check">
              <input
                type="checkbox"
                disabled={value.type !== "string"}
                checked={!!value.citations}
                onChange={(e) => patch({ citations: e.target.checked })}
              />
              <BookOpen size={13} />
              Cite sources
            </label>
          </div>
        </div>
        <div>
          <div className="lg-label">
            Provide input data (Task prompt) <b>*</b>
          </div>
          <Task
            scope={scope}
            text={value.prompt}
            set={(prompt) => patch({ prompt })}
          />
        </div>
      </div>
      <div className="lg-segment lg-stack">
        <strong>Output</strong>
        <div className="lg-series">
          <label>
            Variable name
            <VariableName
              value={value.name}
              change={(name) => patch({ name })}
            />
          </label>
          <label>
            Type
            <select
              value={value.type}
              onChange={(e) =>
                patch({
                  type: e.target.value as AipScalar,
                  citations:
                    e.target.value === "string" ? value.citations : false,
                })
              }
            >
              {primitives.map((k) => (
                <option key={k} value={k}>
                  Primitive · {label(k)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <details className="lg-segment">
        <summary>
          <strong>Model</strong>
          <span className="lg-tag">{model?.model ?? modelAlias}</span>
          {model?.isTest && <small>Test</small>}
          <span className="lg-flex" />
          <ChevronDown size={14} />
        </summary>
        <div className="lg-stack">
          <label>
            Model for this function
            <select
              value={modelAlias}
              onChange={(e) => editor.configure({ modelAlias: e.target.value })}
            >
              {!model && <option value={modelAlias}>{modelAlias}</option>}
              {editor.models.map((m) => (
                <option key={m.alias} value={m.alias}>
                  {m.alias} · {m.model} · {m.revision}
                </option>
              ))}
            </select>
          </label>
          <div className="lg-series">
            <label>
              Temperature · {value.temperature ?? 0}
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={value.temperature ?? 0}
                onChange={(e) => patch({ temperature: e.target.valueAsNumber })}
              />
            </label>
            <label>
              Max output tokens
              <input
                type="number"
                min={1}
                max={max}
                placeholder={String(Math.min(max, 512))}
                value={value.maxOutputTokens ?? ""}
                onChange={(e) =>
                  patch({
                    maxOutputTokens: e.target.value
                      ? e.target.valueAsNumber
                      : undefined,
                  })
                }
              />
            </label>
          </div>
          <small>이 함수의 모든 모델 블록은 같은 모델 버전을 사용합니다.</small>
        </div>
      </details>
    </>
  );
}
