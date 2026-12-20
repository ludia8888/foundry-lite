import type { SqlObjectTable } from "@foundry-lite/sdk";
import { Box, KeyRound } from "lucide-react";
export function ObjectSqlSuggestions({ table }: { table: SqlObjectTable }) {
  return (
    <aside
      className="min-w-0 flex-1 overflow-auto border-l bg-slate-50/60 p-2 text-[11px]"
      aria-label="자동 완성 객체 정보"
    >
      <h4 className="flex items-center gap-1 text-xs font-medium">
        <Box size={13} className="shrink-0 text-blue-600" />
        <span className="truncate">{table.displayName}</span>
      </h4>
      <p className="my-1.5 break-all font-mono text-[10px] text-slate-500">
        {table.rid}
      </p>
      <div className="divide-y rounded border bg-white">
        {Object.entries(table.columns).map(([name, type]) => (
          <div key={name} className="flex items-center gap-1 px-1.5 py-1">
            {name === table.primaryKey && (
              <KeyRound size={11} className="shrink-0 text-amber-600" />
            )}
            <span className="truncate" title={name}>
              {name}
            </span>
            <span
              className="ml-auto max-w-[46%] truncate text-slate-500"
              title={type}
            >
              {type}
            </span>
          </div>
        ))}
      </div>
    </aside>
  );
}
