import {
  createContext,
  useContext,
  useEffect,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { useBrowserSession } from "@/features/auth/BrowserAuthGate";
import type { SqlDraft } from "./sql-model";

import { WorksheetWriter } from "./WorksheetWriter";
import { changed, isLocked, type Tab } from "./worksheet-state";

export type { Tab } from "./worksheet-state";

type Drafts = {
  tabs: Tab[];
  setTabs: Dispatch<SetStateAction<Tab[]>>;
  active: string;
  setActive: (id: string) => void;
};

const Memory = createContext<Drafts | null>(null);

function SessionDrafts({ children }: { children: ReactNode }) {
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [active, setActive] = useState("");
  const unsafe = tabs.some((tab) => changed(tab) || tab.file?.busy);
  useEffect(() => {
    if (!unsafe) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsafe]);
  return (
    <Memory.Provider value={{ tabs, setTabs, active, setActive }}>
      {tabs.map(
        (tab) =>
          tab.file && (
            <WorksheetWriter key={tab.id} tab={tab} setTabs={setTabs} />
          ),
      )}
      {children}
    </Memory.Provider>
  );
}

// Keep draft SQL out of URLs, navigation history and persistent browser storage.
export function SqlDraftProvider({ children }: { children: ReactNode }) {
  const { context } = useBrowserSession();
  return (
    <SessionDrafts key={JSON.stringify(context)}>{children}</SessionDrafts>
  );
}

export function useDrafts() {
  const state = useContext(Memory);
  if (!state) throw new Error("A SQL session is required");
  const { setTabs, setActive } = state;
  function open(draft: SqlDraft, source: string, label?: string) {
    const id = crypto.randomUUID();
    setTabs((tabs) => [
      ...tabs,
      {
        id,
        label:
          label ||
          "스크래치패드 " +
            (tabs.reduce(
              (max, t) =>
                Math.max(
                  max,
                  Number(t.label.match(/^스크래치패드 (\d+)$/)?.[1] ?? 0),
                ),
              0,
            ) +
              1),
        source,
        draft,
      },
    ]);
    setActive(id);
    return id;
  }
  function change(id: string, update: Partial<SqlDraft>) {
    setTabs((tabs) =>
      tabs.map((tab) =>
        tab.id === id && !isLocked(tab.file)
          ? {
              ...tab,
              draft: { ...tab.draft, ...update },
              file:
                tab.file?.failed?.status === 422 ||
                tab.file?.failed?.status === 400
                  ? { ...tab.file, failed: undefined, nextSave: undefined }
                  : tab.file,
            }
          : tab,
      ),
    );
  }
  return { ...state, open, change };
}
