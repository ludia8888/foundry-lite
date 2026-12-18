export type Line = { left?: number; right?: number; text: string };
export function lineChanges(original: string, draft: string): Line[] {
  const before = original.split("\n"),
    after = draft.split("\n");
  const result: Line[] = [];
  let i = 0,
    j = 0;
  while (i < before.length && j < after.length && before[i] === after[j]) {
    result.push({ text: before[i], left: ++i, right: ++j });
  }
  let m = before.length,
    n = after.length;
  while (i < m && j < n && before[m - 1] === after[n - 1]) {
    m--;
    n--;
  }
  // Limit line-alignment work on large files, retaining an exact contiguous replacement.
  const start = i,
    width = n - j + 1,
    height = m - i + 1;
  const lengths =
    width * height <= 450_000 ? new Uint32Array(width * height) : null;
  const at = (a: number, b: number) => (a - start) * width + (b - start);
  if (lengths)
    for (let a = m - 1; a >= i; a--)
      for (let b = n - 1; b >= j; b--) {
        lengths[at(a, b)] =
          before[a] === after[b]
            ? lengths[at(a + 1, b + 1)] + 1
            : Math.max(lengths[at(a + 1, b)], lengths[at(a, b + 1)]);
      }
  while (i < m || j < n) {
    if (i < m && j < n && before[i] === after[j])
      result.push({ text: before[i], left: ++i, right: ++j });
    else if (
      j >= n ||
      (i < m && (!lengths || lengths[at(i + 1, j)] >= lengths[at(i, j + 1)]))
    )
      result.push({ text: before[i], left: ++i });
    else result.push({ text: after[j], right: ++j });
  }
  while (i < before.length)
    result.push({ text: before[i], left: ++i, right: ++j });
  return result;
}
