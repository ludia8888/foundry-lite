import { useRef, useState, useSyncExternalStore } from "react";
import { SqlConsole } from "@/features/sql-studio/SqlConsole";
import type { ConsolePreview } from "@/features/sql-studio/ConsoleHistory";

const narrow = window.matchMedia("(max-width: 820px)");
function onResize(update: () => void) {
  narrow.addEventListener("change", update);
  return () => narrow.removeEventListener("change", update);
}
const clamp = (n: number) => Math.max(24, Math.min(82, Math.round(n)));
export function ExplorationSqlDock({
  source,
  preview,
  close,
}: {
  source: string;
  preview: ConsolePreview;
  close: () => void;
}) {
  const compact = useSyncExternalStore(onResize, () => narrow.matches);
  const [chosen, size] = useState<number | null>(null);
  const height = chosen ?? (compact ? 68 : 45);
  const handle = useRef<{ start: number; initial: number } | null>(null);
  const [full, expand] = useState(false);
  return (
    <div
      id="explorer-sql-panel"
      className={
        full
          ? "fixed inset-0 z-40 flex min-h-0 flex-col bg-card"
          : "relative z-10 flex min-h-0 shrink-0 flex-col bg-card shadow-[0_-2px_4px_#0d22320a] max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:shadow-[0_-7px_25px_#10244022]"
      }
      style={
        full
          ? undefined
          : {
              height: height + "dvh",
              maxHeight: "min(84dvh, calc(100% - 64px))",
            }
      }
    >
      {!full && (
        <div
          role="separator"
          tabIndex={0}
          aria-label="SQL 미리보기 높이"
          aria-controls="explorer-sql-panel"
          aria-orientation="horizontal"
          aria-valuemin={24}
          aria-valuemax={82}
          aria-valuenow={height}
          aria-valuetext={height + "%"}
          title="끌어서 높이 조절 · 두 번 클릭하여 복원"
          className="absolute -top-1 left-0 z-20 flex h-2 w-full cursor-row-resize touch-none items-center justify-center bg-transparent outline-none hover:bg-blue-400/30 focus-visible:bg-blue-400/30"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            handle.current = { start: e.clientY, initial: height };
          }}
          onPointerMove={(e) => {
            const drag = handle.current;
            if (!drag || !e.currentTarget.hasPointerCapture(e.pointerId))
              return;
            size(
              clamp(
                drag.initial +
                  ((drag.start - e.clientY) * 100) / window.innerHeight,
              ),
            );
          }}
          onLostPointerCapture={() => {
            handle.current = null;
          }}
          onDoubleClick={() => size(null)}
          onKeyDown={(e) => {
            const value = (
              {
                ArrowUp: height + 4,
                ArrowDown: height - 4,
                Home: 24,
                End: 82,
              } as Record<string, number>
            )[e.key];
            if (value !== undefined) {
              e.preventDefault();
              size(clamp(value));
            }
          }}
        >
          <span className="h-[3px] w-10 rounded bg-slate-400" />
        </div>
      )}
      <SqlConsole
        source=""
        objectType={source}
        version=""
        onClose={close}
        preview={preview}
        onMaximize={() => expand(!full)}
        maximized={full}
      />
    </div>
  );
}
