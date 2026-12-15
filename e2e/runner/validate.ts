/**
 * Offline check of the flows against the runner's plans (no simulator, no stack): every flow has a PLAN, every
 * `runFlow: file:` exists, every `# RUNNER:` marker that needs a harness check has one, the YAML front matter is
 * present, and no new scroll step is faster than speed 50 (fast-scrolls.ts). `pnpm --filter @sm/e2e e2e:validate`. The marker classification mirrors `classify()` in run.ts.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fastScrollProblem } from "./fast-scrolls.ts";
import { planFor } from "./plans.ts";

const FLOWS = join(dirname(fileURLToPath(import.meta.url)), "../flows");

/**
 * Flows about signing in keep the real screens (`_lib/enter-email` and `_lib/enter-code`); every other flow starts
 * signed in through the session link (`_lib/start-signed-in`, tooling contract C1).
 */
export const REAL_SIGN_IN = [
  "us1-01-signin-code",
  "us1-02-magic-link",
  "us1-03-biometric-lock",
  "us1-04-biometric-fallback",
  "us1-05-add-child",
  "us1-06-dob-invalid",
  "us1-07-age-gate",
  "edge-code-back",
  "edge-signout-everywhere",
  "us2-02-link-signed-out",
  "admin-us1-01-first-admin-passkey",
  "admin-008-standalone-org",
  "admin-008b-us1-league-admin",
  "a11y-01-tour",
  "ipad-01-smoke",
  "reg-009-nav-01-link-signed-out",
];

/** The runner-marker text that asks for a session link; run.ts classifies on the same pattern. */
export const SESSION_MARKER = /session link for/i;

const usesSessionLink = (text: string) => markers(text).some((m) => SESSION_MARKER.test(m.text));

/** Problems with how one flow signs in (empty when fine). */
export function signInProblems(base: string, text: string): string[] {
  const out: string[] = [];
  const email = /_lib\/enter-email\.yaml/.test(text);
  const code = /_lib\/enter-code\.yaml/.test(text);
  const session = usesSessionLink(text);
  if (REAL_SIGN_IN.includes(base)) {
    if (!email) out.push("is in REAL_SIGN_IN but does not use _lib/enter-email.yaml");
    return out;
  }
  if (email || code)
    out.push(
      "is not in REAL_SIGN_IN so it must not use _lib/enter-email.yaml or _lib/enter-code.yaml",
    );
  if (session && !/_lib\/(start-signed-in|switch-user)\.yaml/.test(text))
    out.push(
      "has a session link marker but does not run _lib/start-signed-in.yaml or _lib/switch-user.yaml",
    );
  return out;
}

export function markers(text: string): { text: string; seed: boolean }[] {
  const lines = text.split("\n").slice(text.split("\n").indexOf("---") + 1);
  const out: { text: string; seed: boolean }[] = [];
  let sawCommand = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i] as string;
    if (l.startsWith("- ")) sawCommand = true;
    if (!l.startsWith("# RUNNER:")) continue;
    let t = l.slice("# RUNNER:".length);
    while (i + 1 < lines.length && /^#(?! RUNNER:)/.test(lines[i + 1] as string)) {
      i++;
      t += ` ${(lines[i] as string).replace(/^#\s?/, "")}`;
    }
    out.push({ text: t.trim(), seed: !sawCommand });
  }
  return out;
}
export const isApi = (t: string) =>
  !/simctl pbpaste/i.test(t) &&
  !/biometric|Face ID prompt|prompt is up/i.test(t) &&
  !SESSION_MARKER.test(t) &&
  !/wait until 60 s/i.test(t) &&
  !/take the link/i.test(t) &&
  !/read the .*code for \$EMAIL/i.test(t);

const APP_SRC = join(dirname(fileURLToPath(import.meta.url)), "../../apps/mobile/src");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? sourceFiles(join(dir, e.name))
      : /\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
}

/** Every string literal in the app's source (quotes and template-literal pieces), for the test-id check. */
export function appLiterals(): Set<string> {
  const out = new Set<string>();
  for (const f of sourceFiles(APP_SRC)) {
    const text = readFileSync(f, "utf8");
    for (const m of text.matchAll(/"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`/g)) {
      const lit = (m[1] ?? m[2] ?? m[3]) as string;
      for (const piece of lit.split(/\$\{[^}]*\}/)) if (piece) out.add(piece);
    }
  }
  return out;
}

