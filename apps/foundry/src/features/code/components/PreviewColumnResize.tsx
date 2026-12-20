import { useRef } from "react";

const minimum = 88,
  maximum = 720;
function clamp(width: number) {
  return Math.min(maximum, Math.max(minimum, Math.round(width)));
}
export function previewColumnWidth(name: string, kind: string) {
  const chars = Array.from(name).reduce(
    (n, ch) => n + (ch.charCodeAt(0) > 127 ? 2 : 1),
    0,
  );
  const isText = /VARCHAR|TEXT|STRING|TIMESTAMP/i.test(kind);
  return Math.min(290, Math.max(isText ? 170 : 126, chars * 8 + 40));
}
export function PreviewColumnResize({
  name,
  width,
  resize,
}: {
  name: string;
  width: number;
  resize: (px?: number) => void;
}) {
  const start = useRef<{ left: number; initial: number } | null>(null);
  return (
    <div
      role="separator"
      aria-label={name + " 열 너비"}
      aria-orientation="vertical"
      aria-valuemin={minimum}
      aria-valuemax={maximum}
      aria-valuenow={width}
      aria-valuetext={width + "픽셀"}
      className="absolute bottom-0 right-0 top-0 w-2 cursor-col-resize touch-none border-r-2 border-transparent outline-none hover:border-blue-500 focus-visible:border-blue-500"
      title="열 너비 조절 · 두 번 클릭하여 복원"
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        start.current = { left: e.clientX, initial: width };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const drag = start.current;
        if (!drag || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        resize(clamp(drag.initial + e.clientX - drag.left));
      }}
      onLostPointerCapture={() => {
        start.current = null;
      }}
      onDoubleClick={() => resize()}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          resize();
          return;
        }
        const step = e.shiftKey ? 40 : 12;
        const n = (
          {
            ArrowLeft: width - step,
            ArrowRight: width + step,
            Home: minimum,
            End: maximum,
          } as Record<string, number>
        )[e.key];
        if (n !== undefined) {
          e.preventDefault();
          resize(clamp(n));
        }
      }}
    />
  );
}
