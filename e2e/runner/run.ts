/**
 * The Maestro e2e runner (T035). `pnpm --filter @sm/e2e e2e:ios` (Turbo task `e2e:ios`).
 *
 *   reset the DB -> start the API (PUSH_SENDER=fake) -> build the e2e Release app -> boot simulators
 *   -> install -> warm-up flow -> each flow as segments (`# RUNNER:` comments, e2e/flows/TESTIDS.md) -> summary.
 *
 * Exit code is non-zero when any flow still fails after its one retry. Flags (all optional):
 *   --only a,b        run flows whose name contains one of the words; also the not-yet-passing
 *                     reg-/roster-/sched-/office- flows (select.ts PENDING), which the default never runs
 *   --list            print each pass's flows and exit (no stack, no simulator)
 *   --pass id,id      run only these passes (light-iphone15, light-se, dark-iphone15, xxxl-se, ipad)
 *   E2E_FLOWS=a,b     (env) run exactly these flows (base names), each on the passes that run it; a pass with
 *                     none is skipped; zero runs overall exits 1. E2E_PASSES=id,id is --pass (--pass wins).
 *                     E2E_MODE is only recorded in summary.json `selection`.
 *   --all             every main flow on the SE too (also E2E_ALL=1; `scripts/verify --e2e-all`). Default
 *                     is the core set: all main flows on the iPhone 15, the SE smoke set on the SE (~1 h).
 *   --skip-build      reuse the app already built in .e2e/derived
 *   --skip-reset      do not reset the database
 *   --no-retry        no second attempt
 *   --keep-logs       keep the debug logs of passed runs (deleted by default; screenshots are always kept)
 *   --parallel        run the passes at the same time, one simulator each (faster; timings overlap)
 *
 * Nothing printed or logged here carries a key, a password, a code, a link token or an e-mail address:
 * logs name flows, segments and durations only. Personas are `@example.test`.
 */
