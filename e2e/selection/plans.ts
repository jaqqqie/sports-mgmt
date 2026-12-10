/**
 * The flow keys of each changed hunk in e2e/runner/plans*.ts (D5, D7). A hunk selects the flows whose quoted
 * key is on a changed line, else the plan it sits inside (the nearest `  "<flow>": {` entry above its first
 * line, with no column-0 line such as a helper's `}` or the registry's `};` in between). A hunk outside every
 * entry (imports, shared helpers, the registry wiring) has no keys, which counts as shared.
 */

export interface Hunk {
  file: string;
  keys: string[];
}

export interface PlanSources {
  /** The working-tree file's lines, or undefined when unreadable. */
  newLines(file: string): string[] | undefined;
  /** The file's lines at the base ref (for pure deletions), or undefined. */
  oldLines(file: string): string[] | undefined;
}

const ENTRY = /^ {2}"([a-z0-9][a-z0-9-]*)":/;

/** The plan entry that contains 1-based `line`, or undefined when the line is outside every entry. */
export function enclosingPlan(
  lines: string[],
  line: number,
  names: Set<string>,
): string | undefined {
  let i = Math.min(line, lines.length) - 1;
  // A comment block directly above an entry belongs to that entry.
  while (i >= 0 && /^ {2}\/\//.test(lines[i] ?? "")) i++;
  if (i >= lines.length) return undefined;
  for (; i >= 0; i--) {
    const text = lines[i] as string;
    const m = ENTRY.exec(text);
    if (m && names.has(m[1] as string)) return m[1] as string;
    if (/^\S/.test(text)) return undefined; // a column-0 line: helper, registry open or close
  }
  return undefined;
}

export function plansHunks(diff: string, names: Set<string>, src: PlanSources): Hunk[] {
  const out: Hunk[] = [];
  let file = "";
  let cur: Hunk | undefined;
  let hunkStart: { oldStart: number; newStart: number; newCount: number } | undefined;
  const close = () => {
    if (!cur || !hunkStart) return;
    if (cur.keys.length === 0) {
      const deletion = hunkStart.newCount === 0;
      const lines = deletion ? src.oldLines(file) : src.newLines(file);
      const at = deletion ? hunkStart.oldStart : hunkStart.newStart;
      const plan = lines && enclosingPlan(lines, at, names);
      if (plan) cur.keys.push(plan);
    }
  };
  for (const line of diff.split("\n")) {
    const f = /^diff --git a\/\S+ b\/(\S+)$/.exec(line);
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (f) {
      close();
      file = f[1] as string;
      cur = undefined;
    } else if (h) {
      close();
      cur = { file, keys: [] };
      out.push(cur);
      hunkStart = {
        oldStart: Number(h[1]),
        newStart: Number(h[2]),
        newCount: h[3] === undefined ? 1 : Number(h[3]),
      };
    } else if (
      cur &&
      (line.startsWith("+") || line.startsWith("-")) &&
      !/^(\+\+\+|---) /.test(line)
    ) {
      for (const m of line.matchAll(/["']([a-z0-9][a-z0-9-]*)["']/g))
        if (names.has(m[1] as string) && !cur.keys.includes(m[1] as string))
          cur.keys.push(m[1] as string);
    }
  }
  close();
  return out;
}
