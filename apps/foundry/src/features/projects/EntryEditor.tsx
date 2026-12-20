import { useState } from "react";
import Markdown from "react-markdown";
import { BookOpen, FilePenLine, Pin } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  coverText,
  tagsOf,
  isPinned,
  type Entry,
  type ResourceBrowserState,
} from "./use-resource-browser";

export function Documentation({ text }: { text: string }) {
  return (
    <div className="space-y-2 text-[13px] leading-relaxed break-words text-slate-700 [&_a]:text-blue-700 [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_code]:rounded-sm [&_code]:bg-slate-100 [&_code]:px-1 [&_h1]:my-4 [&_h1]:text-xl [&_h1]:font-semibold [&_h2]:mt-4 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:mt-3 [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-6 [&_pre]:overflow-auto [&_pre]:rounded [&_pre]:bg-slate-100 [&_pre]:p-3 [&_ul]:list-disc [&_ul]:pl-6">
      <Markdown
        skipHtml
        components={{
          img: ({ alt }) => (
            <span className="text-muted-foreground">{alt}</span>
          ),
          a: ({ children, href }) => {
            if (href?.startsWith("ri.foundry-lite."))
              return (
                <a href={"/projects?lookup=" + encodeURIComponent(href)}>
                  {children || href}
                </a>
              );
            if (!href || !/^(https?:\/\/|\/(?![\/\\])|#)/i.test(href))
              return <span>{children}</span>;
            return (
              <a
                href={href}
                target={href.startsWith("http") ? "_blank" : undefined}
                rel="noreferrer noopener"
              >
                {children}
              </a>
            );
          },
        }}
      >
        {text}
      </Markdown>
    </div>
  );
}
export function EntryEditor({
  entry,
  browser,
  onClose,
}: {
  entry: Entry;
  browser: ResourceBrowserState;
  onClose: () => void;
}) {
  const [name, setName] = useState(entry.displayName);
  const [description, setDescription] = useState(entry.description ?? "");
  const [tags, setTags] = useState(tagsOf(entry).join(", "));
  const [pinned, setPin] = useState(isPinned(entry));
  const [cover, setCover] = useState(coverText(entry));
  const [preview, toggle] = useState(false);
  const [warning, warn] = useState("");
  const pending = browser.pendingRids.has(entry.rid);
  const folder = entry.entryType === "folder";
  const project = entry.entryType === "project";
  const text = tags
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const invalid = text.length > 32 || text.some((t) => t.length > 64);
  const input =
    "mt-1 block w-full rounded-sm border bg-white px-2 py-1.5 text-[13px] font-normal outline-none focus:border-primary";
  const submit = async () => {
    if (!name.trim() || pending || invalid) return;
    const patch = {
      ...(name.trim() !== entry.displayName
        ? { displayName: name.trim() }
        : {}),
      ...(description !== (entry.description ?? "") ? { description } : {}),
      ...(JSON.stringify(text) !== JSON.stringify(tagsOf(entry))
        ? { tags: text }
        : {}),
      ...(!project && pinned !== isPinned(entry) ? { isPinned: pinned } : {}),
      ...(cover !== coverText(entry) ? { coverMarkdown: cover } : {}),
    };
    if (!Object.keys(patch).length) {
      onClose();
      return;
    }
    if (await browser.edit(entry, patch)) onClose();
    else
      warn(
        "저장하지 못했습니다. 입력한 내용은 이 창에 남아 있습니다. 다른 사용자의 변경이 있으면 최신 내용을 다시 열어 주세요.",
      );
  };
  return (
    <Dialog open onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[590px]">
        <DialogHeader>
          <DialogTitle className="text-base">
            {project
              ? "프로젝트 편집"
              : folder
                ? "폴더 편집"
                : "파일 정보 편집"}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {project || folder
              ? "이름과 안내 문서를 프로젝트 멤버와 공유합니다."
              : "표시 이름을 바꿔도 데이터를 읽을 때 사용하는 원본 식별자는 유지됩니다."}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label className="block font-medium">
            이름
            <input
              className={input}
              maxLength={200}
              value={name}
              required
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="block font-medium">
            설명
            <textarea
              rows={2}
              className={input}
              maxLength={4096}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <label className="block font-medium">
            태그
            <input
              className={input}
              value={tags}
              placeholder="쉼표로 구분해 입력"
              onChange={(e) => setTags(e.target.value)}
            />
          </label>
          {invalid && (
            <p role="alert" className="text-red-700">
              태그는 각각 64자, 최대 32개까지 입력할 수 있습니다.
            </p>
          )}
          {!project && (
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={pinned}
                onChange={(e) => setPin(e.target.checked)}
              />
              <Pin className="size-3.5" />
              프로젝트 상단에 고정
            </label>
          )}
          {(project || folder) && (
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label htmlFor="cover-editor" className="font-medium">
                  {project ? "표지" : "폴더 안내"} · Markdown
                </label>
                <Button
                  variant="ghost"
                  type="button"
                  className="h-6 gap-1 px-1.5 text-xs"
                  onClick={() => toggle(!preview)}
                >
                  {preview ? (
                    <>
                      <FilePenLine className="size-3.5" />
                      편집
                    </>
                  ) : (
                    <>
                      <BookOpen className="size-3.5" />
                      미리보기
                    </>
                  )}
                </Button>
              </div>
              {preview ? (
                <div className="min-h-44 rounded-sm border p-3">
                  <Documentation text={cover || "내용을 입력하세요."} />
                </div>
              ) : (
                <textarea
                  id="cover-editor"
                  maxLength={65536}
                  className={cn(
                    input,
                    "min-h-44 font-mono text-xs leading-relaxed",
                  )}
                  value={cover}
                  onChange={(e) => setCover(e.target.value)}
                  placeholder={
                    "# 팀 문서\n\n중요한 링크와 파일 설명을 작성하세요."
                  }
                />
              )}
            </div>
          )}
          {warning && (
            <p role="alert" className="text-amber-900">
              {warning}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={onClose}
            >
              취소
            </Button>
            <Button
              size="sm"
              type="submit"
              disabled={!name.trim() || pending || invalid}
            >
              {pending ? "저장 중…" : "변경 사항 저장"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
