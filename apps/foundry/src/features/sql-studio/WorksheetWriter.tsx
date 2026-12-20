import { useEffect, type Dispatch, type SetStateAction } from "react";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { normalizeFoundryLiteError, retryWithBackoff } from "@foundry-lite/sdk";
import {
  acceptReceipt,
  changed,
  isLocked,
  matches,
  startTask,
  type Tab,
} from "./worksheet-state";

export function WorksheetWriter({
  tab,
  setTabs,
}: {
  tab: Tab;
  setTabs: Dispatch<SetStateAction<Tab[]>>;
}) {
  const client = useFoundryLiteClient();
  const { id, file, draft } = tab;
  const task = file?.busy;
  const shouldSync =
    file && !task && !file.failed && !isLocked(file) && changed(tab);
  useEffect(() => {
    if (!shouldSync) return;
    const handle = window.setTimeout(() => {
      const key = crypto.randomUUID();
      setTabs((list) =>
        list.map((item) =>
          item.id === id
            ? startTask(item, { key, kind: "draft", document: draft })
            : item,
        ),
      );
    }, 800);
    return () => window.clearTimeout(handle);
  }, [draft, id, setTabs, shouldSync]);
  useEffect(() => {
    if (!file || !task) return;
    let active = true;
    const options = { idempotencyKey: task.key };
    const guard = {
      expectedVersion: file.info.head,
      expectedDraftRevision: file.revision,
    };
    const { kind, document, version } = task;
    const send = () => {
      if (kind === "save")
        return client.worksheets.save(id, { ...guard, document }, options);
      if (kind === "restore" && version !== undefined)
        return client.worksheets.save(
          id,
          { ...guard, document: null, restoreVersion: version },
          options,
        );
      const clear =
        kind === "discard" || (file.revision && matches(file.saved, document));
      return client.worksheets.updateDraft(
        id,
        { ...guard, document: clear ? null : document },
        options,
      );
    };
    void retryWithBackoff(send)
      .then((receipt) => {
        if (!active) return;
        setTabs((list) =>
          list.map((item) =>
            item.id === id ? acceptReceipt(item, task, receipt) : item,
          ),
        );
      })
      .catch((error: unknown) => {
        if (!active) return;
        const { status, retryable } = normalizeFoundryLiteError(error);
        const failed = {
          task,
          status,
          retryable: retryable || !status || status >= 500,
        };
        setTabs((list) =>
          list.map((item) => {
            if (item.id !== id || item.file?.busy?.key !== task.key)
              return item;
            return { ...item, file: { ...item.file, busy: undefined, failed } };
          }),
        );
      });
    return () => {
      active = false;
    };
  }, [client, id, task, setTabs, file?.info.head, file?.revision, file?.saved]);
  return null;
}
