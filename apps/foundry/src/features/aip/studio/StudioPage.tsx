import { useEffect } from "react";
import { useParams } from "react-router";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useScreenQuery } from "@/lib/use-screen-query";
import { Busy, FileHeader, Issue, type StudioMode } from "./common";
import { ChatbotHome } from "./ChatbotHome";
import { Library } from "./Library";
import { Builder } from "./Builder";
import { Manager } from "./Manager";
import { SessionInspector } from "./SessionInspector";
import "./studio.css";
import "./editor.css";
import "./conversation.css";
import "./inspector.css";
import "./chatbot.css";

export default function StudioPage({ mode }: { mode: StudioMode }) {
  const { ref, sessionId } = useParams();
  const client = useFoundryLiteClient();
  const doc = useScreenQuery(
    ["studio", mode, ref, client.requestContext],
    () => client.aip.studio.get(ref!),
    { enabled: !!ref },
  );
  useEffect(() => {
    function dismiss(event: Event) {
      for (const el of document.querySelectorAll<HTMLDetailsElement>(
        ".aip-ui details.aip-popup[open]",
      )) {
        if (
          event instanceof KeyboardEvent
            ? event.key === "Escape"
            : !el.contains(event.target as Node)
        )
          el.open = false;
      }
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", dismiss);
    };
  }, []);
  const key = [
    mode,
    ref,
    client.requestContext.tenantId,
    client.requestContext.userId,
  ].join("/");
  const file = doc.data;
  const wrong =
    file &&
    (mode === "manager"
      ? !file.isPublished
      : file.isPublished || file.kind !== mode || !file.canReviewSource);
  function page() {
    if (!ref && mode === "chatbot") return <ChatbotHome key={key} />;
    if (!ref) return <Library mode={mode} key={key} />;
    if (!file || file.kind === "logic" || wrong || doc.error)
      return (
        <>
          <FileHeader mode={mode} />
          {doc.isLoading ? (
            <Busy />
          ) : (
            <Issue
              error={doc.error ?? "이 위치에서 열 수 없는 파일입니다."}
              onRetry={doc.reload}
            />
          )}
        </>
      );
    if (mode === "manager" && sessionId)
      return (
        <SessionInspector
          key={key + sessionId}
          file={file}
          sessionId={sessionId}
        />
      );
    if (mode === "manager")
      return <Manager key={key} file={file} reload={doc.reload} />;
    if (file.canReviewSource)
      return <Builder key={key} file={file} refresh={doc.reload} />;
  }
  return <div className="aip-ui aip-workspace">{page()}</div>;
}
