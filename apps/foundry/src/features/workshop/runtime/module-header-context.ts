import { createContext, useContext } from "react";

/** A header button uses the same action and authorization path as a page button. */
const HeaderPosition = createContext<"full" | "icons" | null>(null);
export const ModuleHeaderProvider = HeaderPosition.Provider;
export function useHeaderPosition() {
  return useContext(HeaderPosition);
}
