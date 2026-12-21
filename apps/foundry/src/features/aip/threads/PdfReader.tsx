import { useEffect, useRef, useState } from "react";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { getDocument } from "./load-pdf";
import {
  ArrowDown,
  ArrowUp,
  Download,
  Maximize,
  Minus,
  Plus,
  RotateCw,
  Search,
} from "lucide-react";
import { Busy, IconButton, Issue, Modal } from "../studio/common";
import "./threads.css";
import { saveBlob } from "./export";

type Props = {
  versionId: string;
  title: string;
  page?: number;
  excerpt?: string;
  close: () => void;
};

export default function PdfReader({
  versionId,
  title,
  page = 1,
  excerpt,
  close,
}: Props) {
  const client = useFoundryLiteClient();
  const [document, ready] = useState<{ pdf: PDFDocumentProxy; blob: Blob }>();
  const [failure, fail] = useState<unknown>(null);
  useEffect(() => {
    const controller = new AbortController();
    let task: ReturnType<typeof getDocument> | undefined;
    async function render() {
      const blob = await client.media.versions.readContent(versionId, {
        signal: controller.signal,
      });
      const buffer = await blob.arrayBuffer();
      if (controller.signal.aborted) return;
      if (blob.type.split(";")[0] !== "application/pdf")
        throw Error("PDF 형식을 확인할 수 없습니다.");
      task = getDocument({
        data: new Uint8Array(buffer),
        useWasm: false,
        useWorkerFetch: false,
        maxImageSize: 16000000,
      });
      const pdf = await task.promise;
      if (!Number.isInteger(page) || page < 1 || page > pdf.numPages)
        throw Error("선택한 페이지를 찾을 수 없습니다.");
      if (!controller.signal.aborted) ready({ pdf, blob });
    }
    void render().catch((error) => {
      if (!controller.signal.aborted) fail(error);
    });
    return () => {
      controller.abort();
      void task?.destroy();
    };
  }, [client, versionId, page]);
  return (
    <Modal
      title={title}
      detail={"PDF · " + page + "페이지"}
      wide
      onClose={close}
    >
      <div className="threads-reader">
        <Issue error={failure} />
        {document ? (
          <Pages
            pdf={document.pdf}
            start={page}
            download={() => saveBlob(document.blob, title)}
          />
        ) : (
          !failure && <Busy>권한과 원본을 확인하고 있습니다</Busy>
        )}
        {excerpt && document && (
          <details>
            <summary>답변에 제공한 원문 · {page}쪽</summary>
            <p>{excerpt}</p>
          </details>
        )}
      </div>
    </Modal>
  );
}

