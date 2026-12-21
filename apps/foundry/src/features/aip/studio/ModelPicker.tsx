import { useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Cpu,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import type { AipModelChoice } from "@foundry-lite/sdk";
import type { Editor } from "./use-draft";
import { IconButton, Issue, Modal } from "./common";

export function ModelInfo({ model: m }: { model: AipModelChoice }) {
  const capabilities = Object.entries(m.capabilities)
    .filter(([, v]) => v)
    .map(([k]) => k);
  return (
    <div className="aip-model-detail">
      <div className="aip-row">
        <Cpu size={22} />
        <div>
          <strong>{m.model}</strong>
          <p>
            {m.provider} · {m.region}
          </p>
        </div>
      </div>
      <div className="aip-notice">
        {m.isTest
          ? "테스트 전용 모델입니다. 실제 추론 없이 입력을 되돌려 줍니다."
          : "등록된 모델입니다. 조회한 자료와 대화가 모델로 전달됩니다."}
      </div>
      <dl className="aip-props">
        <dt>Alias</dt>
        <dd>{m.alias}</dd>
        <dt>Context window</dt>
        <dd>{m.contextLimit.toLocaleString()} tokens</dd>
        <dt>Max output tokens</dt>
        <dd>{m.outputLimit.toLocaleString()}</dd>
        <dt>Capability</dt>
        <dd>{capabilities.join(", ") || "–"}</dd>
        <dt>Classification</dt>
        <dd>{m.classifications.join(", ")}</dd>
        <dt>Retention</dt>
        <dd>{m.retentionPolicy}</dd>
        <dt>Training</dt>
        <dd>{m.trainingPolicy}</dd>
        <dt>Revision</dt>
        <dd title={m.revision}>
          {m.revision.length > 24 ? m.revision.slice(0, 12) + "…" : m.revision}
        </dd>
      </dl>
    </div>
  );
}
export function ModelPicker({ editor }: { editor: Editor }) {
  const { model, d, configure, models } = editor;
  const [filter, search] = useState("");
  const [kind, toggle] = useState<"all" | "registered" | "test">("all");
  const [hover, select] = useState<AipModelChoice>();
  const [settings, open] = useState(false);
  const menu = useRef<HTMLDetailsElement>(null);
  const list = models.filter(
    (m) =>
      (kind === "all" || (kind === "test") === m.isTest) &&
      [m.model, m.provider, m.alias]
        .join(" ")
        .toLowerCase()
        .includes(filter.trim().toLowerCase()),
  );
  const info =
    hover && list.includes(hover)
      ? hover
      : model && list.includes(model)
        ? model
        : list[0];
  const limit = Math.min(model?.outputLimit ?? 512, 8192);
  return (
    <div className="aip-model">
      <details ref={menu} className="aip-popup">
        <summary
          title={d.modelAlias}
          aria-label="Select model"
          className="aip-btn"
        >
          <Cpu size={15} />
          <span>{model?.model ?? d.modelAlias}</span>
          {model?.isTest && <em>TEST</em>}
          <ChevronDown size={14} />
        </summary>
        <div className="aip-model-menu">
          <div>
            <label className="aip-search">
              <Search size={15} />
              <input
                type="search"
                value={filter}
                placeholder="Search…"
                aria-label="Search models"
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <div className="aip-tabs">
              {(["all", "registered", "test"] as const).map((k) => (
                <button
                  key={k}
                  aria-pressed={kind === k}
                  onClick={() => toggle(k)}
                >
                  {k === "all"
                    ? "All"
                    : k === "registered"
                      ? "Registered"
                      : "Test"}
                </button>
              ))}
            </div>
            {list.map((m) => (
              <button
                key={m.alias}
                className="aip-model-row"
                aria-pressed={m.alias === d.modelAlias}
                onFocus={() => select(m)}
                onMouseEnter={() => select(m)}
                onClick={() => {
                  configure({
                    modelAlias: m.alias,
                    maxOutputTokens: Math.min(
                      d.maxOutputTokens ?? 512,
                      m.outputLimit,
                    ),
                  });
                  menu.current!.open = false;
                }}
              >
                <Cpu size={15} />
                <span>
                  {m.model}
                  <small>
                    {m.alias} · {m.isTest ? "Test" : m.provider}
                  </small>
                </span>
                {m.alias === d.modelAlias && <Check size={14} />}
              </button>
            ))}
            {list.length === 0 && (
              <p className="aip-empty">모델을 찾지 못했습니다.</p>
            )}
            <Issue error={editor.modelError} />
          </div>
          {info && <ModelInfo model={info} />}
        </div>
      </details>
      <IconButton
        icon={SlidersHorizontal}
        label="Model settings"
        onClick={() => open(true)}
      />
      {settings && (
        <Modal
          title="Model settings"
          detail={model?.model}
          onClose={() => open(false)}
        >
          <div className="aip-form">
            <label>
              Temperature · {(d.temperature ?? 0).toFixed(1)}
              <input
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={d.temperature ?? 0}
                onChange={(e) =>
                  configure({ temperature: Number(e.target.value) })
                }
              />
            </label>
            <label>
              Max output tokens
              <input
                type="number"
                min={1}
                max={limit}
                value={d.maxOutputTokens ?? Math.min(512, limit)}
                onChange={(e) =>
                  configure({
                    maxOutputTokens: Math.max(
                      1,
                      Math.min(limit, Number(e.target.value)),
                    ),
                  })
                }
              />
            </label>
            <div className="aip-row">
              <button
                className="aip-btn"
                onClick={() =>
                  configure({
                    temperature: 0,
                    maxOutputTokens: Math.min(limit, 512),
                  })
                }
              >
                Reset
              </button>
              <button
                className="aip-btn primary aip-end"
                onClick={() => open(false)}
              >
                Done
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
