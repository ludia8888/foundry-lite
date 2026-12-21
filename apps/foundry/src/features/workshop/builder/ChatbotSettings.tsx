import { useState } from "react";
import { Bot, Boxes, ExternalLink, RefreshCw } from "lucide-react";
import { Link } from "react-router";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import type { AipStudioFile } from "@foundry-lite/sdk";
import { useScreenQuery } from "@/lib/use-screen-query";
import { slots } from "@/features/aip/studio/SelectionInputs";
import {
  collectPageWidgets,
  createVariable,
  type AppDefinition,
  type AppVariable,
  type AppWidget,
  type VariableType,
} from "../lib/app-model";
import {
  type ChatbotConfig,
  type TableBinding,
  workshopType,
  outputFields,
} from "../lib/chat-config";
import "./chatbot-settings.css";

type Props = {
  widget: AppWidget;
  definition: AppDefinition;
  update: (cfg?: ChatbotConfig, variable?: AppVariable) => void;
};
type Patch = (value: Partial<ChatbotConfig>, variable?: AppVariable) => void;
function changed<T>(
  values: Record<string, T> | undefined,
  name: string,
  value: T | undefined,
) {
  const copy = { ...values };
  if (value === undefined) delete copy[name];
  else copy[name] = value;
  return copy;
}

export function ChatbotSettings(props: Props) {
  const { widget, update } = props;
  const client = useFoundryLiteClient();
  const current = widget.config.chatbot;
  const [search, find] = useState("");
  const bots = useScreenQuery(
    ["workshop-chatbots", client.requestContext],
    () => client.aip.studio.list(),
  );
  const file = useScreenQuery(
    [
      "workshop-chatbot",
      client.requestContext,
      current?.sourceRef,
      current?.version,
    ],
    () =>
      client.aip.studio.get(current!.sourceRef, { version: current?.version }),
    { enabled: !!current },
  );
  const options =
    bots.data?.items.filter(
      (item) =>
        item.resourceType === "aip_publication" &&
        item.metadata.studioKind === "chatbot" &&
        (item.sourceRef === current?.sourceRef ||
          item.displayName
            .toLocaleLowerCase()
            .includes(search.toLocaleLowerCase())),
    ) ?? [];
  const patch: Patch = (changes, variable) => {
    if (current) update({ ...current, ...changes }, variable);
  };
  const selected =
    file.data?.kind === "chatbot" &&
    file.data.resource.sourceRef === current?.sourceRef
      ? file.data
      : null;
  return (
    <section className="ws-bot-settings" aria-label="AIP Chatbot configuration">
      <div className="ws-bot-heading">
        <Bot size={16} /> AIP Chatbot{" "}
        <button
          type="button"
          aria-label="Refresh chatbots"
          onClick={() => {
            void bots.reload();
            if (current) void file.reload();
          }}
        >
          <RefreshCw size={13} />
        </button>
      </div>
      <h4>Base configuration</h4>
      <label>
        AIP Chatbot
        <select
          aria-label="Published chatbot"
          value={current?.sourceRef ?? ""}
          onChange={(e) =>
            update(e.target.value ? { sourceRef: e.target.value } : undefined)
          }
        >
          <option value="">Select an AIP Chatbot…</option>
          {current &&
            !options.some((item) => item.sourceRef === current.sourceRef) && (
              <option value={current.sourceRef}>연결 확인 필요</option>
            )}
          {options.map((item) => (
            <option key={item.rid} value={item.sourceRef}>
              {item.displayName}
            </option>
          ))}
        </select>
      </label>
      {(bots.data?.items.length ?? 0) > 6 && (
        <input
          aria-label="Search published chatbots"
          placeholder="Search for a chatbot…"
          value={search}
          onChange={(e) => find(e.target.value)}
        />
      )}
      {bots.error || file.error ? (
        <p role="alert">챗봇과 이 버전에 접근할 수 있는지 확인하세요.</p>
      ) : bots.isLoading || file.isLoading ? (
        <p>연결을 확인하고 있습니다.</p>
      ) : null}
      <Link
        className="ws-bot-link"
        to="/workspace/chatbot-studio"
        target="_blank"
        rel="noopener"
      >
        Chatbot Studio <ExternalLink size={11} />
      </Link>
      {current && selected?.kind === "chatbot" && selected.isPublished && (
        <Connections {...props} cfg={current} file={selected} patch={patch} />
      )}
    </section>
  );
}

