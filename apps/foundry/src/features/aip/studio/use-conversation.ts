import { useCallback, useEffect, useRef, useState } from "react";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import type {
  AipAgentDefinition,
  AipInputs,
  AipSessionOperation,
  AipSessionOrigin,
  AipSessionView,
  AipStartSession,
  AipStudioFile,
} from "@foundry-lite/sdk";
import { useCommandKey } from "./common";

export type ConversationProps = {
  file: AipStudioFile;
  origin: AipSessionOrigin;
  initial?: AipSessionView;
  dirty?: boolean;
  previewDefinition?: AipAgentDefinition;
  screenId?: string;
  modelAlias?: string;
  thread?: AipStartSession["thread"];
  workshop?: AipStartSession["workshop"];
  unavailable?: boolean;
  onSave?: () => Promise<boolean>;
  onHide?: () => void;
  onChange?: (next: AipSessionView) => void;
  onReset?: () => void;
};

export function hasFirstMessage(file: AipStudioFile) {
  return file.canReviewSource
    ? !!file.definition.initialMessage?.trim()
    : file.definition.hasInitialMessage;
}

export function useConversation(props: ConversationProps) {
  const { file, origin, initial } = props;
  const { studio } = useFoundryLiteClient().aip;
  const ref = file.resource.sourceRef;
  const [view, store] = useState<AipSessionView | undefined>(initial);
  const [error, report] = useState<unknown>(null);
  const [pending, mark] = useState("");
  const [sending, remember] = useState<{ text: string; revision: number }>();
  const [waiting, wait] = useState(0);
  const epoch = useRef(0);
  const locked = useRef(false);
  const notify = useRef(props.onChange);
  notify.current = props.onChange;
  const keys = useCommandKey();
  const cancelKeys = useCommandKey();
  const accept = useCallback(
    (next: AipSessionView) => {
      if (next.session.ref !== ref || next.isHistorical)
        throw Error("세션 정보가 파일과 일치하지 않습니다.");
      store((old) =>
        !old ||
        old.session.id !== next.session.id ||
        old.session.revision <= next.session.revision
          ? next
          : old,
      );
      notify.current?.(next);
    },
    [ref],
  );
  const id = view?.session.id;
  const running = view?.session.status === "running";
  const busy = !!pending || running;
  useEffect(() => {
    if (!pending) remember(undefined);
  }, [pending]);
  useEffect(
    () => () => {
      epoch.current++;
    },
    [],
  );
  useEffect(() => {
    if (!busy) {
      wait(0);
      return;
    }
    const start = Date.now();
    let fetching = false;
    const tick = window.setInterval(async () => {
      wait(Math.floor((Date.now() - start) / 1000));
      if (
        !id ||
        fetching ||
        (!running && !["initial", "message", "retry"].includes(pending))
      )
        return;
      const version = epoch.current;
      fetching = true;
      try {
        const recent = await studio.session(id);
        if (
          version === epoch.current &&
          recent.session.revision > (view?.session.revision ?? 0)
        ) {
          accept(recent);
          if (recent.session.status !== "running") {
            // A successful poll can beat the POST. Retire its draft and ignore the late acknowledgement.
            epoch.current++;
            mark("");
            locked.current = false;
          }
        }
      } catch (e) {
        if (version === epoch.current) {
          report(e);
          if (!pending) {
            store(undefined);
            epoch.current++;
          }
        }
      } finally {
        fetching = false;
      }
    }, 1500);
    return () => window.clearInterval(tick);
  }, [busy, id, running, pending, studio, accept, view?.session.revision]);

  async function change(cmd: AipSessionOperation, source = view) {
    if (!source || (cmd.operation !== "cancel" && locked.current)) return false;
    const rev = ++epoch.current;
    locked.current = true;
    const payload = { ...cmd, expectedRevision: source.session.revision };
    const key = cmd.operation === "cancel" ? cancelKeys : keys;
    if (cmd.operation === "message")
      remember({ text: cmd.message, revision: source.session.revision });
    mark(cmd.operation);
    report(null);
    try {
      const result = await studio.update(
        source.session.id,
        payload,
        key.key(cmd.operation, [source.session.id, payload]),
      );
      if (epoch.current !== rev) return;
      key.reset();
      accept(result);
      return true;
    } catch (e) {
      if (epoch.current !== rev) return;
      report(e);
      try {
        const current = await studio.session(source.session.id);
        if (epoch.current === rev) {
          accept(current);
          if (
            current.session.revision > source.session.revision &&
            current.events.some(
              (e) =>
                e.sequence === source.session.revision + 1 &&
                e.type === "userMessage" &&
                cmd.operation === "message" &&
                e.data.message === cmd.message,
            )
          )
            return true;
        }
      } catch {
        if (epoch.current === rev) store(undefined);
      }
      return false;
    } finally {
      if (epoch.current === rev) {
        mark("");
        locked.current = false;
      }
    }
  }
  async function start(
    inputs: AipInputs,
    message?: string,
    selections?: AipStartSession["selections"],
  ) {
    if (locked.current || props.unavailable || props.dirty) return false;
    const rev = ++epoch.current;
    const request: AipStartSession = {
      version: file.version ?? file.revision,
      origin,
      inputs,
      deferInitial: true,
      screenId: props.screenId,
      modelAlias: props.modelAlias,
      thread: props.thread,
      workshop: props.workshop,
      selections,
      previewDefinition:
        origin === "preview" ? props.previewDefinition : undefined,
    };
    remember(message ? { text: message, revision: 1 } : undefined);
    mark("start");
    locked.current = true;
    report(null);
    try {
      const next = await studio.start(
        ref,
        request,
        keys.key("start", [ref, request]),
      );
      if (epoch.current !== rev) return;
      keys.reset();
      accept(next);
      if (next.session.revision === 1 && hasFirstMessage(file)) {
        locked.current = false;
        return await change({ operation: "initial" }, next);
      }
      if (message && next.session.revision === 1) {
        locked.current = false;
        return await change({ operation: "message", message }, next);
      }
      return true;
    } catch (e) {
      if (epoch.current !== rev) return;
      report(e);
      return false;
    } finally {
      if (epoch.current === rev) {
        mark("");
        locked.current = false;
      }
    }
  }
  function reset() {
    epoch.current++;
    locked.current = false;
    keys.reset();
    cancelKeys.reset();
    store(undefined);
    remember(undefined);
    mark("");
    report(null);
    props.onReset?.();
  }
  return {
    view,
    start,
    reset,
    change,
    busy,
    running,
    waiting,
    pending,
    sending:
      (pending === "start" || pending === "message") &&
      (view?.session.revision ?? 1) === sending?.revision
        ? sending.text
        : undefined,
    error,
    report,
  };
}
export type Chat = ReturnType<typeof useConversation>;
