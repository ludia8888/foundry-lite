import type { TransformSqlPreview } from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useEffect, useRef, useState } from "react";
import { queriesToRun, type SqlDraft, type SqlSelection } from "./sql-model";

type Page =
  | { sql: string; result: TransformSqlPreview }
  | { sql: string; error: unknown };

export function useSqlRun(draft: SqlDraft) {
  const client = useFoundryLiteClient();
  const [pages, setPages] = useState<Page[]>([]);
  const [selected, setSelected] = useState(0);
  const [progress, setProgress] = useState("");
  const [issue, setIssue] = useState("");
  const [executed, setExecuted] = useState<SqlDraft | null>(null);
  const active = useRef<symbol | null>(null);
  useEffect(
    () => () => {
      active.current = null;
    },
    [],
  );
  async function run(selection: SqlSelection, all = false) {
    if (active.current) return;
    const queries = queriesToRun(draft.sql, selection, all);
    setIssue("");
    if (!queries.length || queries.length > 8) {
      setIssue(
        queries.length
          ? "한 번에 최대 8문장만 선택하세요."
          : "실행할 SQL 문장을 입력하거나 선택하세요.",
      );
      return;
    }
    const token = Symbol();
    active.current = token;
    setExecuted(draft);
    setPages([]);
    setSelected(0);
    for (const [i, sql] of queries.entries()) {
      setProgress(i + 1 + " / " + queries.length);
      try {
        const result = await client.transforms.queryDatasets({ ...draft, sql });
        if (active.current !== token) return;
        setPages((pages) => [...pages, { sql, result }]);
        setSelected(i);
      } catch (error) {
        if (active.current !== token) return;
        setPages((pages) => [...pages, { sql, error }]);
        setSelected(i);
        break;
      }
    }
    active.current = null;
    setProgress("");
  }
  const stale =
    executed != null && JSON.stringify(executed) !== JSON.stringify(draft);
  return { pages, selected, select: setSelected, stale, run, issue, progress };
}
export type SqlRun = ReturnType<typeof useSqlRun>;
