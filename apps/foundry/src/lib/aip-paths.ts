/** Construct Studio paths from server-owned file types and safe references. */
export const logicHome = "/workspace/logic";
export const builderHome = "/workspace/agent-builder";
export const managerHome = "/workspace/agent-manager";
export const threadsHome = "/workspace/threads";
export const chatbotHome = "/workspace/chatbot-studio";

export function studioPath(kind: string, ref: string, path?: string | null) {
  if (!/^[a-zA-Z][a-zA-Z0-9_-]{2,95}$/.test(ref)) return null;
  if (
    (kind === "aip_publication" || kind === "aip_draft") &&
    path === logicHome + "/" + ref
  )
    return path;
  if (kind === "aip_publication") return managerHome + "/" + ref;
  if (kind !== "aip_draft") return null;
  const destination = [builderHome, chatbotHome].find(
    (base) => path === base + "/" + ref,
  );
  return destination ? destination + "/" + ref : null;
}

export function isStudio(path: string) {
  return [builderHome, managerHome, chatbotHome, threadsHome, logicHome].some(
    (base) => path === base || path.startsWith(base + "/"),
  );
}