type Connection = Props & {
  cfg: ChatbotConfig;
  file: AipStudioFile;
  patch: Patch;
};
function Connections({ cfg, file, widget, definition, patch }: Connection) {
  const ui = file.definition;
  const versions = new Set(
    file.history.flatMap((v) => (v.version ? [v.version] : [])),
  );
  if (cfg.version) versions.add(cfg.version);
  const page = definition.pages.find((p) =>
    collectPageWidgets(p).some((w) => w.id === widget.id),
  );
  const tables = page
    ? collectPageWidgets(page).filter(
        (w) => w.kind === "objectTable" && w.config.objectApiName,
      )
    : [];
  const objects = slots(file);
  const inputs = ui.inputs ?? [];
  const outputs = outputFields(ui);
  const vars = definition.variables;
  return (
    <>
      <label>
        Published version
        <select
          aria-label="Published version"
          value={cfg.version ?? ""}
          onChange={(e) =>
            patch({
              version: e.target.value ? Number(e.target.value) : undefined,
            })
          }
        >
          <option value="">
            Latest · v{Number(file.resource.metadata.publishedVersion)}
          </option>
          {[...versions]
            .sort((a, b) => b - a)
            .map((v) => (
              <option key={v} value={v}>
                v{v} · Fixed
              </option>
            ))}
        </select>
      </label>
      <label className="ws-bot-toggle">
        Show reasoning
        <input
          type="checkbox"
          checked={!!cfg.showReasoning}
          onChange={(e) => patch({ showReasoning: e.target.checked })}
        />
      </label>
      {cfg.showReasoning && (
        <small>답변이 사용한 자료, 실행 단계와 소요 시간을 표시합니다.</small>
      )}
      <h4>Application state</h4>
      {inputs.map((input) => {
        const mapping = cfg.inputs?.[input.name];
        const selected =
          mapping && "tableId" in mapping
            ? "row:" + mapping.tableId
            : mapping?.variableId;
        return (
          <div key={input.name} className="ws-bot-group">
            <strong>{input.name}</strong>
            <VariablePicker
              name={input.name + " input"}
              label={"Read · " + input.type}
              choices={vars}
              kind={workshopType(input.type)}
              selected={selected}
              options={
                input.type === "string"
                  ? tables.map((t, i) => [
                      "row:" + t.id,
                      tableName(t, i) + " · 현재 행 ID",
                    ])
                  : []
              }
              onChange={(value, newVar) =>
                patch(
                  {
                    inputs: changed(
                      cfg.inputs,
                      input.name,
                      value
                        ? value.startsWith("row:")
                          ? { tableId: value.slice(4) }
                          : { variableId: value }
                        : undefined,
                    ),
                  },
                  newVar,
                )
              }
            />
          </div>
        );
      })}
      {objects.map((slot) => (
        <div key={slot.name} className="ws-bot-group">
          <strong>
            <Boxes size={13} />
            {slot.name}
          </strong>
          <TablePicker
            name={slot.name}
            type={slot.objectType}
            choices={tables}
            selected={cfg.selections?.[slot.name]}
            onChange={(value) =>
              patch({ selections: changed(cfg.selections, slot.name, value) })
            }
          />
          <small>최대 {slot.limit}건 · 선택한 행만 사용합니다.</small>
        </div>
      ))}
      {outputs.map((output) => (
        <div key={output.name} className="ws-bot-group">
          <strong>{output.name}</strong>
          <VariablePicker
            name={output.name + " output"}
            label={"Write · " + output.type}
            choices={vars}
            kind={workshopType(output.type)}
            selected={cfg.outputs?.[output.name]}
            onChange={(value, newVar) =>
              patch(
                { outputs: changed(cfg.outputs, output.name, value) },
                newVar,
              )
            }
          />
        </div>
      ))}
      {!inputs.length && !outputs.length && !objects.length && (
        <p>
          Chatbot Studio에서 변수를 정의하고 게시하면 앱에서 연결할 수 있습니다.
        </p>
      )}
      <details open={!!(cfg.textbox || cfg.lastUser || cfg.lastAssistant)}>
        <summary>Message input and output variables</summary>
        {(
          [
            ["textbox", "Textbox variable"],
            ["lastUser", "User input variable"],
            ["lastAssistant", "Agent output variable"],
          ] as const
        ).map(([key, label]) => (
          <VariablePicker
            key={key}
            name={label}
            label={label}
            choices={vars}
            kind="string"
            selected={cfg[key]}
            onChange={(value, newVar) => patch({ [key]: value }, newVar)}
          />
        ))}
        {cfg.textbox && (
          <small>
            다른 입력 위젯에서 이 변수를 변경하면 질문으로 전송됩니다. 대화가
            진행 중이면 입력창에 보관합니다.
          </small>
        )}
      </details>
    </>
  );
}