import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Harness, Persona, rand, type StackEnv, startTotpHelper } from "./harness.ts";
import { Mailpit } from "./mailpit.ts";
import { type Ctx, planFor, type State } from "./plans.ts";
import { ALL_PASSES, type Pass, selectRuns } from "./select.ts";
import { SESSION_MARKER } from "./validate.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, "");
const FLOWS = join(ROOT, "e2e/flows");
const CACHE = process.env.E2E_CACHE ?? join(ROOT, ".e2e");
const LOGS = join(CACHE, "logs");
const RUNTIME = "com.apple.CoreSimulator.SimRuntime.iOS-26-5";
const BUNDLE_ID = "com.example.sportsmgmt.e2e";
const SCHEME = "sportsmgmt";
const LINKS_HOST = "links.example.invalid";
const API_PORT = 8787;
const API_BASE = `http://127.0.0.1:${API_PORT}`;
const HELPER_PORT = Number(process.env.E2E_HELPER_PORT ?? 8788);
const SB_EXCLUDE =
  "studio,imgproxy,storage-api,realtime,edge-runtime,logflare,vector,supavisor,postgrest,postgres-meta";

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(`--${n}`);
const opt = (n: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const DEVICES: Record<string, { type: string }> = {
  "iPhone 15": { type: "com.apple.CoreSimulator.SimDeviceType.iPhone-15" },
  "iPhone SE (3rd generation)": {
    type: "com.apple.CoreSimulator.SimDeviceType.iPhone-SE-3rd-generation",
  },
  "iPad (A16)": { type: "com.apple.CoreSimulator.SimDeviceType.iPad-A16" },
};

const ALL = flag("all") || process.env.E2E_ALL === "1";
mkdirSync(LOGS, { recursive: true });
const log = (m: string) => console.log(`[e2e ${new Date().toISOString().slice(11, 19)}] ${m}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const secs = (t0: number) => Math.round((Date.now() - t0) / 1000);

function run(
  cmd: string,
  a: string[],
  o: { cwd?: string; logFile?: string; env?: NodeJS.ProcessEnv; ok?: boolean } = {},
) {
  const fd = o.logFile ? openSync(o.logFile, "a") : undefined;
  const r = spawnSync(cmd, a, {
    cwd: o.cwd ?? ROOT,
    env: { ...process.env, ...o.env },
    stdio: ["ignore", fd ?? "pipe", fd ?? "pipe"],
    encoding: "utf8",
  });
  if (fd !== undefined) closeSync(fd);
  if (r.status !== 0 && !o.ok)
    throw new Error(`${cmd} ${a[0] ?? ""} failed (exit ${r.status}); see ${o.logFile ?? "output"}`);
  return r;
}

// ---------- stack ----------

function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (!m) continue;
    let v = m[2] as string;
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    out[m[1] as string] = v;
  }
  return out;
}

function stackStatus(): Record<string, string> | null {
  try {
    return parseEnv(
      execFileSync("pnpm", ["exec", "supabase", "status", "-o", "env"], {
        cwd: ROOT,
        stdio: ["ignore", "pipe", "ignore"],
        encoding: "utf8",
      }),
    );
  } catch {
    return null;
  }
}

function ensureStack(): StackEnv {
  let s = stackStatus();
  if (!s) {
    log("starting the local Supabase stack");
    // stdout carries keys: never let it reach a log (research S1).
    run("pnpm", ["exec", "supabase", "start", "-x", SB_EXCLUDE], {
      logFile: join(LOGS, "supabase-start.log"),
    });
    s = stackStatus();
  }
  if (
    !s?.API_URL ||
    !s.DB_URL ||
    !s.SECRET_KEY ||
    !(s.PUBLISHABLE_KEY ?? s.ANON_KEY) ||
    !s.MAILPIT_URL
  ) {
    throw new Error(
      "local Supabase status lacks API_URL, DB_URL, SECRET_KEY, PUBLISHABLE_KEY or MAILPIT_URL",
    );
  }
  return {
    apiUrl: s.API_URL,
    dbUrl: s.DB_URL,
    secretKey: s.SECRET_KEY,
    publishableKey: (s.PUBLISHABLE_KEY ?? s.ANON_KEY) as string,
    mailpitUrl: s.MAILPIT_URL,
  };
}

async function startApi(stack: StackEnv): Promise<{ proc: ChildProcess; ownerUrl: string }> {
  const owner = new Harness(stack, API_BASE, stack.dbUrl);
  const pw = rand(24);
  await owner.sql(`alter role api_service with login password '${pw}'`);
  await owner.close();
  const u = new URL(stack.dbUrl);
  u.username = "api_service";
  u.password = pw;
  try {
    await fetch(`${API_BASE}/healthz`);
    throw new Error(
      `something already listens on port ${API_PORT} (a stale API process?): stop it and run again`,
    );
  } catch (e) {
    if ((e as Error).message.startsWith("something already")) throw e;
  }
  const fd = openSync(join(LOGS, "api.log"), "w");
  // The production bundle (T075): `turbo e2e:ios` depends on `@sm/api#build`.
  const proc = spawn(process.execPath, [join(ROOT, "apps/api/dist/index.js")], {
    cwd: ROOT,
    stdio: ["ignore", fd, fd],
    env: {
      ...process.env,
      NODE_ENV: "development",
      PORT: String(API_PORT),
      LOG_LEVEL: "info",
      DATABASE_URL: u.toString(),
      SUPABASE_URL: stack.apiUrl,
      SUPABASE_SECRET_KEY: stack.secretKey,
      SUPABASE_PUBLISHABLE_KEY: stack.publishableKey,
      WEBAUTHN_RP_ID: LINKS_HOST,
      WEBAUTHN_RP_ORIGINS: `https://${LINKS_HOST}`,
      MFA_TOTP_ISSUER: "Sports app",
      LINKS_HOST,
      APP_SCHEME: SCHEME,
      APP_DISPLAY_NAME: "Sports",
      APPLE_TEAM_ID: "ABCDE12345",
      IOS_BUNDLE_ID: BUNDLE_ID,
      ANDROID_PACKAGE: BUNDLE_ID,
      ANDROID_SHA256_FINGERPRINTS: "00:11:22",
      PUSH_SENDER: "fake",
      STRIPE_MODE: "fake",
      STRIPE_RETURN_BASE_URL: API_BASE,
    },
  });
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${API_BASE}/healthz`);
      if (r.ok) return { proc, ownerUrl: stack.dbUrl };
    } catch {}
    await sleep(500);
  }
  proc.kill();
  throw new Error(`the API did not become healthy; see ${join(LOGS, "api.log")}`);
}

// ---------- simulators ----------

function simulatorFor(name: string): string {
  const list = JSON.parse(run("xcrun", ["simctl", "list", "devices", "-j"]).stdout as string)
    .devices as Record<string, { name: string; udid: string; isAvailable: boolean }[]>;
  const found = (list[RUNTIME] ?? []).find((d) => d.name === name && d.isAvailable);
  if (found) return found.udid;
  const type = DEVICES[name]?.type;
  if (!type) throw new Error(`unknown device ${name}`);
  log(`creating simulator ${name} on iOS 26.5`);
  return (run("xcrun", ["simctl", "create", name, type, RUNTIME]).stdout as string).trim();
}

const simctl = (a: string[], ok = false) => run("xcrun", ["simctl", ...a], { ok });

function bootOnly(udid: string, exclusive: boolean): void {
  const booted = JSON.parse(simctl(["list", "devices", "-j"]).stdout as string).devices as Record<
    string,
    { udid: string; state: string }[]
  >;
  for (const ds of Object.values(booted))
    for (const d of ds)
      if (exclusive && d.state === "Booted" && d.udid !== udid) simctl(["shutdown", d.udid], true);
  simctl(["boot", udid], true);
  // `bootstatus -b` can wait forever for "boot finished" on a simulator that is up and running apps
  // (2026-12-07, blocker 17: 8 h 40 min on an iPhone 15 whose launchd answered). Wait at most 5 min,
  // then go on if launchd answers.
  const st = spawnSync("xcrun", ["simctl", "bootstatus", udid, "-b"], {
    stdio: "ignore",
    timeout: 300_000,
  });
  if (st.status === 0) return;
  const up = spawnSync("xcrun", ["simctl", "spawn", udid, "launchctl", "print", "system"], {
    stdio: "ignore",
    timeout: 30_000,
  });
  if (up.status !== 0) throw new Error(`simulator ${udid} did not finish booting`);
  log(`bootstatus did not report boot finished in 5 min; launchd answers, going on`);
}

function shutdownAll(): void {
  simctl(["shutdown", "all"], true);
}

function enroll(udid: string, on: boolean): void {
  simctl(
    ["spawn", udid, "notifyutil", "-s", "com.apple.BiometricKit.enrollmentChanged", on ? "1" : "0"],
    true,
  );
  simctl(["spawn", udid, "notifyutil", "-p", "com.apple.BiometricKit.enrollmentChanged"], true);
}

// ---------- flows ----------

type Part =
  | { kind: "seg"; yaml: string; empty: boolean }
  | { kind: "marker"; text: string; seed: boolean };
interface Parsed {
  header: string;
  parts: Part[];
}

function parseFlow(text: string): Parsed {
  const lines = text.split("\n");
  const sep = lines.indexOf("---");
  const header = lines.slice(0, sep + 1).join("\n");
  const body = lines.slice(sep + 1);
  const parts: Part[] = [];
  let cur: string[] = [];
  let sawCommand = false;
  const flush = () => {
    const empty = !cur.some((l) => l.startsWith("- "));
    if (!empty) sawCommand = true;
    parts.push({ kind: "seg", yaml: cur.join("\n"), empty });
    cur = [];
  };
  for (let i = 0; i < body.length; i++) {
    const l = body[i] as string;
    if (l.startsWith("# RUNNER:")) {
      flush();
      let t = l.slice("# RUNNER:".length);
      while (i + 1 < body.length && /^#(?! RUNNER:)/.test(body[i + 1] as string)) {
        i++;
        t += ` ${(body[i] as string).replace(/^#\s?/, "")}`;
      }
      parts.push({ kind: "marker", text: t.trim(), seed: !sawCommand });
    } else cur.push(l);
  }
  flush();
  return { header, parts };
}

