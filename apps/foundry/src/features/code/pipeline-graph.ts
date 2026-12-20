import type { CodeImpactNode } from "@foundry-lite/sdk";

export type Change = "added" | "removed" | "modified" | "same";
type Link = { source: string; target: string; change: Change };
type Output = { ref: string; change: Change; file?: CodeImpactNode };

function connections(files: CodeImpactNode[], base: boolean) {
  const edges = new Map<string, Pick<Link, "source" | "target">>();
  for (const file of files) {
    const target = base ? file.baseDatasetRef : file.datasetRef;
    if (!target) continue;
    for (const source of base ? file.baseInputs : file.inputs)
      edges.set(JSON.stringify([source, target]), { source, target });
  }
  return edges;
}

// Compare relationships, not array indices. A rename removes the old output
// and adds a new one even if the source file is the same.
export function pipelineGraph(files: CodeImpactNode[], vertical = false) {
  const before = connections(files, true);
  const after = connections(files, false);
  const links: Link[] = [];
  const outputs = new Map<string, Output>();
  const previous = new Map(files.map((f) => [f.baseDatasetRef, f]));
  for (const [id, edge] of new Map([...before, ...after])) {
    links.push({
      ...edge,
      change: !before.has(id) ? "added" : !after.has(id) ? "removed" : "same",
    });
    outputs.set(edge.source, { ref: edge.source, change: "same" });
  }
  for (const file of files) {
    if (file.baseDatasetRef)
      outputs.set(file.baseDatasetRef, {
        ref: file.baseDatasetRef,
        file,
        change: "removed",
      });
  }
  for (const file of files) {
    const ref = file.datasetRef;
    outputs.set(ref, {
      ref,
      file,
      change: !previous.has(ref)
        ? "added"
        : file.isDirect
          ? "modified"
          : "same",
    });
  }
  return { links, vertices: position([...outputs.values()], links, vertical) };
}

function position(outputs: Output[], links: Link[], vertical: boolean) {
  const parents = new Map(outputs.map(({ ref }) => [ref, new Set<string>()]));
  for (const { source, target } of links) parents.get(target)?.add(source);
  const levels = new Map<string, number>();
  const columns = new Map<number, Output[]>();
  // Opposite edges in the two snapshots can form a cycle in the union.
  // Break only layout ties, keeping every edge visible.
  while (levels.size < outputs.length) {
    const pending = outputs.filter((o) => !levels.has(o.ref));
    const ready = pending.filter((o) =>
      [...parents.get(o.ref)!].every((p) => levels.has(p)),
    );
    for (const output of ready.length ? ready : pending.slice(0, 1)) {
      const level = Math.max(
        0,
        ...[...parents.get(output.ref)!].map((p) => (levels.get(p) ?? -1) + 1),
      );
      levels.set(output.ref, level);
      columns.set(level, [...(columns.get(level) ?? []), output]);
    }
  }
  return [...columns].flatMap(([level, column]) =>
    column.map((output, i) => ({
      ...output,
      position: vertical
        ? { x: (i - (column.length - 1) / 2) * 234, y: level * 98 }
        : { x: level * 278, y: (i - (column.length - 1) / 2) * 100 },
    })),
  );
}
