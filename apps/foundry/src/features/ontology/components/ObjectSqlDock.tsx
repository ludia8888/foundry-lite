import { useState } from "react";
import { Link } from "react-router";
import { TerminalSquare, ArrowUpRight, ChevronUp } from "lucide-react";
import type { OntologyCatalogObject } from "@foundry-lite/sdk";
import { SqlConsole } from "@/features/sql-studio/SqlConsole";
import { objectTypeDatasources } from "../lib/object-type-draft";

export function ObjectSqlDock({
  published,
  initiallyOpen,
  version,
}: {
  published: OntologyCatalogObject;
  initiallyOpen: boolean;
  version: number;
}) {
  const [expanded, show] = useState(initiallyOpen);
  const [loaded, load] = useState(initiallyOpen);
  const sources = Array.from(
    new Set(
      objectTypeDatasources(published.backing).flatMap((item) =>
        item.dataset ? [item.dataset] : [],
      ),
    ),
  );
  const type = published.apiName;
  if (type.startsWith("[LOG]")) return null;
  return (
    <div className="shrink-0 bg-card">
      {!expanded && (
        <div className="flex h-9 items-center gap-2 border-t px-3 text-xs">
          <button
            className="inline-flex h-full items-center gap-1.5 border-t-2 border-primary pr-2 font-semibold text-primary"
            aria-expanded={false}
            onClick={() => {
              load(true);
              show(true);
            }}
          >
            <TerminalSquare size={14} />
            SQL 콘솔
            <ChevronUp size={13} />
          </button>
          <span className="truncate text-muted-foreground">
            {type} · 활성 버전 v{version}
          </span>
          <Link
            className="ml-auto inline-flex shrink-0 items-center gap-1 text-primary hover:underline"
            to={"/sql-studio?objectType=" + encodeURIComponent(type)}
          >
            SQL Studio <ArrowUpRight size={13} />
          </Link>
        </div>
      )}
      {loaded && (
        <div
          className={
            expanded ? "h-[clamp(225px,39vh,600px)] max-md:h-[51vh]" : "hidden"
          }
        >
          <SqlConsole
            objectType={type}
            sources={sources}
            source={sources[0] ?? ""}
            version=""
            onClose={() => show(false)}
          />
        </div>
      )}
    </div>
  );
}