type Act =
  | { t: "code"; who: 1 | 2 }
  | { t: "link" }
  | { t: "wait60" }
  | { t: "paste"; v: "INVITE_URL" | "INVITE_URL_NEW" | "ADMIN_INVITE_URL" }
  | { t: "bio"; kind: "match" | "nomatch" }
  | { t: "session"; who: 1 | 2; lock: boolean }
  | { t: "api" };

function classify(text: string): Act {
  if (SESSION_MARKER.test(text))
    return { t: "session", who: /for \$EMAIL2/.test(text) ? 2 : 1, lock: /lock on/i.test(text) };
  if (/simctl pbpaste/i.test(text) && /ADMIN_INVITE_URL/.test(text))
    return { t: "paste", v: "ADMIN_INVITE_URL" };
  if (/simctl pbpaste/i.test(text))
    return { t: "paste", v: /INVITE_URL_NEW/.test(text) ? "INVITE_URL_NEW" : "INVITE_URL" };
  if (/biometric|Face ID prompt|prompt is up/i.test(text))
    return { t: "bio", kind: /NON-MATCH/i.test(text) ? "nomatch" : "match" };
  if (/wait until 60 s/i.test(text)) return { t: "wait60" };
  if (/take the link/i.test(text)) return { t: "link" };
  if (/read the .*code for \$EMAIL2/i.test(text)) return { t: "code", who: 2 };
  if (/read the .*code for \$EMAIL\b/i.test(text)) return { t: "code", who: 1 };
  return { t: "api" };
}