function Pages({
  pdf,
  start,
  download,
}: {
  pdf: PDFDocumentProxy;
  start: number;
  download: () => void;
}) {
  const [index, go] = useState(start);
  const [angle, rotate] = useState(0);
  const [zoom, scale] = useState(1);
  const [text, setText] = useState("");
  const [matches, setMatches] = useState<number[]>([]);
  const [busy, mark] = useState(false);
  const [error, fail] = useState<unknown>(null);
  const [visible, width] = useState(640);
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [rendered, show] = useState(false);
  const [pageText, describe] = useState("");
  useEffect(() => {
    const dest = box.current;
    if (!dest) return;
    const observer = new ResizeObserver(() =>
      width(Math.max(150, dest.clientWidth - 24)),
    );
    observer.observe(dest);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    let closed = false;
    let cancel: (() => void) | undefined;
    show(false);
    fail(null);
    describe("");
    async function paint() {
      const page = await pdf.getPage(index);
      const target = canvas.current;
      if (!target || closed) return;
      const rotation = (angle + page.rotate) % 360;
      const dimensions = page.getViewport({ scale: 1, rotation });
      const fit = visible / dimensions.width;
      const ratio = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
      const pixels = Math.sqrt(
        12000000 / (dimensions.width * dimensions.height),
      );
      const viewport = page.getViewport({
        scale: Math.min(fit * zoom * ratio, pixels),
        rotation,
      });
      target.width = Math.ceil(viewport.width);
      target.height = Math.ceil(viewport.height);
      target.style.width = viewport.width / ratio + "px";
      const job = page.render({ canvas: target, viewport });
      cancel = () => job.cancel();
      await job.promise;
      if (closed) return;
      show(true);
      box.current?.scrollTo(0, 0);
      const content = await page.getTextContent();
      if (!closed)
        describe(content.items.map((i) => ("str" in i ? i.str : "")).join(" "));
    }
    void paint().catch((e) => {
      if (!closed) fail(e);
    });
    return () => {
      closed = true;
      cancel?.();
    };
  }, [pdf, index, angle, zoom, visible]);
  useEffect(() => {
    const query = text.trim().toLocaleLowerCase();
    let disposed = false;
    setMatches([]);
    mark(!!query);
    if (!query) return;
    async function search() {
      const hits: number[] = [];
      for (let i = 1; i <= pdf.numPages && !disposed; i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        if (
          content.items
            .map((x) => ("str" in x ? x.str : ""))
            .join(" ")
            .toLocaleLowerCase()
            .includes(query)
        )
          hits.push(i);
      }
      if (!disposed) {
        setMatches(hits);
        if (hits.length) go(hits[0]);
        mark(false);
      }
    }
    const timer = setTimeout(
      () =>
        void search().catch((e) => {
          if (!disposed) {
            fail(e);
            mark(false);
          }
        }),
      300,
    );
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [text, pdf]);
  return (
    <>
      <div className="aip-row wrap threads-viewport">
        <IconButton
          icon={ArrowUp}
          label="이전 페이지"
          onClick={() => go(index - 1)}
          disabled={index <= 1}
        />
        <input
          type="number"
          aria-label="PDF 페이지"
          min={1}
          max={pdf.numPages}
          key={index}
          defaultValue={index}
          onBlur={(e) => {
            const value = Number(e.currentTarget.value);
            if (Number.isInteger(value) && value >= 1 && value <= pdf.numPages)
              go(value);
            else e.currentTarget.value = String(index);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
        />
        <span>/ {pdf.numPages}</span>
        <IconButton
          icon={ArrowDown}
          label="다음 페이지"
          onClick={() => go(index + 1)}
          disabled={index >= pdf.numPages}
        />
        <IconButton
          icon={Minus}
          label="축소"
          disabled={zoom <= 0.5}
          onClick={() => scale(zoom - 0.25)}
        />
        {Math.round(zoom * 100)}%
        <IconButton
          icon={Plus}
          label="확대"
          disabled={zoom >= 3}
          onClick={() => scale(zoom + 0.25)}
        />
        <IconButton
          icon={Maximize}
          label="너비에 맞춤"
          onClick={() => scale(1)}
        />
        <IconButton
          icon={RotateCw}
          label="시계 방향 회전"
          onClick={() => rotate(angle + 90)}
        />
        <IconButton
          icon={Download}
          label="원본 PDF 다운로드"
          onClick={download}
        />
        <label className="aip-row">
          <Search size={14} />
          <input
            value={text}
            placeholder="문서 검색"
            aria-label="문서 검색"
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        {text.trim() &&
          (busy ? (
            <Busy />
          ) : (
            <button
              className="aip-link"
              disabled={!matches.length}
              onClick={() => go(matches.find((m) => m > index) ?? matches[0])}
            >
              {matches.length}쪽 검색됨
            </button>
          ))}
      </div>
      <Issue error={error} />
      <div
        ref={box}
        className="threads-pdf-sheet"
        aria-busy={!rendered && !error}
      >
        <canvas
          ref={canvas}
          style={{ visibility: rendered ? "visible" : "hidden" }}
          aria-label={"PDF 원본 " + index + "페이지"}
          data-page={rendered ? index : undefined}
        />
        <span className="sr-only">{pageText}</span>
      </div>
    </>
  );
}
