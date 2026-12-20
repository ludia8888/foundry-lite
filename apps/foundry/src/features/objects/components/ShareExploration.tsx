import type { FoundryLiteOntologyObjectView as View } from "@foundry-lite/sdk/react";
import { useState } from "react";
import { fileUrl } from "../lib/saved-exploration";
import { Copy, Users } from "lucide-react";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

import {
  createExploration,
  createPillId,
  FILTER_OPS,
  type ComparisonSpec,
  type Exploration,
  type ExplorationSnapshot,
  type FilterPill,
  type SavedScope,
} from "../lib/explorer-model";
import { PEER_COLORS } from "./ComparisonBar";

function validRecord(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === "object" && !Array.isArray(x);
}
function invalid(): never {
  throw new Error("탐색 링크의 조건을 확인할 수 없습니다.");
}

function readPill(view: View, input: unknown): FilterPill {
  if (!validRecord(input) || typeof input.value !== "string") return invalid();
  const field = view.properties.find((p) => p.apiName === input.property);
  const op = FILTER_OPS.find((item) => item.op === input.op);
  if (!field || !op) return invalid();
  return {
    id: createPillId(),
    property: field.apiName,
    dataType: field.dataType,
    op: op.op,
    value: input.value,
  };
}

function snapshot(view: View, input: unknown): ExplorationSnapshot {
  if (
    !validRecord(input) ||
    !Array.isArray(input.pills) ||
    input.pills.length > 100 ||
    typeof input.search !== "string"
  )
    return invalid();
  return {
    pills: input.pills.map((p) => readPill(view, p)),
    search: input.search,
  };
}

function readScope(input: unknown): SavedScope {
  if (
    !validRecord(input) ||
    typeof input.id !== "string" ||
    !input.id ||
    typeof input.name !== "string"
  )
    return invalid();
  return { id: input.id, name: input.name };
}

function comparison(view: View, input: unknown): ComparisonSpec {
  if (!validRecord(input) || !validRecord(input.target)) return invalid();
  const t = input.target;
  const target: ComparisonSpec["target"] =
    t.kind === "condition"
      ? { kind: "condition", pill: readPill(view, t.pill) }
      : t.kind === "saved"
        ? { kind: "saved", ...readScope(t) }
        : t.kind === "all"
          ? { kind: "all" }
          : invalid();
  return {
    base: snapshot(view, input.base),
    target,
    side: input.side === "secondary" ? "secondary" : "primary",
    color: PEER_COLORS.find((x) => x === input.color) ?? PEER_COLORS[0],
  };
}

export function openExploration(view: View, hash: string): Exploration {
  const current = createExploration(view.apiName);
  if (!hash.startsWith("#explore=")) return current;
  if (hash.length > 16000) return invalid();
  const input: unknown = JSON.parse(decodeURIComponent(hash.slice(9)));
  if (
    !validRecord(input) ||
    input.version !== 1 ||
    input.typeName !== view.apiName
  )
    return invalid();
  const state = snapshot(view, input);
  return {
    ...current,
    ...state,
    history: [state],
    savedScope: input.savedScope ? readScope(input.savedScope) : undefined,
    comparison: input.comparison
      ? comparison(view, input.comparison)
      : undefined,
  };
}

function shareUrl(current: Exploration) {
  if (current.file)
    return new URL(
      fileUrl(current.file.id, current.file.version),
      window.location.origin,
    ).href;
  if (current.linkOrigin) return null;
  const { typeName, pills, search, comparison, savedScope } = current;
  const url = new URL(window.location.pathname, window.location.origin);
  url.searchParams.set("objectType", typeName);
  const state = JSON.stringify(
    { version: 1, typeName, pills, search, comparison, savedScope },
    (key, v) =>
      key === "id" && typeof v === "string" && v.startsWith("pill-")
        ? undefined
        : v,
  );
  url.hash = "explore=" + encodeURIComponent(state);
  return url.hash.length <= 16000 ? url.href : null;
}

export function ShareExploration({ current }: { current: Exploration }) {
  const [message, setMessage] = useState("");
  const url = shareUrl(current);
  return (
    <Popover onOpenChange={() => setMessage("")}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex h-8 items-center gap-1.5 rounded px-1.5 text-[13px] font-medium text-[#404854] hover:bg-accent"
        >
          <Users size={16} />
          공유
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 space-y-2 text-xs leading-5" align="end">
        <strong className="text-sm">탐색 링크 공유</strong>
        {url ? (
          <>
            {current.file ? (
              <p>
                저장한 버전 {current.file.version}의 링크입니다. 저장 전 변경은
                포함되지 않습니다. 파일과 데이터 열람 권한은 별도로 확인합니다.
              </p>
            ) : (
              <p>
                링크에 검색어, 필터 값과 비교 조건이 포함됩니다. 열람 권한은
                그대로 유지되며, 받는 사람은 본인이 볼 수 있는 데이터만
                조회합니다.
              </p>
            )}
            <input
              className="w-full rounded border bg-slate-50 p-1"
              aria-label="탐색 링크"
              readOnly
              value={url}
              onFocus={(e) => e.target.select()}
            />
            <button
              className="flex items-center gap-1 rounded bg-[#2d72d2] px-3 py-1 text-white"
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(url);
                  setMessage("링크를 복사했습니다.");
                } catch {
                  setMessage("위 주소를 선택해 복사해 주세요.");
                }
              }}
            >
              <Copy size={13} />
              링크 복사
            </button>
            <p role="status">{message}</p>
          </>
        ) : (
          <p>
            연결된 객체의 식별자나 긴 조건은 링크에 담지 않습니다. 목록을
            저장하고 다시 연 뒤 공유해 주세요.
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