// ---------- maestro ----------

const MAESTRO_ENV = {
  MAESTRO_CLI_NO_ANALYTICS: "1",
  MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: "true",
  JAVA_HOME: process.env.JAVA_HOME ?? "/opt/homebrew/opt/openjdk@21",
};

async function maestro(
  udid: string,
  file: string,
  env: Record<string, string>,
  tag: string,
): Promise<{ ok: boolean; secs: number }> {
  const t0 = Date.now();
  const a = ["--udid", udid, "test", "--debug-output", join(LOGS, tag), "--flatten-debug-output"];
  for (const [k, v] of Object.entries(env)) a.push("-e", `${k}=${v}`);
  a.push(file);
  const fd = openSync(join(LOGS, `${tag}.log`), "a");
  const code = await new Promise<number | null>((resolve) => {
    const child = spawn("maestro", a, {
      cwd: dirname(file), // takeScreenshot writes relative to here
      env: { ...process.env, ...MAESTRO_ENV },
      stdio: ["ignore", fd, fd],
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), 6 * 60_000);
    child.on("close", (c) => {
      clearTimeout(timer);
      resolve(c);
    });
  });
  closeSync(fd);
  if (env.SESSION_LINK) scrubSessionToken(tag);
  if (code === 0 && !flag("keep-logs")) pruneDebugOutput(tag);
  return { ok: code === 0, secs: secs(t0) };
}

/**
 * A passed run keeps its screenshots and its summary log (`<tag>.log`); the driver's debug logs, about 99% of the
 * folder's size, are read only to explain a failure (013 retro: 6.2 GB across the latest run of every flow).
 * `--keep-logs` keeps everything.
 */
function pruneDebugOutput(tag: string): void {
  const walk = (p: string): void => {
    let entries: import("node:fs").Dirent[];
    try {
      entries = readdirSync(p, { withFileTypes: true });
    } catch {
      return; // no debug folder
    }
    for (const e of entries) {
      const f = join(p, e.name);
      if (e.isDirectory()) walk(f);
      else if (!/\.(png|jpe?g)$/i.test(e.name)) rmSync(f, { force: true });
    }
  };
  walk(join(LOGS, tag));
}

/** Maestro echoes the resolved `openLink` URL into its log and debug output: blank the refresh token there. */
function scrubSessionToken(tag?: string): void {
  const walk = (p: string): string[] => {
    try {
      return readdirSync(p, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(join(p, e.name)) : [join(p, e.name)],
      );
    } catch {
      return []; // not a directory
    }
  };
  const files =
    tag === undefined ? walk(LOGS) : [join(LOGS, `${tag}.log`), ...walk(join(LOGS, tag))];
  for (const f of files) {
    if (/\.(png|jpe?g|gif|mp4|mov)$/i.test(f)) continue; // screenshots and recordings hold no link text
    try {
      const text = readFileSync(f, "utf8");
      const out = text.replace(/(e2e\/session\?rt=)[A-Za-z0-9_-]+/g, "$1<redacted>");
      if (out !== text) writeFileSync(f, out);
    } catch {
      // unreadable: nothing to scrub
    }
  }
}

function workdir(udid: string): string {
  const d = join(CACHE, "run", udid);
  mkdirSync(d, { recursive: true });
  const lib = join(d, "_lib");
  if (!existsSync(lib)) symlinkSync(join(FLOWS, "_lib"), lib);
  return d;
}

// ---------- results ----------

interface Result {
  pass: string;
  device: string;
  flow: string;
  ok: boolean;
  attempts: number;
  secs: number;
  note?: string;
}

let totp: { forget: (udid: string) => void } | undefined;

