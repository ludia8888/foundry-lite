import { Plus, X, ExternalLink } from "lucide-react";
import type { CodeBuild, DatasetVersion } from "@foundry-lite/sdk";
import { Link } from "react-router";
import { datasetPreviewHref } from "../code-model";
import { shortId } from "../use-review-workspace";

export function KeyColumns({
  columns,
  keys,
  change,
}: {
  columns: string[];
  keys: string[];
  change: (value: string[]) => void;
}) {
  const available = columns.filter((column) => !keys.includes(column));
  return (
    <fieldset className="flex min-w-0 flex-wrap items-center gap-1.5">
      <legend className="sr-only">행을 식별할 열</legend>
      <span className="font-medium">기준 열</span>
      {keys.map((value, i) => (
        <div className="flex min-w-0 max-w-full items-center" key={i}>
          <select
            aria-label={i === 0 ? "기준 열" : "기준 열 " + (i + 1)}
            className="cr-input min-w-0 max-w-48"
            value={value}
            onChange={(event) =>
              change(
                keys.map((item, index) =>
                  i === index ? event.target.value : item,
                ),
              )
            }
          >
            {columns.map((column) => (
              <option
                key={column}
                disabled={column !== value && keys.includes(column)}
              >
                {column}
              </option>
            ))}
          </select>
          {keys.length > 1 && (
            <button
              className="cr-btn -ml-px"
              aria-label={value + " 기준에서 제거"}
              onClick={() => change(keys.filter((name) => name !== value))}
            >
              <X size={12} />
            </button>
          )}
        </div>
      ))}
      {keys.length < 4 && available.length > 0 && (
        <button
          className="cr-btn"
          onClick={() =>
            change([
              ...keys,
              available.find((name) => /(^id$|_id$)/i.test(name)) ??
                available[0],
            ])
          }
        >
          <Plus size={12} />
          기준 열 추가
        </button>
      )}
    </fieldset>
  );
}

function OpenSql({
  name,
  id,
  label,
}: {
  name: string;
  id: string;
  label: string;
}) {
  const query = new URLSearchParams({ ref: name, version: id });
  return (
    <Link
      className="cr-link inline-flex items-center gap-1"
      aria-label={label + " SQL Studio에서 열기"}
      title={label + " · SQL Studio에서 새 탭으로 열기"}
      target="_blank"
      rel="noopener noreferrer"
      to={"/sql-studio?" + query}
    >
      SQL <ExternalLink size={12} />
    </Link>
  );
}

export function VersionChoice({
  versions,
  selected,
  change,
  loading,
  failed,
  build,
  name,
}: {
  versions: DatasetVersion[];
  selected: string;
  change: (version: string) => void;
  loading: boolean;
  failed: boolean;
  build: CodeBuild;
  name: string;
}) {
  const pinned = build.inputs[name].versionId;
  return (
    <div className="flex flex-wrap items-center gap-2 px-3 pb-3">
      <Link
        className="cr-link"
        title={pinned}
        to={datasetPreviewHref(name, pinned)}
      >
        빌드 당시 · {shortId(pinned)}
      </Link>
      <OpenSql name={name} id={pinned} label="빌드 입력" />
      <span aria-hidden>→</span>
      <label className="flex max-w-full min-w-0 flex-wrap items-center gap-2">
        비교할 입력 버전
        <select
          className="cr-input min-w-0 max-w-full"
          value={selected}
          onChange={(e) => change(e.target.value)}
        >
          <option value="">최신 버전</option>
          {selected && !versions.some((v) => v.id === selected) && (
            <option value={selected}>선택한 버전 · {shortId(selected)}</option>
          )}
          {[...versions]
            .sort((a, b) => b.version_number - a.version_number)
            .map((v) => (
              <option key={v.id} value={v.id}>
                v{v.version_number} · {shortId(v.id)} ·{" "}
                {v.row_count.toLocaleString("ko-KR")}행
                {v.id === pinned ? " · 빌드 당시" : ""}
              </option>
            ))}
        </select>
      </label>
      {loading && <span role="status">이력을 읽는 중…</span>}
      {failed && (
        <span className="text-amber-800" role="alert">
          이력을 읽지 못했습니다. 행 비교를 새로고침하세요.
        </span>
      )}
    </div>
  );
}

export function ComparedVersion({
  name,
  id,
  label,
}: {
  name: string;
  id: string;
  label: string;
}) {
  return (
    <>
      <Link title={id} className="cr-link" to={datasetPreviewHref(name, id)}>
        {label} · {shortId(id)}
      </Link>
      <OpenSql name={name} id={id} label="비교 입력" />
    </>
  );
}