/**
 * Test ids a flow selects that the app never renders (005 retro: a flow asserted a hint id no component had, and
 * only a review caught it). An id is known when it can be assembled from literal pieces of the app's source, the way
 * components build them (`season-new` + `-name` + `-error`), where a piece ending in `-` (a template such as
 * `relationship-${value}`) may be followed by data. Ids under `assertNotVisible` (deliberately absent, e.g. retired
 * ids), and ids with Maestro variables or regex characters, are skipped.
 */
export function unknownIds(text: string, literals: Set<string>): string[] {
  const out: string[] = [];
  const lines = text.split("\n");
  for (let li = 0; li < lines.length; li++) {
    const m = /\bid: *"?([A-Za-z0-9_${}.*-]+)"?/.exec(lines[li] as string);
    if (!m) continue;
    const id = m[1] as string;
    const command = lines
      .slice(0, li + 1)
      .reverse()
      .find((l) => /^\s*- \w/.test(l));
    if (/assertNotVisible/.test(command ?? "") || /[${}.*]/.test(id)) continue;
    if (!assembles(id, literals)) out.push(id);
  }
  return [...new Set(out)];
}

function assembles(id: string, literals: Set<string>): boolean {
  const segs = id.split("-");
  const n = segs.length;
  const reach = new Set([0]);
  for (let i = 0; i < n; i++) {
    if (!reach.has(i)) continue;
    for (let j = i + 1; j <= n; j++) {
      const piece = (i === 0 ? "" : "-") + segs.slice(i, j).join("-");
      if (literals.has(piece)) reach.add(j);
      if (j < n && literals.has(`${piece}-`)) for (let k = j + 1; k <= n; k++) reach.add(k);
    }
  }
  return reach.has(n);
}

function main(): void {
  const literals = appLiterals();
  let bad = 0;
  const fail = (m: string) => {
    bad++;
    console.error(`FAIL ${m}`);
  };
  let n = 0;
  for (const f of readdirSync(FLOWS).filter((x) => x.endsWith(".yaml") && !x.startsWith("_"))) {
    n++;
    const base = f.replace(/\.yaml$/, "");
    const text = readFileSync(join(FLOWS, f), "utf8");
    if (!/^appId: /.test(text) || !/\nname: /.test(text) || !text.includes("\n---\n"))
      fail(`${f}: missing appId, name or ---`);
    if (!/Covers:|^name: .*\[/m.test(text)) fail(`${f}: no scenario tags in the name`);
    let plan: ReturnType<typeof planFor> | undefined;
    try {
      plan = planFor(base);
    } catch (e) {
      fail(`${f}: ${(e as Error).message}`);
    }
    for (const m of text.matchAll(/^\s+file: (\S+\.(?:yaml|js))$/gm)) {
      const rel = m[1] as string;
      if (!existsSync(join(FLOWS, rel)) && !existsSync(join(FLOWS, "_lib", rel)))
        fail(`${f}: ${rel} does not exist`);
    }
    for (const p of signInProblems(base, text)) fail(`${f}: ${p}`);
    const fast = fastScrollProblem(f, text);
    if (fast) fail(`${f}: ${fast}`);
    for (const id of unknownIds(text, literals))
      fail(`${f}: selects id "${id}", which no testID in apps/mobile/src renders`);
    const needed = markers(text).filter((m) => !m.seed && isApi(m.text)).length;
    const have = plan?.checks?.length ?? 0;
    if (needed !== have)
      fail(`${f}: ${needed} harness-check markers but ${have} checks in the plan`);
  }
  for (const f of readdirSync(join(FLOWS, "_lib")).filter((x) => x.endsWith(".yaml"))) {
    const fast = fastScrollProblem(`_lib/${f}`, readFileSync(join(FLOWS, "_lib", f), "utf8"));
    if (fast) fail(`_lib/${f}: ${fast}`);
  }
  console.log(`${n} flows checked, ${bad} problems`);
  process.exit(bad === 0 ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
