import { useState } from "react";
import { useNavigate } from "react-router";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useScreenQuery } from "@/lib/use-screen-query";
import { WorksheetSaveDialog } from "./WorksheetSaveDialog";
import { ArrowUpRight, ChevronDown, Save, TerminalSquare } from "lucide-react";
import { useDrafts } from "./Drafts";
import { scratch } from "./sql-model";
import { SqlWorkspace } from "./SqlWorkspace";

type Props = { source: string; version: string; onClose?: () => void };

export function SqlConsole({ source, version, onClose }: Props) {
  const [draft, change] = useState(() => scratch(source, version));
  const { open } = useDrafts();
  const navigate = useNavigate();
  const client = useFoundryLiteClient();
  const rights = useScreenQuery(["console-sql-permissions"], () =>
    client.transforms.sqlPermissions(),
  );
  const [saving, show] = useState(false);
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
        <span className="ml-auto" />
        {rights.data?.canSaveWorksheets && (
          <button
            className="ide-action"
            onClick={() => show(true)}
            disabled={!draft.sql.trim()}
            aria-label="워크시트 저장"
          >
            <Save size={13} />
            <span className="hidden sm:block">워크시트 저장</span>
          </button>
        )}
        <button className="ide-action text-primary" onClick={expand}>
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
          permissions={rights.data ?? undefined}
          change={(update) => change((d) => ({ ...d, ...update }))}
        />
      </div>
      {saving && (
        <WorksheetSaveDialog
          draft={draft}
          close={() => show(false)}
          onSaved={(id) =>
            navigate("/sql-studio?worksheetId=" + encodeURIComponent(id))
          }
        />
      )}
    </section>
  );
}
