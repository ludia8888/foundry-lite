import { useState, lazy, Suspense } from "react";
import {
  ArrowUpCircle,
  File,
  FileText,
  FolderOpen,
  Plus,
  Search,
  X,
} from "lucide-react";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import type { AipPdfContext, AipThreadPdf } from "@foundry-lite/sdk";
import { useScreenQuery } from "@/lib/use-screen-query";
import { Busy, IconButton, Issue, Modal, timeLabel } from "../studio/common";
import { ThreadUpload } from "./ThreadUpload";
import "./threads.css";

const PdfReader = lazy(() => import("./PdfReader"));
const empty: AipPdfContext = { mode: "full", versionIds: [] };
type Props = {
  context: AipPdfContext;
  set: (c: AipPdfContext) => void;
  locked?: boolean;
  pinned?: AipThreadPdf[];
  catalog: ReturnType<typeof useCatalog>;
  upload: boolean;
  uploading: (open: boolean) => void;
  compact?: boolean;
};

export function useCatalog() {
  const client = useFoundryLiteClient();
  return useScreenQuery(["threads-pdfs", client.requestContext], () =>
    client.aip.threads.documents(),
  );
}

export function PdfConfiguration({
  value,
  configure,
}: {
  value?: AipPdfContext;
  configure: (context: AipPdfContext) => void;
}) {
  const [upload, open] = useState(false);
  const catalog = useCatalog();
  return (
    <Documents
      compact
      catalog={catalog}
      context={value ?? empty}
      set={configure}
      upload={upload}
      uploading={open}
    />
  );
}

