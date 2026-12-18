import { useRef, useState } from "react";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import type { ActionRowsState } from "../hooks/use-action-rows";
import { actionCsvTemplate, ACTION_CSV_BYTES } from "../lib/action-table-csv";

type Change = ReturnType<ActionRowsState["previewCsv"]>;
type Diff = { id: string; field: string; before: unknown; after: unknown };
type Preview = { change: Change; cells: Diff[] };
const limit = 20;

function differences({ original, next }: Change) {
  const cells: Diff[] = [];
  next.forEach((row, index) => {
    const previous = original[index];
    for (const field of row.form.parameterFields) {
      if (!field.isEditable || !field.isVisible) continue;
      const before = previous.params[field.name],
        after = row.params[field.name];
      if (!Object.is(before, after))
        cells.push({
          id: row.object.objectId,
          field: field.label,
          before,
          after,
        });
    }
  });
  return cells;
}

function valueText(value: unknown) {
  return value === undefined || value === null || value === "" ? (
    <i className="text-slate-500">빈칸</i>
  ) : (
    String(value)
  );
}

function DiffTable({ cells }: { cells: Diff[] }) {
  const [page, setPage] = useState(0);
  const start = page * limit;
  const end = Math.min(cells.length, start + limit);
  const affected = new Set(cells.map((cell) => cell.id)).size;
  return (
    <section className="min-w-0 space-y-2">
      <p role="status" className="font-semibold">
        {affected}개 항목 · {cells.length}칸 변경
      </p>
      <div className="max-h-[34dvh] overflow-auto rounded border">
        <table className="w-full table-fixed text-left text-xs">
          <caption className="sr-only">입력표와 파일 비교</caption>
          <thead className="sticky top-0 bg-slate-100 text-slate-700">
            <tr>
              <th className="px-2 py-2">대상 · 항목</th>
              <th className="px-2">현재 값</th>
              <th className="px-2">가져올 값</th>
            </tr>
          </thead>
          <tbody key={page}>
            {cells.slice(start, end).map((cell, i) => (
              <tr key={i} className="border-t align-top">
                <th scope="row" className="break-all p-2 font-medium">
                  {cell.id}
                  <span className="block text-slate-500">{cell.field}</span>
                </th>
                <td className="whitespace-pre-wrap break-all bg-rose-50/60 p-2">
                  {valueText(cell.before)}
                </td>
                <td className="whitespace-pre-wrap break-all bg-emerald-50/70 p-2">
                  {valueText(cell.after)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {cells.length > limit && (
        <div className="flex items-center justify-end gap-2">
          <span>
            {start + 1}–{end} / {cells.length}
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!start}
            onClick={() => setPage(page - 1)}
          >
            이전
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={end === cells.length}
            onClick={() => setPage(page + 1)}
          >
            다음
          </Button>
        </div>
      )}
    </section>
  );
}

async function fileText(file: File) {
  if (!/\.csv$/i.test(file.name)) throw Error("CSV 파일을 선택하세요.");
  if (file.size > ACTION_CSV_BYTES)
    throw Error("파일은 1MB까지만 읽을 수 있습니다.");
  if (!file.size) throw Error("빈 파일입니다.");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(
      await file.arrayBuffer(),
    );
  } catch {
    throw Error("UTF-8 형식으로 저장한 CSV 파일을 선택하세요.");
  }
}

function LoadRows({
  state,
  close,
}: {
  state: ActionRowsState;
  close: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [filename, setFilename] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const serial = useRef(0);
  async function choose(file: File | undefined) {
    const current = ++serial.current;
    setError("");
    setPreview(null);
    setPending(!!file);
    setFilename(file?.name ?? "");
    if (!file) return;
    try {
      const text = await fileText(file);
      if (serial.current !== current) return;
      const change = state.previewCsv(text);
      setPreview({ change, cells: differences(change) });
    } catch (reason) {
      if (serial.current === current)
        setError(
          reason instanceof Error ? reason.message : "파일을 읽지 못했습니다.",
        );
    } finally {
      if (serial.current === current) setPending(false);
    }
  }
  const stale = !!preview && preview.change.original !== state.rows;
  function apply() {
    if (!preview?.cells.length || stale || pending) return;
    if (state.replaceCsv(preview.change)) close();
    else setError("입력표가 변경되었습니다. 파일을 다시 선택하세요.");
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="max-h-[90dvh] grid-cols-[minmax(0,1fr)] overflow-auto p-5 text-xs sm:max-w-[620px]">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle className="flex items-center gap-2 text-base">
            <FileSpreadsheet className="size-4 text-emerald-700" />
            CSV에서 값 가져오기
          </DialogTitle>
          <DialogDescription className="text-xs leading-5">
            내려받은 양식에서 ID와 버전을 유지하고 입력할 열을 채우세요. 선택한{" "}
            {state.rows.length}개 항목을 한 번씩 포함해야 합니다. 파일은 이
            브라우저에서만 읽습니다.
          </DialogDescription>
        </DialogHeader>
        <label className="block space-y-2">
          <span className="font-semibold">CSV 파일 · UTF-8 · 최대 1MB</span>
          <input
            type="file"
            accept=".csv,text/csv"
            aria-label="CSV 파일 선택"
            className="peer sr-only"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              void choose(file);
            }}
          />
          <span className="flex min-w-0 cursor-pointer items-center gap-3 rounded border border-dashed bg-slate-50 p-3 text-xs hover:border-slate-400 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-500">
            <span className="shrink-0 rounded border bg-white px-2.5 py-1.5 font-medium">
              파일 선택
            </span>
            <span
              className="min-w-0 truncate text-slate-600"
              title={filename}
              aria-live="polite"
            >
              {filename || "선택한 파일 없음"}
            </span>
          </span>
        </label>
        {pending && <p role="status">파일 확인 중…</p>}
        {error && (
          <p
            role="alert"
            className="rounded border border-amber-300 bg-amber-50 p-3 text-amber-900"
          >
            {error}
          </p>
        )}
        {stale ? (
          <p role="alert">
            입력표가 바뀌었습니다. 변경 내용을 확인하고 다시 여세요.
          </p>
        ) : preview ? (
          preview.cells.length ? (
            <DiffTable cells={preview.cells} />
          ) : (
            <p role="status">현재 입력과 같습니다.</p>
          )
        ) : null}
        <p className="leading-5 text-slate-600">
          반영하면 파일의 값으로 입력표를 바꿉니다. 비어 있는 선택 항목은 기존
          입력을 지웁니다. 저장하려면 표에서 조건을 확인한 후 적용하세요.
        </p>
        <footer className="flex justify-end gap-2">
          <Button size="sm" variant="outline" type="button" onClick={close}>
            취소
          </Button>
          <Button
            size="sm"
            disabled={stale || !preview?.cells.length || pending || !!error}
            type="button"
            onClick={apply}
          >
            입력표에 반영
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

export function ActionTableCsv({ state }: { state: ActionRowsState }) {
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState("");
  function download() {
    setProblem("");
    try {
      const blob = new Blob([actionCsvTemplate(state.rows)], {
        type: "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = "action-inputs.csv";
        link.click();
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch (reason) {
      setProblem(
        reason instanceof Error ? reason.message : "양식을 만들지 못했습니다.",
      );
    }
  }
  const style =
    "inline-flex items-center gap-1 rounded border bg-white px-2 py-1.5 font-medium text-slate-700 hover:bg-slate-50";
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      <button
        type="button"
        className={style}
        onClick={download}
        title="ID와 버전만 담은 빈 양식 내려받기"
      >
        <Download size={13} />
        CSV 양식
      </button>
      <button
        type="button"
        className={style}
        onClick={() => {
          setOpen(true);
          setProblem("");
        }}
      >
        <Upload size={13} />
        CSV 불러오기
      </button>
      {problem && (
        <span role="alert" className="text-amber-900">
          {problem}
        </span>
      )}
      {open && <LoadRows state={state} close={() => setOpen(false)} />}
    </div>
  );
}
