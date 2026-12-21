import type {
  AipAgentDefinition,
  AipLogicFile,
  AipLogicDefinition,
  AipDraft,
  AipLogicDraft,
  AipStudioFile,
  AipStudioKind,
  ResourceItem,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { Folder, Star } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { notifyFavorites } from "@/components/shell/use-shell-resources";
import { folderPath } from "@/lib/project-folder-path";
import { useScreenQuery } from "@/lib/use-screen-query";
import { Busy, IconButton, Issue, Modal, modes, useCommandKey } from "./common";
import { toast } from "sonner";

export type EditableFile = Extract<AipStudioFile, { canReviewSource: true }>;

export function Favorite({
  item,
  after,
}: {
  item: ResourceItem;
  after: () => Promise<void>;
}) {
  const client = useFoundryLiteClient();
  const [busy, setBusy] = useState(false);
  const key = useCommandKey();
  async function toggle() {
    setBusy(true);
    try {
      const favorites = client.resources.favorites;
      const cmd = item.isFavorite ? "delete" : "set";
      await favorites[cmd](item.rid, key.key("favorite", [item.rid, cmd]));
      key.reset();
      notifyFavorites();
      await after();
    } catch {
      toast.error("즐겨찾기를 변경하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <IconButton
      className={item.isFavorite ? "aip-star" : ""}
      icon={Star}
      label={item.isFavorite ? "Remove favorite" : "Add favorite"}
      aria-pressed={item.isFavorite}
      disabled={busy}
      onClick={toggle}
    />
  );
}

type Options = { close: () => void } & (
  | {
      kind: AipStudioKind;
      source?: EditableFile;
      copy?: AipAgentDefinition;
      starter?: never;
    }
  | {
      kind: "logic";
      source?: AipLogicFile;
      copy?: AipLogicDefinition;
      starter?: (alias: string) => AipLogicDefinition;
    }
);

export function FileDialog({ kind, source, copy, close, starter }: Options) {
  const client = useFoundryLiteClient();
  const isPublishing = !!source && !copy;
  const navigate = useNavigate();
  const catalog = useScreenQuery(
    ["agent-locations", client.requestContext],
    () => client.resources.items.browse(),
  );
  const models = useScreenQuery(
    ["agent-models", client.requestContext],
    () => client.aip.models.list(),
    { enabled: !source },
  );
  const projects =
    catalog.data?.projects.filter(
      (p) => p.role === "owner" || p.role === "editor",
    ) ?? [];
  const releases = source?.publications ?? [];
  const [existing, select] = useState(
    isPublishing ? (releases[0]?.sourceRef ?? "") : "",
  );
  const release = releases.find((f) => f.sourceRef === existing);
  const [name, setName] = useState(
    (release?.displayName ?? source?.name ?? "") +
      (copy && source ? " copy" : ""),
  );
  const [description, setDescription] = useState(source?.description ?? "");
  const [note, setNote] = useState("");
  const [ref] = useState(() => kind + "-" + crypto.randomUUID());
  const [project, setProject] = useState(source?.resource.projectId ?? "");
  const [folder, setFolder] = useState(source?.resource.folderId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const key = useCommandKey();
  const folders =
    catalog.data?.folders.filter(
      (f) => f.projectId === project && f.status === "active",
    ) ?? [];
  const alias = models.data?.models[0]?.alias;
  const title = isPublishing
    ? kind === "logic"
      ? "Publish Logic function"
      : "Publish as an agent"
    : copy
      ? "Save as"
      : kind === "logic"
        ? "New AIP Logic function"
        : "New " + modes[kind].noun;
  async function save() {
    if (!name.trim() || busy) return;
    const target = {
      name: name.trim(),
      note: note.trim(),
      projectId: project || undefined,
      folderId: folder || undefined,
    };
    setBusy(true);
    setError(null);
    try {
      const { studio } = client.aip;
      if (source && isPublishing) {
        const payload = {
          ...(release
            ? {
                name: release.displayName,
                projectId: release.projectId,
                folderId: release.folderId,
                note: target.note,
              }
            : target),
          sourceRef: source.resource.sourceRef,
          sourceRevision: source.revision,
          expectedVersion: Number(release?.metadata.publishedVersion ?? 0),
        };
        const result = await studio.publish(
          existing || ref,
          payload,
          key.key("publish", [existing || ref, payload]),
        );
        toast.success(
          (kind === "logic" ? "AIP Logic에 버전 " : "Agent Manager에 버전 ") +
            result.version +
            "을 저장했습니다.",
        );
        close();
        navigate(result.path);
      } else {
        if (!copy && !alias) throw Error("사용 가능한 모델이 없습니다.");
        const base = { ...target, description, expectedRevision: 0 };
        const payload: AipDraft | AipLogicDraft =
          kind === "logic"
            ? {
                ...base,
                kind,
                definition: copy ??
                  starter?.(alias!) ?? {
                    modelAlias: alias!,
                    inputs: [],
                    blocks: [],
                    output: "",
                  },
              }
            : {
                ...base,
                kind,
                definition: copy ?? {
                  modelAlias: alias!,
                  systemPrompt: "",
                  citations: true,
                },
              };
        const result = await studio.save(
          ref,
          payload,
          key.key("new", [ref, payload]),
        );
        close();
        navigate(result.path);
      }
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={title}
      detail={
        isPublishing
          ? "현재 저장된 버전을 별도 파일로 공개합니다. 선택한 프로젝트 권한이 적용됩니다."
          : copy && !source
            ? "개인 대화를 제외한 모델 지침과 문서 설정을 프로젝트 초안으로 저장합니다. 다른 사용자는 문서 읽기 권한이 필요합니다."
            : "파일 이름과 저장할 프로젝트를 선택하세요."
      }
      onClose={() => {
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="aip-form"
      >
        {isPublishing && releases.length > 0 && (
          <label>
            Publish to
            <select
              value={existing}
              onChange={(e) => {
                select(e.target.value);
                setName(
                  releases.find((f) => f.sourceRef === e.target.value)
                    ?.displayName ?? source.name,
                );
              }}
            >
              <option value="">New file</option>
              {releases.map((f) => (
                <option key={f.rid} value={f.sourceRef}>
                  {f.displayName} · v{Number(f.metadata.publishedVersion) + 1}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          File name
          <input
            value={name}
            maxLength={128}
            autoFocus
            required
            disabled={!!release}
            placeholder="파일 이름"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {(kind === "chatbot" || kind === "logic") && !isPublishing && (
          <label>
            Description
            <input
              value={description}
              maxLength={500}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                kind === "logic"
                  ? "함수의 목적과 결과를 설명해 주세요"
                  : "챗봇의 역할을 설명해 주세요"
              }
            />
          </label>
        )}
        {!release ? (
          <>
            <label>
              Location
              <select
                value={project}
                onChange={(e) => {
                  setProject(e.target.value);
                  setFolder("");
                }}
              >
                <option value="">My files</option>
                {projects.map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.displayName}
                  </option>
                ))}
              </select>
            </label>
            {project && (
              <label>
                Folder
                <select
                  value={folder}
                  onChange={(e) => setFolder(e.target.value)}
                >
                  <option value="">프로젝트 최상위</option>
                  {folders.map((f) => (
                    <option value={f.id} key={f.id}>
                      {folderPath(f.id, folders)
                        .map((entry) => entry.displayName)
                        .join(" / ")}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        ) : (
          <div className="aip-row">
            <Folder size={14} />
            {
              catalog.data?.projects.find((p) => p.id === release.projectId)
                ?.displayName
            }{" "}
            / {release.displayName}
          </div>
        )}
        {source && (
          <label>
            Version notes
            <input
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="변경 내용을 기록하세요"
            />
          </label>
        )}
        <Issue error={error || catalog.error || models.error} />
        <div className="aip-row justify-end">
          {busy && <Busy>저장 중</Busy>}
          <button
            className="aip-btn"
            type="button"
            disabled={busy}
            onClick={close}
          >
            Cancel
          </button>
          <button
            className="aip-btn primary"
            disabled={
              busy || !name.trim() || catalog.isLoading || (!source && !alias)
            }
          >
            {isPublishing ? "Publish" : "Save"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
