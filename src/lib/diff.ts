export type DiffLineType = "context" | "add" | "remove";

export interface DiffLine {
  type: DiffLineType;
  text: string;
  oldLine?: number;
  newLine?: number;
}

function splitLines(text: string): string[] {
  if (text === "") return [];
  return text.replace(/\r\n/g, "\n").split("\n");
}

/**
 * Computes a line-by-line diff between `before` and `after` using LCS.
 * Pure, deterministic, zero external dependencies.
 */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = splitLines(before);
  const b = splitLines(after);
  const n = a.length;
  const m = b.length;

  // Build LCS length table (bottom-up). Files in a Brand home are small Markdown docs.
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ type: "context", text: a[i], oldLine: i + 1, newLine: j + 1 });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: "remove", text: a[i], oldLine: i + 1 });
      i++;
    } else {
      out.push({ type: "add", text: b[j], newLine: j + 1 });
      j++;
    }
  }
  while (i < n) {
    out.push({ type: "remove", text: a[i], oldLine: i + 1 });
    i++;
  }
  while (j < m) {
    out.push({ type: "add", text: b[j], newLine: j + 1 });
    j++;
  }
  return out;
}

/** Filters a diff to changed lines plus `radius` surrounding context lines, inserting null markers for skipped gaps. */
export function compactDiff(lines: DiffLine[], radius = 2): (DiffLine | null)[] {
  const keep = new Set<number>();
  lines.forEach((line, idx) => {
    if (line.type !== "context") {
      for (let k = Math.max(0, idx - radius); k <= Math.min(lines.length - 1, idx + radius); k++) {
        keep.add(k);
      }
    }
  });
  if (keep.size === 0) return [];
  const result: (DiffLine | null)[] = [];
  let lastKept = -1;
  for (let idx = 0; idx < lines.length; idx++) {
    if (!keep.has(idx)) continue;
    if (lastKept >= 0 && idx > lastKept + 1) result.push(null);
    result.push(lines[idx]);
    lastKept = idx;
  }
  return result;
}
