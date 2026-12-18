import type { DatasetSqlResult, SqlObjectCatalog } from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useEffect, useRef, useState } from "react";
import { queriesToRun, type SqlDraft, type SqlSelection } from "./sql-model";

type Page =
  | { sql: string; result: DatasetSqlResult }
  | { sql: string; error: unknown };

export function useSqlRun(
  draft: SqlDraft,
  maxRows: number,
  objects?: SqlObjectCatalog,
) {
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
    if (!maxRows) {
      setIssue(
        draft.mode === "object"
          ? "객체 목록과 권한을 확인하세요."
          : "SQL 조회 권한을 확인하세요.",
      );
      return;
    }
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
        const result =
          draft.mode === "object"
            ? await client.transforms.queryObjectsSql({
                sql,
                limit: Math.min(1000, draft.limit),
                ontologyVersionId: objects?.ontologyVersionId,
              })
            : await client.transforms.queryDatasets({
                ...draft,
                sql,
                limit: Math.min(maxRows, draft.limit),
              });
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
    executed != null &&
    (JSON.stringify(executed) !== JSON.stringify(draft) ||
      (draft.mode === "object" &&
        pages.some(
          (p) =>
            "result" in p &&
            p.result.inputs.some(
              (i) => i.versionId !== objects?.ontologyVersionId,
            ),
        )));
  return {
    pages,
    selected,
    select: setSelected,
    stale,
    run,
    issue,
    progress,
    objects,
  };
}
export type SqlRun = ReturnType<typeof useSqlRun>;