async function runFlow(
  pass: Pass,
  udid: string,
  h: Harness,
  mail: Mailpit,
  file: string,
  variant?: string,
): Promise<Result> {
  const base = file.replace(/\.yaml$/, "");
  const name = variant ? `${base}[${variant}]` : base;
  const parsed = parseFlow(readFileSync(join(FLOWS, file), "utf8"));
  const dir = workdir(udid);
  const t0 = Date.now();
  const attempts = flag("no-retry") ? 1 : 2;
  let note = "";
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const tag = `${pass.id}__${name.replace(/[^a-z0-9-]/gi, "_")}__a${attempt}`;
    rmSync(join(LOGS, `${tag}.log`), { force: true });
    // Maestro adds a "-N" folder per run when the debug folder exists; keep only this attempt's output.
    rmSync(join(LOGS, tag), { recursive: true, force: true });
    const plan = planFor(base);
    const c: Ctx = {
      h,
      mail,
      udid,
      scheme: SCHEME,
      linksHost: LINKS_HOST,
      env: {
        TOTP_URL: `http://127.0.0.1:${HELPER_PORT}/totp/${udid}`,
        // "true" on the accessibility text sizes (xxxl-se): a flow can take another tap path where rows outgrow the screen.
        LARGEST_TEXT: String(pass.contentSize.startsWith("accessibility")),
      },
      copied: {},
      s: {} as State,
      variant,
      cancelFaceId: async () => {
        const f = join(workdir(udid), "cancel-faceid.yaml");
        writeFileSync(f, `appId: ${BUNDLE_ID}\n---\n- tapOn: "Cancel"\n`);
        await maestro(udid, f, {}, `${pass.id}__cancel`);
      },
      pasteboard: () => (simctl(["pbpaste", udid]).stdout as string).trim(),
    };
    const mailReads: Record<string, number> = {};
    const lastMail: Record<string, number> = {};
    let apiIdx = 0;
    let segNo = 0;
    try {
      totp?.forget(udid);
      spawnSync("xcrun", ["simctl", "pbcopy", udid], {
        input: "",
        stdio: ["pipe", "ignore", "ignore"],
      });
      enroll(udid, plan.enroll === true);
      await plan.seed(c);
      let failed = false;
      for (const part of parsed.parts) {
        if (part.kind === "seg") {
          if (part.empty) continue;
          segNo++;
          const f = join(dir, `${base}.${segNo}.yaml`);
          writeFileSync(f, `${parsed.header}\n${part.yaml}\n`);
          const r = await maestro(udid, f, c.env, tag);
          log(`  ${name} seg ${segNo}: ${r.ok ? "ok" : "FAILED"} (${r.secs}s)`);
          if (!r.ok) {
            failed = true;
            note = `segment ${segNo}`;
            break;
          }
        } else if (!part.seed || classify(part.text).t === "session") {
          const act = classify(part.text);
          switch (act.t) {
            case "session": {
              const addr = act.who === 2 ? c.env.EMAIL2 : c.env.EMAIL;
              // Personas sit on `c.s` itself (ida, hal, coach) or in `c.s.people` (the spec's named staff, 006/007).
              const people = (c.s.people ?? {}) as Record<string, unknown>;
              const who = [...Object.values(c.s), ...Object.values(people)].find(
                (v): v is Persona => v instanceof Persona && v.email === addr,
              );
              if (!who) throw new Error("session link: the plan has no persona for that address");
              // Handed to Maestro through its env only; no log line carries it.
              c.env.SESSION_LINK = await h.sessionLink(who, { lock: act.lock });
              break;
            }
            case "code": {
              const addr = act.who === 2 ? c.env.EMAIL2 : c.env.EMAIL;
              if (!addr) throw new Error("flow needs an address the plan did not set");
              mailReads[addr] = (mailReads[addr] ?? 0) + 1;
              c.env[act.who === 2 ? "CODE2" : "CODE"] = await mail.code(addr, mailReads[addr]);
              lastMail[addr] = Date.now();
              break;
            }
            case "link": {
              const addr = c.env.EMAIL as string;
              mailReads[addr] = (mailReads[addr] ?? 0) + 1;
              c.env.MAGIC_LINK = await mail.magicLink(addr, SCHEME, mailReads[addr]);
              break;
            }
            case "wait60": {
              const addr = c.env.EMAIL as string;
              const until = (lastMail[addr] ?? Date.now()) + 62_000;
              if (until > Date.now()) await sleep(until - Date.now());
              break;
            }
            case "paste": {
              if (act.v === "ADMIN_INVITE_URL") {
                const url = c.pasteboard();
                if (!new RegExp(`^${SCHEME}://a#t=[A-Za-z0-9_-]{43}$`).test(url))
                  throw new Error("the copied admin link has the wrong shape");
                c.copied.ADMIN_INVITE_URL = url;
                c.env.ADMIN_INVITE_URL = url;
                break;
              }
              const url = c.pasteboard();
              if (!new RegExp(`^${SCHEME}://i#t=[A-Za-z0-9_-]{43}$`).test(url))
                throw new Error("the copied link has the wrong shape");
              if (act.v === "INVITE_URL_NEW" && url === c.env.INVITE_URL)
                throw new Error("Share again did not rotate the link");
              c.env[act.v] = url;
              break;
            }
            case "bio":
              if (!plan.biometric)
                throw new Error("flow has a biometric step but the plan has no handler");
              await plan.biometric(c, act.kind);
              break;
            case "api": {
              const check = plan.checks?.[apiIdx++];
              if (!check) throw new Error(`no handler for runner step: ${part.text.slice(0, 50)}`);
              await check(c);
              break;
            }
          }
        }
      }
      if (!failed)
        return {
          pass: pass.id,
          device: pass.device,
          flow: name,
          ok: true,
          attempts: attempt,
          secs: secs(t0),
        };
    } catch (e) {
      note = `runner: ${(e as Error).message.slice(0, 160)}`;
      log(`  ${name}: ${note}`);
    }
    log(`  ${name}: attempt ${attempt} failed (${note})`);
  }
  return {
    pass: pass.id,
    device: pass.device,
    flow: name,
    ok: false,
    attempts,
    secs: secs(t0),
    note,
  };
}

