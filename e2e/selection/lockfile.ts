/**
 * Does a `pnpm-lock.yaml` change reach the server? (014 retro.) Adding a phone-only library rewrites the lockfile,
 * which made every PR check run all 88 integration files. This compares, between the base and the branch, what the
 * server installs: the server importers' own sections plus every package they reach (snapshots and packages
 * entries, following `link:` into other importers). Equal means the change can't reach the server.
 * Pure text parsing (no YAML library); anything it can't read counts as reaching the server.
 */
import { posix } from "node:path";

/** Importers the API, its integration tests and the database tooling install from. */
export const SERVER_IMPORTERS = [
  ".",
  "apps/api",
  "packages/contracts",
  "packages/domain",
  "packages/test-authenticator",
];

interface Doc {
  /** Top-level sections other than importers/packages/snapshots, as text. */
  other: string;
  importers: Map<string, { text: string; deps: string[][] }>;
  packages: Map<string, string>;
  snapshots: Map<string, { text: string; deps: string[][] }>;
}

const unquote = (s: string): string => s.replace(/^'(.*)'$/, "$1").replace(/^"(.*)"$/, "$1");

/** Splits a section's body into entries keyed by their 2-space-indented key. */
function entries(lines: string[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  let cur: string[] | undefined;
  for (const l of lines) {
    const m = /^ {2}(\S.*?):(?: \{\})?$/.exec(l);
    if (m) {
      cur = [l];
      out.set(unquote(m[1] as string), cur);
    } else if (cur && l.trim() !== "") cur.push(l);
  }
  return out;
}

/** `[name, version]` pairs under an importer (`name:` then `version:`) or a snapshot (`name: version`). */
function importerDeps(lines: string[]): string[][] {
  const deps: string[][] = [];
  let name: string | undefined;
  for (const l of lines) {
    const n = /^ {6}(\S.*):$/.exec(l);
    if (n) name = unquote(n[1] as string);
    const v = /^ {8}version: (.+)$/.exec(l);
    if (v && name) deps.push([name, unquote(v[1] as string)]);
  }
  return deps;
}

function snapshotDeps(lines: string[]): string[][] {
  const deps: string[][] = [];
  for (const l of lines) {
    const m = /^ {6}(\S.*?): (.+)$/.exec(l);
    if (m) deps.push([unquote(m[1] as string), unquote(m[2] as string)]);
  }
  return deps;
}

function parse(text: string): Doc[] | undefined {
  const docs: Doc[] = [];
  for (const raw of text.split(/^---$/m)) {
    if (raw.trim() === "") continue;
    const sections = new Map<string, string[]>();
    let cur: string[] | undefined;
    for (const l of raw.split("\n")) {
      const top = /^(\S[^:]*):/.exec(l);
      if (top) {
        cur = [l];
        sections.set(top[1] as string, cur);
      } else cur?.push(l);
    }
    const body = (k: string) => (sections.get(k) ?? []).slice(1);
    const importers = new Map(
      [...entries(body("importers"))].map(([k, ls]) => [
        k,
        { text: ls.join("\n"), deps: importerDeps(ls) },
      ]),
    );
    const snapshots = new Map(
      [...entries(body("snapshots"))].map(([k, ls]) => [
        k,
        { text: ls.join("\n"), deps: snapshotDeps(ls) },
      ]),
    );
    const packages = new Map([...entries(body("packages"))].map(([k, ls]) => [k, ls.join("\n")]));
    const other = [...sections]
      .filter(([k]) => !["importers", "packages", "snapshots"].includes(k))
      .map(([, ls]) => ls.join("\n"))
      .join("\n");
    docs.push({ other, importers, packages, snapshots });
  }
  return docs.length > 0 ? docs : undefined;
}

/** The snapshot key a dependency resolves to; `link:` is handled by the caller. */
function keyOf(name: string, version: string): string {
  return /^[0-9]/.test(version) ? `${name}@${version}` : version;
}

/** Everything the server installs from one lockfile document, as sorted text lines. */
function serverFootprint(doc: Doc): string[] {
  const out: string[] = [];
  const seenImp = new Set<string>();
  const seenKey = new Set<string>();
  const impQueue = [...SERVER_IMPORTERS];
  const keyQueue: string[] = [];
  const follow = (from: string, deps: string[][]) => {
    for (const [name = "", version = ""] of deps) {
      if (version.startsWith("link:"))
        impQueue.push(posix.normalize(posix.join(from, version.slice(5))));
      else keyQueue.push(keyOf(name, version));
    }
  };
  while (impQueue.length > 0 || keyQueue.length > 0) {
    const imp = impQueue.shift();
    if (imp !== undefined) {
      if (seenImp.has(imp)) continue;
      seenImp.add(imp);
      const e = doc.importers.get(imp);
      out.push(`importer ${imp}\n${e?.text ?? "(missing)"}`);
      if (e) follow(imp, e.deps);
      continue;
    }
    const key = keyQueue.shift() as string;
    if (seenKey.has(key)) continue;
    seenKey.add(key);
    const snap = doc.snapshots.get(key);
    const pkg = doc.packages.get(key.replace(/\(.*$/, ""));
    out.push(`key ${key}\n${snap?.text ?? "(no snapshot)"}\n${pkg ?? "(no package)"}`);
    if (snap) follow(".", snap.deps);
  }
  return out.sort();
}

/**
 * True when the lockfile change can reach the server: anything outside the importers/packages/snapshots of the
 * main document changed, or the server's footprint differs. Unreadable or missing on either side: true.
 */
export function lockReachesServer(base: string | undefined, head: string | undefined): boolean {
  if (base === undefined || head === undefined) return true;
  // Every document but the last is pnpm's own install: it must match whole.
  const rawA = base.split(/^---$/m).filter((d) => d.trim() !== "");
  const rawB = head.split(/^---$/m).filter((d) => d.trim() !== "");
  if (rawA.length === 0 || rawA.length !== rawB.length) return true;
  if (rawA.slice(0, -1).join("---") !== rawB.slice(0, -1).join("---")) return true;
  const x = parse(rawA.at(-1) as string)?.[0];
  const y = parse(rawB.at(-1) as string)?.[0];
  if (!x || !y || x.other !== y.other) return true;
  if (!x.importers.has("apps/api") || !y.importers.has("apps/api")) return true;
  return serverFootprint(x).join("\n") !== serverFootprint(y).join("\n");
}
