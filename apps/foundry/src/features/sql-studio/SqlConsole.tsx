import { useState } from "react";
import { useNavigate } from "react-router";
import { ArrowUpRight, ChevronDown, TerminalSquare } from "lucide-react";
import { useDrafts } from "./Drafts";
import { scratch } from "./sql-model";
import { SqlWorkspace } from "./SqlWorkspace";

type Props = { source: string; version: string; onClose?: () => void };

export function SqlConsole({ source, version, onClose }: Props) {
  const [draft, change] = useState(() => scratch(source, version));
  const { open } = useDrafts();
  const navigate = useNavigate();
  function expand() {
    open(draft, source);
    navigate("/sql-studio");
  }
  return (
    <section
      className="code-workspace flex h-full min-h-0 flex-col overflow-hidden border-t bg-card"
      aria-label="SQL 콘솔"
    >
      <div className="flex h-8 shrink-0 items-center gap-2 border-b px-2">
        <TerminalSquare size={14} className="text-primary" />
        <span className="shrink-0 font-semibold">SQL 콘솔</span>
        <span className="truncate text-muted-foreground">{source}</span>
        <button className="ide-action ml-auto text-primary" onClick={expand}>
          <ArrowUpRight size={13} />
          SQL Studio에서 열기
        </button>
        {onClose && (
          <button className="ide-icon" title="SQL 콘솔 접기" onClick={onClose}>
            <ChevronDown size={14} />
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1">
        <SqlWorkspace
          draft={draft}
          source={source}
          embedded
          change={(update) => change((d) => ({ ...d, ...update }))}
        />
      </div>
    </section>
  );
}