// ---------- main ----------

// ---------- two-simulator run (US2 independent test, T056) ----------

/** Runs a two-device step file as segments: a `# RUNNER:` marker calls `onMarker` between them. */
async function runSteps(
  udid: string,
  file: string,
  env: Record<string, string>,
  tag: string,
  onMarker: (text: string) => Promise<void>,
): Promise<number> {
  const parsed = parseFlow(readFileSync(file, "utf8"));
  const dir = workdir(udid);
  let n = 0;
  const t0 = Date.now();
  for (const part of parsed.parts) {
    if (part.kind === "marker") {
      await onMarker(part.text);
      continue;
    }
    if (part.empty) continue;
    n++;
    const f = join(dir, `${tag}.${n}.yaml`);
    writeFileSync(f, `${parsed.header}\n${part.yaml}\n`);
    const r = await maestro(udid, f, env, tag);
    log(`  ${tag} seg ${n}: ${r.ok ? "ok" : "FAILED"} (${r.secs}s)`);
    if (!r.ok) throw new Error(`${tag} segment ${n} failed`);
  }
  return secs(t0);
}

async function twoDevice(h: Harness, mail: Mailpit, app: string): Promise<boolean> {
  const dirTD = join(ROOT, "e2e/two-device");
  const A = simulatorFor("iPhone 15");
  const B = simulatorFor("iPhone SE (3rd generation)");
  for (const u of [A, B]) {
    bootOnly(u, false);
    simctl(["ui", u, "appearance", "light"]);
    simctl(["ui", u, "content_size", "large"], true);
    simctl(["install", u, app]);
    enroll(u, false);
  }
  const alice = await h.adult(h.email("alice"), { first: "Alice", last: "Rivera" });
  const child = await h.createChild(alice);
  const env: Record<string, string> = { EMAIL: alice.email, EMAIL2: h.email("carla") };
  const steps: Record<string, number> = {};
  const t0 = Date.now();
  const marker = (who: "EMAIL" | "EMAIL2") => async () => {
    const code = await mail.code(env[who] as string, 1);
    env[who === "EMAIL" ? "CODE" : "CODE2"] = code;
  };
  steps["iPhone 15: Alice invites Carla"] = await runSteps(
    A,
    join(dirTD, "alice-1-invite.yaml"),
    env,
    "td-alice-1",
    marker("EMAIL"),
  );
  const url = (simctl(["pbpaste", A]).stdout as string).trim();
  if (!new RegExp(`^${SCHEME}://i#t=[A-Za-z0-9_-]{43}$`).test(url))
    throw new Error("the copied link has the wrong shape");
  env.INVITE_URL = url;
  steps["iPhone SE: Carla opens the link, signs up, accepts"] = await runSteps(
    B,
    join(dirTD, "carla-1-accept.yaml"),
    env,
    "td-carla-1",
    marker("EMAIL2"),
  );
  const carla = await h.existing(env.EMAIL2 as string, { first: "Carla", last: "Mendes" });
  const before = await carla.get(`/v1/children/${child.id}`);
  steps["iPhone 15: Alice confirms from Activity"] = await runSteps(
    A,
    join(dirTD, "alice-2-confirm.yaml"),
    env,
    "td-alice-2",
    async () => {},
  );
  steps["iPhone SE: Carla sees the child"] = await runSteps(
    B,
    join(dirTD, "carla-2-sees-child.yaml"),
    env,
    "td-carla-2",
    async () => {},
  );
  const after = await carla.get<{ can: Record<string, boolean> }>(`/v1/children/${child.id}`);
  const ok = before.status === 404 && after.status === 200 && after.body.can.invite === false;
  const md = [
    "# two-device run",
    "",
    `- before confirmation, Carla's GET of the child: ${before.status} (expected 404)`,
    `- after confirmation: ${after.status} (expected 200), can.invite=${String(after.body.can?.invite)}`,
    ...Object.entries(steps).map(([k, v]) => `- ${k}: ${v}s`),
    `- total: ${secs(t0)}s`,
    `- result: ${ok ? "pass" : "FAIL"}`,
  ].join("\n");
  mkdirSync(join(CACHE, "results"), { recursive: true });
  writeFileSync(join(CACHE, "results/two-device.md"), md);
  console.log(md);
  return ok;
}

