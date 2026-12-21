import { createContext } from "react";
import type { AipWorkshopSession } from "@foundry-lite/sdk";

export const WorkshopChatContext = createContext<Omit<
  AipWorkshopSession,
  "widgetId"
> | null>(null);
