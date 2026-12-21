import { useState } from "react";
import {
  Bot,
  MessagesSquare,
  Moon,
  Plus,
  Search,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import type { AipThreadInfo } from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import {
  Busy,
  IconButton,
  Issue,
  Modal,
  timeLabel,
  useCommandKey,
} from "../studio/common";
import type { Prefs } from "./use-options";

type Props = {
  items: AipThreadInfo[];
  active: string;
  start: () => void;
  go: (id: string) => void;
  close: () => void;
  prefs: Prefs;
  refresh: () => Promise<void>;
};

export function History({
  items,
  active,
  start,
  go,
  close,
  prefs,
  refresh,
}: Props) {
  const { threads } = useFoundryLiteClient().aip;
  const [question, search] = useState("");
  const [target, ask] = useState<AipThreadInfo>();
  const [busy, mark] = useState(false);
  const [error, fail] = useState<unknown>(null);
  const key = useCommandKey();
  const filtered = items.filter((t) =>
    (t.title + " " + t.name)
      .toLocaleLowerCase()
      .includes(question.trim().toLocaleLowerCase()),
  );
  async function remove(item: AipThreadInfo) {
    if (busy) return;
    mark(true);
    fail(null);
    try {
      const body = { expectedRevision: item.revision };
      await threads.delete(
        item.id,
        body,
        key.key("thread-delete", [item.id, body]),
      );
      ask(undefined);
      key.reset();
      if (item.id === active) start();
      await refresh();
    } catch (e) {
      fail(e);
    } finally {
      mark(false);
    }
  }
  return (
    <aside className="threads-history" aria-label="Threads history">
      <div className="aip-row">
        <label className="aip-search">
          <Search size={14} />
          <input
            placeholder="Search..."
            aria-label="대화 검색"
            value={question}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <button className="aip-btn" onClick={start}>
          <Plus size={14} />
          New
        </button>
        <IconButton
          icon={X}
          className="threads-mobile-x"
          label="기록 닫기"
          onClick={close}
        />
      </div>
      <div className="threads-list">
        {!active && !question && (
          <div className="threads-record selected">
            <MessagesSquare size={18} />
            <span>
              New conversation<small>새 대화</small>
            </span>
          </div>
        )}
        {filtered.map((item) => (
          <div
            className={
              "threads-record " + (item.id === active ? "selected" : "")
            }
            key={item.id}
          >
            <button
              onClick={() => go(item.id)}
              aria-current={item.id === active ? "true" : undefined}
              title={item.title}
            >
              {item.ref === "_threads" ? (
                <MessagesSquare size={18} />
              ) : (
                <Bot size={18} />
              )}
              <span>
                <b>{item.title}</b>
                <small>
                  {item.messageCount} messages · {timeLabel(item.updatedAt)}
                </small>
              </span>
            </button>
            <IconButton
              icon={Trash2}
              label={item.title + " 삭제"}
              disabled={item.status === "running"}
              onClick={() => {
                fail(null);
                ask(item);
              }}
            />
          </div>
        ))}
        {question && !filtered.length && <p>일치하는 대화가 없습니다.</p>}
      </div>
      <div className="aip-row threads-theme">
        {prefs.prefs.theme === "dark" ? <Moon size={14} /> : <Sun size={14} />}
        <select
          value={prefs.prefs.theme}
          aria-label="Threads theme"
          onChange={(e) =>
            prefs.remember({
              theme: e.target.value === "dark" ? "dark" : "light",
            })
          }
        >
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </div>
      {target && (
        <Modal
          title="Delete thread?"
          detail="기록에서 삭제한 대화는 다시 열 수 없습니다. 원본 PDF와 감사용 기록은 유지됩니다."
          onClose={() => {
            if (!busy) ask(undefined);
          }}
        >
          <b>{target.title}</b>
          <Issue error={error} />
          {busy ? (
            <Busy />
          ) : (
            <div className="aip-row">
              <button
                className="aip-btn aip-end"
                onClick={() => ask(undefined)}
              >
                Cancel
              </button>
              <button
                className="aip-btn"
                style={{ color: "var(--danger)" }}
                onClick={() => void remove(target)}
              >
                Delete thread
              </button>
            </div>
          )}
        </Modal>
      )}
    </aside>
  );
}
