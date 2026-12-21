import { useState } from "react";
import {
  Box,
  Braces,
  Calculator,
  ChevronDown,
  GitBranch,
  ListFilter,
  Plus,
  Repeat2,
  Search,
  Sparkles,
  Variable,
  WandSparkles,
  Waypoints,
  type LucideIcon,
} from "lucide-react";
import { Modal } from "../studio/common";
import { titles, type Kind } from "./values";

export const icons: Record<Kind, LucideIcon> = {
  variable: Variable,
  property: Box,
  llm: Sparkles,
  action: WandSparkles,
  logic: Waypoints,
  function: Braces,
  condition: GitBranch,
  loop: Repeat2,
  transform: Calculator,
};
const hints: Record<Kind, string> = {
  variable: "값을 정의하거나 글을 조합합니다.",
  property: "선택한 객체에서 속성 하나를 읽습니다.",
  llm: "업무 지시문과 데이터로 모델을 실행합니다.",
  action: "객체에 대한 변경안을 검증합니다.",
  function: "온톨로지 함수를 특정 버전으로 실행합니다.",
  logic: "게시된 다른 Logic 함수를 호출합니다.",
  condition: "조건에 따라 한 경로만 실행합니다.",
  loop: "각 항목에 단계를 적용합니다.",
  transform: "계산, 문자열 처리, 목록 합계를 만듭니다.",
};
const groups = [
  { label: "Control flow", Icon: GitBranch, items: ["condition", "loop"] },
  { label: "Ontology", Icon: Box, items: ["property", "action"] },
  { label: "Execute", Icon: Braces, items: ["logic", "function"] },
] satisfies { label: string; Icon: LucideIcon; items: Kind[] }[];
function Palette({
  choose,
  initial,
  close,
}: {
  choose: (v: Kind) => void;
  initial?: Kind[];
  close: () => void;
}) {
  const [q, filter] = useState("");
  const items = (
    initial && !q ? initial : (Object.keys(titles) as Kind[])
  ).filter((key) =>
    (titles[key] + " " + key + " " + hints[key])
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  );
  return (
    <Modal
      title="Add a block"
      detail="앞선 입력이나 결과를 사용해 다음 단계를 추가합니다."
      onClose={close}
    >
      <div className="lg-stack">
        <input
          autoFocus
          aria-label="Find a block"
          placeholder="Search blocks…"
          value={q}
          onChange={(e) => filter(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && items.length) {
              e.preventDefault();
              choose(items[0]);
            }
          }}
        />
        <div className="lg-palette-options">
          {items.map((kind) => {
            const Icon = icons[kind];
            return (
              <button type="button" key={kind} onClick={() => choose(kind)}>
                <span className="lg-kind" data-kind={kind}>
                  <Icon size={16} />
                </span>
                <span>
                  <strong>{titles[kind]}</strong>
                  <small>{hints[kind]}</small>
                </span>
              </button>
            );
          })}
          {!items.length && <small>일치하는 블록이 없습니다.</small>}
        </div>
      </div>
    </Modal>
  );
}
export function AddBlock({
  add,
  compact = false,
  at,
}: {
  add: (kind: Kind) => void;
  compact?: boolean;
  at?: string;
}) {
  const [modal, open] = useState<Kind[] | null>();
  function choose(kind: Kind) {
    open(undefined);
    add(kind);
  }
  return (
    <>
      {at ? (
        <button
          type="button"
          title={"Insert before " + at}
          aria-label={"Insert before " + at}
          className="lg-between"
          onClick={() => open(null)}
        >
          <Plus size={12} />
        </button>
      ) : (
        <div className={"lg-add " + (compact ? "lg-compact" : "")}>
          {!compact && <strong>Add a block</strong>}
          <div className="lg-palette">
            <button type="button" onClick={() => open(null)}>
              <Search size={15} />
              {compact ? "Add a block" : "All blocks"}
              <kbd>/</kbd>
            </button>
            {!compact && (
              <>
                <button type="button" onClick={() => choose("llm")}>
                  <Sparkles size={14} className="lg-purple" />
                  Use LLM
                </button>
                {groups.map(({ label, Icon, items }) => (
                  <button key={label} type="button" onClick={() => open(items)}>
                    <Icon size={14} />
                    {label}
                    <ChevronDown size={12} />
                  </button>
                ))}
                <button
                  type="button"
                  aria-label="Transform"
                  title="Transform"
                  onClick={() => choose("transform")}
                >
                  <ListFilter size={14} />
                  <span>Transform</span>
                </button>
                <button
                  type="button"
                  aria-label="Create variable"
                  title="Create variable"
                  onClick={() => choose("variable")}
                >
                  <Variable size={17} />
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {modal !== undefined && (
        <Palette
          choose={choose}
          initial={modal ?? undefined}
          close={() => open(undefined)}
        />
      )}
    </>
  );
}
