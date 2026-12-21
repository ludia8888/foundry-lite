import { useState } from "react";
import { useSearchParams } from "react-router";
import type {
  AipModelChoice,
  AipSessionView,
  ResourceItem,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useScreenQuery } from "@/lib/use-screen-query";
import { Busy, Issue } from "../studio/common";
import { History } from "./History";
import { ThreadRoom } from "./ThreadRoom";
import {
  usePreferences,
  baseConfig,
  configFor,
  type Config,
} from "./use-options";
import "../studio/studio.css";
import "../studio/chatbot.css";
import "../studio/conversation.css";
import "./threads.css";

export default function ThreadsPage() {
  const { requestContext } = useFoundryLiteClient();
  return <Workspace key={JSON.stringify(requestContext)} />;
}

type Draft = { serial: number; config?: Config; saved?: string };
function Workspace() {
  const client = useFoundryLiteClient();
  const prefs = usePreferences(client.requestContext);
  const [params, navigate] = useSearchParams();
  const active = params.get("thread") || "";
  const [draft, create] = useState<Draft>({ serial: 0 });
  const current = active && active !== draft.saved ? active : "";
  const [panel, show] = useState(
    () => !window.matchMedia("(max-width: 970px)").matches,
  );
  const choices = useScreenQuery(
    ["thread-options", client.requestContext],
    async () => {
      const [models, files] = await Promise.all([
        client.aip.models.list(),
        client.aip.studio.list(),
      ]);
      return {
        models: models.models.filter((m) =>
          m.classifications.includes("internal"),
        ),
        bots: files.items.filter(
          (i) =>
            i.resourceType === "aip_publication" &&
            i.metadata.studioKind === "chatbot",
        ),
      };
    },
  );
  const history = useScreenQuery(["threads", client.requestContext], () =>
    client.aip.threads.list(),
  );
  const selected = useScreenQuery(
    ["thread", client.requestContext, current],
    async () => {
      const view = await client.aip.studio.session(current);
      if (
        view.session.origin !== "threads" ||
        view.session.id !== current ||
        view.isHistorical
      )
        throw Error("이 대화는 AIP Threads에서 열 수 없습니다.");
      return view;
    },
    { enabled: !!current },
  );
  function go(id?: string, config?: Config) {
    create({ serial: draft.serial + 1, config });
    navigate(id ? { thread: id } : {});
    if (window.matchMedia("(max-width: 970px)").matches) show(false);
  }
  function update(view: AipSessionView) {
    if (!active) {
      create((old) => ({ ...old, saved: view.session.id }));
      navigate({ thread: view.session.id }, { replace: true });
    }
    if (view.session.status !== "running") void history.reload();
  }
  const initial = selected.data ?? undefined;
  function view({
    models,
    bots,
  }: {
    models: AipModelChoice[];
    bots: ResourceItem[];
  }) {
    if (selected.error)
      return <Issue error={selected.error} onRetry={selected.reload} />;
    if (selected.isLoading) return <Busy />;
    const config = initial
      ? configFor(initial)
      : (draft.config ?? baseConfig(prefs.prefs, models, bots));
    return (
      <ThreadRoom
        key={current || "new-" + draft.serial}
        models={models}
        bots={bots}
        initial={initial}
        config={config}
        defaults={prefs}
        onView={update}
        panel={panel}
        toggle={() => show(!panel)}
        start={(c) => go(undefined, c)}
      />
    );
  }
  return (
    <div className={"aip-ui aip-workspace threads-root " + prefs.prefs.theme}>
      <div className={"threads-frame " + (panel ? "history-open" : "")}>
        {panel && (
          <History
            items={history.data?.threads ?? []}
            active={active}
            prefs={prefs}
            go={(id) => go(id)}
            start={() => go()}
            close={() => show(false)}
            refresh={history.reload}
          />
        )}
        {panel && (
          <button
            aria-label="기록 배경 닫기"
            className="threads-mobile-dismiss"
            onClick={() => show(false)}
          />
        )}
        <Issue error={history.error} onRetry={history.reload} />
        {choices.isLoading ? (
          <Busy />
        ) : choices.data ? (
          view(choices.data)
        ) : (
          <Issue error={choices.error} onRetry={choices.reload} />
        )}
      </div>
    </div>
  );
}
