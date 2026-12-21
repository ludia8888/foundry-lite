import { useState } from "react";
import type {
  AipModelChoice,
  AipPdfContext,
  AipSessionView,
  ResourceItem,
  FoundryLiteRequestContext,
} from "@foundry-lite/sdk";

export type Config = {
  bot: string;
  alias: string;
  temperature: number;
  retention: "24h" | "indefinite";
  instructions: string;
  pdfContext: AipPdfContext;
};
export type Preferences = Pick<Config, "alias" | "bot" | "retention"> & {
  theme: "light" | "dark";
};

function read(key: string): Preferences {
  try {
    const value = JSON.parse((key && localStorage.getItem(key)) || "{}");
    return {
      alias: typeof value.alias === "string" ? value.alias : "",
      bot: typeof value.bot === "string" ? value.bot : "",
      retention: value.retention === "indefinite" ? "indefinite" : "24h",
      theme: value.theme === "dark" ? "dark" : "light",
    };
  } catch {
    return { alias: "", bot: "", retention: "24h", theme: "light" };
  }
}

export function usePreferences({
  tenantId,
  userId,
}: FoundryLiteRequestContext) {
  const key =
    tenantId && userId
      ? "threads.v1." + JSON.stringify([tenantId, userId])
      : "";
  const [prefs, set] = useState(() => read(key));
  function remember(patch: Partial<Preferences>) {
    const next = { ...prefs, ...patch };
    set(next);
    try {
      if (key) localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* Keep temporary preferences. */
    }
  }
  return { prefs, remember };
}
export type Prefs = ReturnType<typeof usePreferences>;

export function baseConfig(
  prefs: Preferences,
  models: AipModelChoice[],
  bots: ResourceItem[],
): Config {
  const bot = bots.find((x) => x.sourceRef === prefs.bot);
  const model =
    models.find((x) => x.alias === prefs.alias) ??
    models.find((x) => !x.isTest) ??
    models[0];
  return {
    alias: model?.alias ?? "",
    bot: bot?.sourceRef ?? "",
    temperature: 0,
    instructions: "",
    retention: prefs.retention,
    pdfContext: { versionIds: [], mode: "full" },
  };
}

export function configFor(view: AipSessionView): Config {
  const data = view.events[0]?.data;
  const opts = data?.thread;
  return {
    alias: view.model.alias,
    bot: view.session.ref === "_threads" ? "" : view.session.ref,
    instructions: opts?.instructions ?? "",
    temperature: opts?.temperature ?? 0,
    retention: opts?.retention ?? "24h",
    pdfContext: opts?.pdfContext ?? {
      versionIds: data?.pdfDocuments?.map((f) => f.versionId) ?? [],
      mode: data?.pdfMode ?? "full",
    },
  };
}
