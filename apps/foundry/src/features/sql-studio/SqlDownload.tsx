import { Download, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import {
  normalizeFoundryLiteError,
  retryWithBackoff,
  type DatasetSqlResult,
} from "@foundry-lite/sdk";
import { usedVersions } from "./sql-model";

type Props = { result: DatasetSqlResult; sql: string; stale: boolean };

function deliver(csv: string) {
  const href = URL.createObjectURL(
    new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.download = "sql-result.csv";
  link.href = href;
  try {
    link.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(href), 1000);
  }
}

export function SqlDownload({ result, sql, stale }: Props) {
  const client = useFoundryLiteClient();
  const [busy, setBusy] = useState(false);
  const [issue, report] = useState("");
  const [blocked, block] = useState(false);
  const edited = useRef(false);
  useEffect(() => {
    if (stale) edited.current = true;
  }, [stale]);
  const key = useRef<string | null>(null);
  const attempt = useRef<symbol | null>(null);
  useEffect(
    () => () => {
      attempt.current = null;
    },
    [],
  );
  const count = Math.min(1000, result.rows.length);
  if (!result.canDownload) return null;
  async function start() {
    if (attempt.current || stale || blocked || !count) return;
    edited.current = false;
    const active = Symbol();
    attempt.current = active;
    setBusy(true);
    report("");
    const options = { idempotencyKey: (key.current ??= crypto.randomUUID()) };
    const payload = {
      sql,
      versions: usedVersions(result),
      sampleRows: result.sampleRows,
      limit: result.outputLimit,
      expectedChecksum: result.checksum,
    };
    try {
      const response = await retryWithBackoff(() =>
        client.transforms.downloadSqlPreview(payload, options),
      );
      if (attempt.current !== active || edited.current) return;
      if (response.rowCount !== count) throw new Error("Unexpected row count");
      deliver(response.csv);
      key.current = null;
    } catch (error) {
      if (attempt.current !== active || edited.current) return;
      const { status } = normalizeFoundryLiteError(error);
      if (status === 409 || status === 403 || status === 404) block(true);
      report(
        status === 409 || status === 404
          ? "결과가 달라졌습니다. 다시 실행하세요."
          : status === 403
            ? "다운로드 권한을 확인하세요."
            : "다운로드 실패 · 다시 시도하세요.",
      );
    } finally {
      if (attempt.current === active) {
        setBusy(false);
        attempt.current = null;
      }
    }
  }
  return (
    <>
      {issue && (
        <span role="alert" className="text-xs text-destructive">
          {issue}
        </span>
      )}
      <button
        type="button"
        className="ide-action text-primary"
        disabled={stale || busy || blocked || !count}
        aria-busy={busy}
        aria-label="결과 CSV 다운로드"
        title={
          stale || blocked
            ? "현재 쿼리를 다시 실행하세요."
            : "쿼리 결과 원래 순서로 첫 " +
              count.toLocaleString() +
              "행 · 전체 결과 열"
        }
        onClick={() => void start()}
      >
        {busy ? (
          <Loader2 size={13} className="animate-spin" />
        ) : (
          <Download size={13} />
        )}
        <span className="max-sm:sr-only">CSV {count.toLocaleString()}행</span>
      </button>
    </>
  );
}
