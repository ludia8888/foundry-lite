import type { ProjectFolder } from "@foundry-lite/sdk";

export function folderPath(id: string | null, folders: ProjectFolder[]) {
  const index = new Map(folders.map((f) => [f.id, f]));
  const seen = new Set<string>();
  const result: ProjectFolder[] = [];
  while (id && !seen.has(id)) {
    const f = index.get(id);
    if (!f) break;
    result.unshift(f);
    seen.add(id);
    id = f.parentFolderId;
  }
  return result;
}
