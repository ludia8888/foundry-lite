import { useRef, useState } from "react";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import {
  idempotencyKey,
  type AipThreadCatalog,
  type FoundryLiteGeneratedClient,
} from "@foundry-lite/sdk";
import { Database, FileText, UploadCloud, X } from "lucide-react";
import { Busy, IconButton, Issue, Modal } from "../studio/common";
import "./threads.css";

type Props = {
  catalog: AipThreadCatalog;
  close: () => void;
  onComplete: (ids: string[]) => Promise<void>;
  capacity: number;
};
type Pending = {
  file: File;
  key: string;
  path: string;
  tx?: string;
  version?: string;
  verified?: boolean;
  committed?: boolean;
  done?: boolean;
};

function entry(file: File): Pending {
  // A new logical path never overwrites an existing file with the same name.
  const safe = file.name.replace(/[\u0000-\u001f/\\]/g, "_").slice(-160);
  return {
    file,
    path: "/threads/" + crypto.randomUUID() + "/" + safe,
    key: idempotencyKey("thread", "upload"),
  };
}

async function upload(
  client: FoundryLiteGeneratedClient,
  group: string,
  item: Pending,
  securityEnvelope: Record<string, unknown>,
) {
  if (item.done) return;
  const api = client.media;
  const { file } = item;
  item.tx ??= (
    await api.transactions.open(
      group,
      { mode: "APPEND" },
      { idempotencyKey: item.key },
    )
  ).mediaTransactionId;
  if (!item.version) {
    const staged = await api.transactions.upload(group, item.tx, {
      file,
      fileName: file.name,
      securityEnvelope,
      logicalPath: item.path,
      schemaType: "document",
      format: "pdf",
      suppliedMimeType: "application/pdf",
    });
    item.version = staged.media_item_version_id;
  }
  if (!item.committed) {
    const receipt = await api.transactions.commit(item.tx);
    if (!receipt.committed_version_ids.includes(item.version))
      throw Error("저장한 PDF 버전을 확인할 수 없습니다.");
    item.committed = true;
  }
  const result = await api.versions.process(item.version, {
    processor: "pdf_text_v1",
    processorVersion: "1.0",
  });
  if (result.status !== "committed" || !result.content_unit_count)
    throw Error(
      "PDF 글자를 추출하지 못했습니다. 스캔본이나 암호가 있는 파일은 사용할 수 없습니다.",
    );
  item.done = true;
}

