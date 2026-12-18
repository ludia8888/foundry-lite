import { useState } from "react";
import { useNavigate } from "react-router";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useScreenQuery } from "@/lib/use-screen-query";
import { WorksheetSaveDialog } from "./WorksheetSaveDialog";
import { ArrowUpRight, ChevronDown, Save, TerminalSquare } from "lucide-react";
import { useDrafts } from "./Drafts";
import { scratch, type SqlDraft } from "./sql-model";
import { objectScratch } from "./object-sql-model";
import { SqlWorkspace } from "./SqlWorkspace";

type Props = {
  source: string;
  version: string;
  onClose?: () => void;
  objectType?: string;
  sources?: string[];
};

export function SqlConsole({
  source: original,
  version,
  onClose,
  objectType,
  sources,
}: Props) {
  const [target, choose] = useState(objectType ? "@object" : original);
  const source = target === "@object" && objectType ? objectType : target;
  const [edits, remember] = useState<Map<string, SqlDraft>>(() => new Map());
  const draft =
    edits.get(target) ??
    (target === "@object"
      ? objectScratch(source)
      : scratch(source, target === original ? version : ""));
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
        {objectType ? (
          <>
            <select
              className="min-w-0 max-w-52 truncate rounded-sm border bg-card px-1 py-0.5"
              aria-label="SQL 콘솔 리소스"
              value={target}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="@object">객체 · {objectType}</option>
              {(sources ?? []).map((ref) => (
                <option key={ref} value={ref}>
                  데이터 · {ref}
                </option>
              ))}
            </select>
            <span className="hidden text-muted-foreground md:inline">
              {draft.mode === "object" ? "객체 모드" : "데이터 모드"}
            </span>
          </>
        ) : (
          <span className="truncate text-muted-foreground">{source}</span>
        )}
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
          key={target}
          draft={draft}
          source={source}
          embedded
          permissions={rights.data ?? undefined}
          change={(update) =>
            remember((prev) =>
              new Map(prev).set(target, {
                ...(prev.get(target) ?? draft),
                ...update,
              }),
            )
          }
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
