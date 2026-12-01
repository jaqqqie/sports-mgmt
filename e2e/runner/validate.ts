/**
 * Offline check of the flows against the runner's plans (no simulator, no stack): every flow has a PLAN, every
 * `runFlow: file:` exists, every `# RUNNER:` marker that needs a harness check has one, and the YAML front matter is
 * present. `pnpm --filter @sm/e2e e2e:validate`. The marker classification mirrors `classify()` in run.ts.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { planFor } from "./plans.ts";

const FLOWS = join(dirname(fileURLToPath(import.meta.url)), "../flows");
let bad = 0;
const fail = (m: string) => {
  bad++;
  console.error(`FAIL ${m}`);
};

function markers(text: string): { text: string; seed: boolean }[] {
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
const isApi = (t: string) =>
  !/simctl pbpaste/i.test(t) &&
  !/biometric|Face ID prompt|prompt is up/i.test(t) &&
  !/wait until 60 s/i.test(t) &&
  !/take the link/i.test(t) &&
  !/read the .*code for \$EMAIL/i.test(t);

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
  const needed = markers(text).filter((m) => !m.seed && isApi(m.text)).length;
  const have = plan?.checks?.length ?? 0;
  if (needed !== have) fail(`${f}: ${needed} harness-check markers but ${have} checks in the plan`);
}
console.log(`${n} flows checked, ${bad} problems`);
process.exit(bad === 0 ? 0 : 1);