export function ThreadUpload({ catalog, onComplete, close, capacity }: Props) {
  const client = useFoundryLiteClient();
  const input = useRef<HTMLInputElement>(null);
  const [existing, choose] = useState(false);
  const [target, setTarget] = useState(catalog.sets[0]?.id ?? "");
  const [name, rename] = useState(
    () => "threads_" + crypto.randomUUID().slice(0, 8),
  );
  const [files, change] = useState<Pending[]>([]);
  const [busy, mark] = useState("");
  const [error, fail] = useState<unknown>(null);
  const [drag, hover] = useState(false);
  const group = useRef("");
  const working = useRef(false);
  const locked = !!group.current || !!busy;
  const level = existing
    ? catalog.sets.find((s) => s.id === target)?.classification
    : "internal";
  function pick(selected: FileList | null) {
    if (!selected || working.current) return;
    const next = [...selected];
    if (
      next.some(
        (file) =>
          !file.name.toLowerCase().endsWith(".pdf") ||
          file.size === 0 ||
          file.size > 200 * 1024 ** 2,
      )
    ) {
      fail("비어 있지 않은 200MB 미만의 PDF를 선택하세요.");
      return;
    }
    if (files.length + next.length > capacity) {
      fail("문서는 한 대화에 최대 8개까지 연결할 수 있습니다.");
      return;
    }
    change([...files, ...next.map(entry)]);
    fail(null);
  }
  async function save() {
    if (!files.length || working.current) return;
    working.current = true;
    fail(null);
    try {
      mark("저장 전에 원문을 확인하고 있습니다");
      const { validateUpload } = await import("./load-pdf");
      for (const item of files) {
        if (!item.verified) {
          await validateUpload(item.file);
          item.verified = true;
        }
      }
      if (!group.current) {
        mark("저장할 위치를 확인하고 있습니다");
        group.current = existing
          ? target
          : (
              await client.media.sets.create({
                namespace: "threads",
                name: name.trim(),
                schemaType: "document",
                primaryFormat: "pdf",
                allowedInputFormats: ["pdf"],
                classification: "internal",
              })
            ).media_set_id;
      }
      const stored = await client.media.sets.get(group.current);
      if (
        !level ||
        stored.classification !== level ||
        !stored.allowed_input_formats.includes("pdf")
      )
        throw Error(
          "저장 위치가 변경되었습니다. 파일의 공유 범위를 다시 확인하세요.",
        );
      const securityEnvelope = {
        classification: stored.classification,
        ...(stored.retention_policy_id
          ? { retentionPolicyId: stored.retention_policy_id }
          : {}),
      };
      for (const [index, item] of files.entries()) {
        mark(String(index + 1) + " / " + files.length + " · " + item.file.name);
        await upload(client, group.current, item, securityEnvelope);
      }
      await onComplete(files.map((f) => f.version!));
      close();
    } catch (e) {
      fail(e);
    } finally {
      working.current = false;
      mark("");
    }
  }
  return (
    <Modal
      title="Save documents to..."
      detail="PDF를 저장할 미디어 세트를 고르세요. 대화는 나에게만 보이고 문서는 저장 위치의 권한에 따라 공유됩니다."
      onClose={() => {
        if (!working.current) close();
      }}
    >
      <div className="threads-upload aip-form">
        <strong>Location</strong>
        <div className="thread-options">
          <label>
            <input
              type="radio"
              name="location"
              checked={!existing}
              disabled={locked}
              onChange={() => choose(false)}
            />
            <span>
              <b>Create new media set</b>새 미디어 세트
            </span>
          </label>
          <label>
            <input
              type="radio"
              name="location"
              checked={existing}
              disabled={locked || !catalog.sets.length}
              onChange={() => choose(true)}
            />
            <span>
              <b>Add to existing media set</b>기존 위치에 추가
            </span>
          </label>
        </div>
        {existing ? (
          <label>
            Select a media set
            <select
              value={target}
              disabled={locked}
              onChange={(e) => setTarget(e.target.value)}
            >
              {catalog.sets.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.namespace}.{s.name} · {s.classification}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label>
            Media set name
            <input
              disabled={locked}
              value={name}
              onChange={(e) => rename(e.target.value)}
              maxLength={80}
            />
          </label>
        )}
        <div className="aip-row">
          <Database size={14} />
          <small>
            {level === "internal"
              ? "같은 조직에서 내부 문서 읽기 권한이 있는 사용자가 열 수 있습니다."
              : "같은 조직의 공개 자료입니다. 공개 가능한 문서만 선택하세요."}
          </small>
        </div>
        <div>
          <strong>Select documents</strong>
          <p>
            텍스트가 들어 있는 PDF만 지원합니다. 이미지의 글자는 읽지 않습니다.
          </p>
        </div>
        <input
          ref={input}
          hidden
          type="file"
          multiple
          accept="application/pdf,.pdf"
          aria-label="PDF 파일 선택"
          onChange={(e) => {
            pick(e.target.files);
            e.target.value = "";
          }}
        />
        <button
          className={"threads-drop " + (drag ? "drag" : "")}
          disabled={!!busy}
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            hover(true);
          }}
          onDragLeave={() => hover(false)}
          onDrop={(e) => {
            e.preventDefault();
            hover(false);
            pick(e.dataTransfer.files);
          }}
        >
          <UploadCloud size={23} /> 파일을 여기에 놓거나{" "}
          <span>내 컴퓨터에서 선택</span>
        </button>
        {files.map((item) => (
          <div className="aip-row" key={item.key}>
            <FileText size={15} />
            <span className="truncate">{item.file.name}</span>
            <span className="aip-end" />
            {item.done ? (
              "완료"
            ) : item.committed ? (
              "저장됨"
            ) : (
              <IconButton
                icon={X}
                disabled={!!busy}
                label={item.file.name + " 제외"}
                onClick={() => change(files.filter((f) => f !== item))}
              />
            )}
          </div>
        ))}
        <Issue error={error} onClose={() => fail(null)} />
        {busy ? (
          <Busy>{busy}</Busy>
        ) : (
          <div className="aip-row">
            <button className="aip-btn aip-end" onClick={close}>
              Cancel
            </button>
            <button
              className="aip-btn primary"
              disabled={!files.length || !(existing ? target : name.trim())}
              onClick={() => void save()}
            >
              Upload
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