async function main(): Promise<number> {
  const tAll = Date.now();
  // Keep the Mac awake while the runner lives: a sleeping machine stalls simulators and inflates timings.
  spawn("caffeinate", ["-dimsu", "-w", String(process.pid)], {
    stdio: "ignore",
    detached: true,
  }).unref();
  const timings: Record<string, number | string> = {};
  const only = opt("only")?.split(",");
  const list = (v: string | undefined) => (v ? v.split(",").filter(Boolean) : undefined);
  const envFlows = list(process.env.E2E_FLOWS);
  const passSel = opt("pass")?.split(",") ?? list(process.env.E2E_PASSES);
  const parallel = flag("parallel");
  const allFlows = readdirSync(FLOWS)
    .filter((f) => f.endsWith(".yaml"))
    .sort();
  const selected = (ps: Pass[]) =>
    selectRuns(allFlows, ps, { flows: envFlows, passes: passSel, only, all: ALL });
  const filtered = ALL_PASSES.filter((p) => !passSel || passSel.includes(p.id));
  if (flag("list")) {
    const runs = selected(ALL_PASSES);
    for (const p of envFlows
      ? filtered.filter((p) => runs.some((r) => r.pass === p.id))
      : filtered) {
      const fl = runs.find((r) => r.pass === p.id)?.flows ?? [];
      console.log(`${p.id} (${fl.length}): ${fl.map((f) => f.replace(/\.yaml$/, "")).join(" ")}`);
    }
    return 0;
  }
  const runsByPass = new Map(selected(ALL_PASSES).map((r) => [r.pass, r.flows]));
  const passes = envFlows ? filtered.filter((p) => runsByPass.has(p.id)) : filtered;
  if (envFlows && passes.length === 0) {
    log(
      `E2E_FLOWS selected zero runs (flows: ${envFlows.join(",")}; passes: ${passSel?.join(",") ?? "all"})`,
    );
    return 1;
  }

  const stack = ensureStack();
  if (!flag("skip-reset")) {
    log("resetting the database");
    const t = Date.now();
    run("pnpm", ["exec", "supabase", "db", "reset"], { logFile: join(LOGS, "db-reset.log") });
    timings.dbResetSecs = secs(t);
  }
  const { proc: api } = await startApi(stack);
  const h = new Harness(stack, API_BASE, stack.dbUrl);
  const mail = new Mailpit({ baseUrl: stack.mailpitUrl });
  const helper = startTotpHelper(HELPER_PORT, (u) =>
    (simctl(["pbpaste", u], true).stdout as string).trim(),
  );
  totp = { forget: (u) => helper.forget(u) };
  const results: Result[] = [];
  const flowsPerPass: Record<string, number> = {};
  let app = "";
  try {
    const firstDevice = passes[0]?.device ?? "iPhone 15";
    if (!flag("skip-build")) {
      const derived = join(CACHE, "derived");
      const cold = !existsSync(derived);
      log(`building the e2e app (${cold ? "cold" : "warm"})`);
      const t = Date.now();
      const buildUdid = simulatorFor(firstDevice);
      const fd = openSync(join(LOGS, "build.log"), "w");
      const out = spawnSync("bash", [join(ROOT, "e2e/runner/build-ios.sh"), buildUdid], {
        cwd: ROOT,
        stdio: ["ignore", "pipe", fd],
        encoding: "utf8",
      });
      closeSync(fd);
      if (out.status !== 0) throw new Error(`the app build failed; see ${join(LOGS, "build.log")}`);
      app = (out.stdout as string).trim().split("\n").pop() as string;
      timings[cold ? "buildColdSecs" : "buildWarmSecs"] = secs(t);
    } else {
      const base = join(CACHE, "derived/Build/Products/Release-iphonesimulator");
      app = join(base, readdirSync(base).find((f) => f.endsWith(".app")) as string);
    }
    log("build ready");
    if (flag("two-device")) return (await twoDevice(h, mail, app)) ? 0 : 1;

    const runPass = async (pass: Pass): Promise<void> => {
      const tPass = Date.now();
      const udid = simulatorFor(pass.device);
      log(`pass ${pass.id}: booting ${pass.device}`);
      bootOnly(udid, !parallel);
      simctl(["ui", udid, "appearance", pass.appearance]);
      simctl(["ui", udid, "content_size", pass.contentSize], true);
      simctl(["install", udid, app]);
      const warm = join(dir0(), "warmup.yaml");
      const wd = workdir(udid);
      writeFileSync(join(wd, "warmup.yaml"), readFileSync(warm, "utf8"));
      let w = await maestro(udid, join(wd, "warmup.yaml"), {}, `${pass.id}__warmup`);
      if (!w.ok) w = await maestro(udid, join(wd, "warmup.yaml"), {}, `${pass.id}__warmup2`);
      if (!w.ok) log(`pass ${pass.id}: warm-up failed twice; continuing`);
      const flows = runsByPass.get(pass.id) ?? [];
      flowsPerPass[pass.id] = 0;
      for (const f of flows) {
        const variants = planFor(f.replace(/\.yaml$/, "")).variants;
        for (const v of variants ?? [undefined]) {
          const r = await runFlow(pass, udid, h, mail, f, v);
          results.push(r);
          flowsPerPass[pass.id] = (flowsPerPass[pass.id] ?? 0) + 1;
          log(`${r.ok ? "PASS" : "FAIL"} ${pass.id} ${r.flow} (${r.secs}s, attempt ${r.attempts})`);
        }
      }
      timings[`pass:${pass.id}`] = secs(tPass);
      simctl(["shutdown", udid], true);
    };
    if (parallel) await Promise.all(passes.map(runPass));
    else for (const pass of passes) await runPass(pass);
  } finally {
    api.kill("SIGTERM");
    helper.server.close();
    await h.close();
    shutdownAll();
  }
  timings.totalSecs = secs(tAll);
  const failed = results.filter((r) => !r.ok);
  // A pass whose match pattern selected nothing must not pass silently. With an --only filter a pass
  // may legitimately have none, so then the run as a whole must have run something.
  const emptyPasses =
    only || envFlows
      ? results.length === 0
        ? passes.map((p) => p.id)
        : []
      : passes.filter((p) => (flowsPerPass[p.id] ?? 0) === 0).map((p) => p.id);
  for (const id of emptyPasses) log(`pass ${id} ran zero flows`);
  const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
  const selection =
    envFlows || passSel
      ? { mode: process.env.E2E_MODE ?? null, flows: envFlows ?? null, passes: passSel ?? null }
      : null;
  const out = join(CACHE, "results");
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, "summary.json"),
    JSON.stringify(
      {
        commit,
        selection,
        timings,
        results: results.map((r) => ({ ...r, flaky: r.ok && r.attempts > 1 })),
      },
      null,
      2,
    ),
  );
  const md = [
    "# e2e summary",
    "",
    "| pass | flow | result | attempts | secs |",
    "|---|---|---|---|---|",
    ...results.map(
      (r) =>
        `| ${r.pass} | ${r.flow} | ${r.ok ? "pass" : `FAIL ${r.note ?? ""}`} | ${r.attempts} | ${r.secs} |`,
    ),
    "",
    ...Object.entries(timings).map(([k, v]) => `- ${k}: ${v}`),
  ].join("\n");
  writeFileSync(join(out, "summary.md"), md);
  console.log(md);
  log(
    failed.length === 0
      ? `all ${results.length} flow runs passed`
      : `${failed.length} of ${results.length} flow runs FAILED`,
  );
  return failed.length === 0 && emptyPasses.length === 0 ? 0 : 1;
}

function dir0(): string {
  return dirname(fileURLToPath(import.meta.url));
}

// The refresh token must not outlive an aborted run: scrub every log on a throw and on SIGINT/SIGTERM too.
for (const [sig, code] of [
  ["SIGINT", 130],
  ["SIGTERM", 143],
] as const)
  process.on(sig, () => {
    shutdownAll();
    scrubSessionToken();
    process.exit(code);
  });

main()
  .then(
    (code) => code,
    (e) => {
      console.error(`e2e runner error: ${(e as Error).message}`);
      shutdownAll();
      return 2;
    },
  )
  .finally(scrubSessionToken)
  .then((code) => process.exit(code));