function Picker({
  docs,
  selection,
  done,
  close,
}: {
  docs: AipThreadPdf[];
  selection: string[];
  done: (ids: string[]) => void;
  close: () => void;
}) {
  const [selected, change] = useState(selection);
  const [query, search] = useState("");
  const [location, pick] = useState("");
  const groups = Array.from(new Set(docs.map((doc) => doc.setName))).sort();
  const rows = docs.filter(
    (doc) =>
      (!location || doc.setName === location) &&
      [doc.path, doc.setName]
        .join(" ")
        .toLocaleLowerCase()
        .includes(query.toLocaleLowerCase()),
  );
  return (
    <Modal
      title="Select documents"
      detail="저장된 버전을 기준으로 최대 8개를 선택하세요. 새 버전이 생겨도 이 대화의 문서는 바뀌지 않습니다."
      wide
      onClose={close}
    >
      <div className="aip-row wrap">
        <label className="aip-search">
          <Search size={14} />
          <input
            aria-label="문서 찾기"
            placeholder="Search..."
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <select
          aria-label="미디어 세트 필터"
          value={location}
          onChange={(e) => pick(e.target.value)}
        >
          <option value="">모든 미디어 세트</option>
          {groups.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </div>
      <div className="threads-choose">
        {rows.length === 0 && <p>선택할 수 있는 문서가 없습니다.</p>}
        {rows.map((file) => {
          const checked = selected.includes(file.versionId);
          return (
            <label className="aip-row" key={file.versionId}>
              <input
                type="checkbox"
                checked={checked}
                disabled={
                  !checked && (!file.isSupported || selected.length >= 8)
                }
                onChange={(e) =>
                  change(
                    e.target.checked
                      ? [...selected, file.versionId]
                      : selected.filter((id) => id !== file.versionId),
                  )
                }
              />
              <FileText size={16} />
              <span>
                <b>{file.title}</b>
                <small>
                  {file.setName} · v{file.version} · {file.pages}쪽 ·{" "}
                  {file.classification} · {timeLabel(file.createdAt)}
                </small>
                {!file.isSupported && (
                  <small>텍스트가 없거나 문서가 너무 큽니다.</small>
                )}
              </span>
            </label>
          );
        })}
      </div>
      <div className="aip-row">
        <span>{selected.length} / 8</span>
        <button className="aip-btn aip-end" onClick={close}>
          Cancel
        </button>
        <button
          className="aip-btn primary"
          onClick={() => {
            done(selected);
            close();
          }}
        >
          Add documents
        </button>
      </div>
    </Modal>
  );
}

export function Documents({
  context,
  set,
  locked,
  pinned,
  catalog,
  upload,
  uploading,
  compact,
}: Props) {
  const [picker, show] = useState(false);
  const [recent, toggle] = useState(true);
  const [view, open] = useState<AipThreadPdf>();
  const { data, error, isLoading, reload } = catalog;
  const docs = data?.documents ?? [];
  const { mode, versionIds: ids } = context;
  const visible = [...(pinned ?? []), ...docs];
  const available = docs
    .filter((f) => !ids.includes(f.versionId) && f.isSupported)
    .slice(0, 4);
  const full = mode === "full";
  const files = ids.map((id) => visible.find((f) => id === f.versionId));
  const overflow = files.reduce((s, file) => s + (file?.pages ?? 0), 0) > 24;
  function choose(versionIds: string[]) {
    set({ ...context, versionIds });
  }
  async function uploaded(newIds: string[]) {
    await reload();
    choose(Array.from(new Set([...ids, ...newIds])));
  }
  return (
    <section
      className={"thread-docs" + (compact ? " compact" : "")}
      aria-label="PDF documents"
    >
      <h4>Retrieval mode</h4>
      <div className="thread-segments">
        <button
          aria-pressed={full}
          disabled={locked}
          onClick={() => set({ ...context, mode: "full" })}
        >
          Full document text
        </button>
        <button
          aria-pressed={!full}
          disabled={locked}
          onClick={() => set({ ...context, mode: "relevant" })}
        >
          Relevant document chunks
        </button>
      </div>
      <p>
        {full
          ? "전체 텍스트를 모델에 보냅니다. 짧은 문서에 적합합니다."
          : (data?.embeddingModel
              ? "의미와 단어를 함께 검색합니다. " + data.embeddingModel
              : "현재 단어 일치로 검색합니다.") +
            " 4,096자씩 나누고 512자를 겹칩니다."}
      </p>
      {overflow && full && (
        <div className="aip-warn">
          관련 부분만 검색하거나 문서 수를 줄이세요. 전체 읽기는 텍스트가 있는
          페이지를 최대 24쪽까지 처리합니다.
        </div>
      )}
      <h4 className="aip-row">
        Documents <span className="aip-tag">{ids.length}</span>
      </h4>
      {isLoading ? <Busy /> : <Issue error={error} />}
      <div className="thread-docs-box">
        {!ids.length && !compact && (
          <div className="thread-empty">
            <File size={44} strokeWidth={1.3} />
            <b>No documents selected yet</b>
          </div>
        )}
        {ids.map((id, i) => (
          <div className="thread-pdf-row" key={id}>
            <button
              disabled={!files[i]}
              title={files[i]?.title}
              onClick={() => open(files[i])}
            >
              <FileText size={15} />
              <span>{files[i]?.title ?? "선택한 버전이 목록에 없습니다"}</span>
            </button>
            {!!files[i] && (
              <small>
                v{files[i].version} · {files[i].pages}쪽
              </small>
            )}
            {!locked && (
              <IconButton
                label={(files[i]?.title ?? "PDF") + " 제거"}
                icon={X}
                onClick={() => choose(ids.filter((value) => value !== id))}
              />
            )}
          </div>
        ))}
        {!locked && (
          <div className="aip-row wrap">
            <button
              className="aip-btn"
              disabled={!data || ids.length >= 8}
              onClick={() => uploading(true)}
            >
              <ArrowUpCircle size={14} />
              Upload
            </button>
            <button
              className="aip-btn"
              disabled={!data}
              onClick={() => show(true)}
            >
              <FolderOpen size={14} />
              Select documents
            </button>
          </div>
        )}
        {locked && <p>문서를 바꾸려면 같은 설정으로 새 대화를 시작하세요.</p>}
      </div>
      {compact ||
      locked ||
      !available.length ||
      !recent ||
      ids.length >= 8 ? null : (
        <div className="thread-recent">
          <div className="aip-row">
            <strong>Recently uploaded</strong>
            <span className="aip-end" />
            <IconButton
              label="최근 문서 접기"
              icon={X}
              onClick={() => toggle(false)}
            />
          </div>
          {available.map((file) => (
            <div key={file.versionId} className="thread-pdf-row">
              <button onClick={() => open(file)}>
                <FileText size={15} />
                <span>
                  {file.title}
                  <small>{timeLabel(file.createdAt)}</small>
                </span>
              </button>
              <IconButton
                icon={Plus}
                label={file.title + " 추가"}
                onClick={() => choose([...ids, file.versionId])}
              />
            </div>
          ))}
        </div>
      )}
      {picker && (
        <Picker
          docs={docs}
          selection={ids}
          done={choose}
          close={() => show(false)}
        />
      )}
      {upload && data && !locked && (
        <ThreadUpload
          catalog={data}
          capacity={8 - ids.length}
          onComplete={uploaded}
          close={() => uploading(false)}
        />
      )}
      {view && (
        <Suspense fallback={<Busy />}>
          <PdfReader
            title={view.title}
            versionId={view.versionId}
            close={() => open(undefined)}
          />
        </Suspense>
      )}
    </section>
  );
}