function tableName(t: AppWidget, index: number) {
  return (t.config.title || t.config.objectApiName) + " · 표 " + (index + 1);
}
function TablePicker({
  name,
  type,
  choices,
  selected,
  onChange,
}: {
  name: string;
  type: string;
  choices: AppWidget[];
  selected?: TableBinding;
  onChange: (next?: TableBinding) => void;
}) {
  const rows = choices.filter((t) => t.config.objectApiName === type);
  const sources = rows.flatMap((t, i) => {
    const group = [
      {
        tableId: t.id,
        output: "active" as const,
        label: tableName(t, i) + " · 현재 행",
      },
    ];
    return t.config.enableMultiSelect === false
      ? group
      : [
          ...group,
          {
            tableId: t.id,
            output: "selected" as const,
            label: tableName(t, i) + " · 체크한 행",
          },
        ];
  });
  const index = sources.findIndex(
    (s) => s.tableId === selected?.tableId && s.output === selected?.output,
  );
  return (
    <label>
      Object set · {type}
      <select
        aria-label={name + " object set"}
        value={index}
        onChange={(e) => {
          const s = sources[Number(e.target.value)];
          onChange(s ? { tableId: s.tableId, output: s.output } : undefined);
        }}
      >
        <option value="-1">
          {selected && index < 0 ? "표 연결 확인 필요" : "Select object set…"}
        </option>
        {sources.map((s, i) => (
          <option value={i} key={s.tableId + s.output}>
            {s.label}
          </option>
        ))}
      </select>
      {!sources.length && <small>같은 페이지에 {type} 표를 추가하세요.</small>}
    </label>
  );
}
type Picker = {
  name: string;
  label: string;
  choices: AppVariable[];
  kind: VariableType;
  selected?: string;
  options?: Array<[string, string]>;
  onChange: (value?: string, added?: AppVariable) => void;
};
function VariablePicker({
  name,
  label,
  choices,
  kind,
  selected,
  options = [],
  onChange,
}: Picker) {
  const filtered = choices.filter((v) => v.type === kind);
  const missing =
    selected &&
    !filtered.some((v) => v.id === selected) &&
    !options.some(([id]) => id === selected);
  function pick(key: string) {
    if (key !== "__create__") {
      onChange(key || undefined);
      return;
    }
    let value = name;
    let i = 1;
    while (choices.some((v) => v.name === value)) value = name + " " + ++i;
    const variable = createVariable(value, kind);
    onChange(variable.id, variable);
  }
  return (
    <label>
      {label}
      <select
        aria-label={name}
        value={selected ?? ""}
        onChange={(e) => pick(e.target.value)}
      >
        <option value="">Select {kind} variable…</option>
        {missing && <option value={selected}>변수 연결 확인 필요</option>}
        <option value="__create__">＋ New {kind} variable</option>
        {filtered.map((v) => (
          <option key={v.id} value={v.id}>
            {v.name}
          </option>
        ))}
        {options.map(([id, text]) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
