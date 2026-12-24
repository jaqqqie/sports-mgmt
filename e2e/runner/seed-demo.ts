/**
 * Local demo seed (dev tooling, not a product feature; docs/demo-data.md).
 *
 *   pnpm --filter @sm/e2e seed:demo [--reset] [--serve | --stop]
 *   pnpm --filter @sm/e2e seed:demo --serve-only      (the API only, on data seeded earlier)
 *
 * Starts the local Supabase stack when it is down, builds and starts the API with the FAKE Stripe gateway, and builds
 * the "Boerne Youth Chargers" world through the public API, the same way the e2e plans do (harness.ts). `--reset` runs
 * `supabase db reset` first; without it the seed refuses when the demo accounts already exist. `--serve` keeps the API
 * running afterwards (the fake gateway lives in the API's memory, so only that process can take a demo card payment or
 * refund); `--stop` also stops the local stack. Everything is fake: addresses are `@example.com`, no real Stripe call.
 *
 * Hosted staging (docs/staging.md step 8): `seed:demo --target staging --yes [--real-admin a@x.com,b@x.com] [--real-parent c@x.com]`.
 * It writes the same world to the hosted Supabase project through the hosted API, from STAGING_* variables
 * (deploy/staging/seed.env.example). It never resets, never starts a stack, refuses without `--yes`, refuses addresses on this
 * machine, and refuses when the demo data is already there. The fake Stripe steps are skipped (staging runs Stripe test mode,
 * connected by an admin in the app). Each real adult becomes a guardian of Leo and Sofia; `--real-admin` adults are also org
 * co-admins. Those addresses exist only on the command line, never in a file in the repo.
 */
import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process";
import { closeSync, mkdirSync, openSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { demoPdf } from "./demo-pdf.ts";
import { Harness, type Persona, rand, type StackEnv } from "./harness.ts";
import { addDays } from "./plans-004.ts";
import { dobForAge, registerAs } from "./plans-009.ts";
import { payByCard } from "./plans-013.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, "");
const CACHE = process.env.E2E_CACHE ?? join(ROOT, ".e2e");
const API_PORT = Number(process.env.DEMO_API_PORT ?? 8787);
let API_BASE = `http://127.0.0.1:${API_PORT}`;
const LINKS_HOST = "links.example.invalid";
const SB_EXCLUDE =
  "studio,imgproxy,storage-api,realtime,edge-runtime,logflare,vector,supavisor,postgrest,postgres-meta";
const FEE_CENTS = 15000;
const args = process.argv.slice(2);
const flag = (n: string) => args.includes(`--${n}`);
/** Every value of a repeatable or comma-separated option: `--real-admin a@x.com,b@x.com --real-admin c@x.com`. */
function listOpt(name: string): string[] {
  const out: string[] = [];
  args.forEach((a, i) => {
    if (a === `--${name}`) out.push(...(args[i + 1] ?? "").split(","));
    else if (a.startsWith(`--${name}=`)) out.push(...a.slice(name.length + 3).split(","));
  });
  return out.map((s) => s.trim()).filter((s) => s !== "");
}
const optValue = (n: string): string | undefined => {
  const i = args.indexOf(`--${n}`);
  return i >= 0
    ? args[i + 1]
    : (args.find((a) => a.startsWith(`--${n}=`)) ?? "").slice(n.length + 3) || undefined;
};
/** 047: a family's answers, all invented. Items left out are "Not given". */
type Family = { items: Record<string, unknown>; answers: Record<string, unknown> };
const ORTEGA: Family = {
  items: {
    address: {
      line1: "12 Example Oak Lane",
      line2: null,
      city: "Boerne",
      state: "TX",
      zip: "78006",
    },
    contact_1: { name: "Elena Ortega", relationship: "Grandmother", phone: "+18305550141" },
    contact_2: { name: "Marco Ortega", relationship: "Uncle", phone: "+18305550142" },
    health: {
      nothing: false,
      note: "Peanut allergy. Carries an EpiPen in the front pocket of the bag.",
    },
    school: { school: "Example Creek Elementary", district: "Example ISD" },
    doctor: { name: "Dr. Example", phone: "+18305550143" },
  },
  answers: { jersey: "ym", pants: "ym", headIn: 21.5 },
};
const BROOKS: Family = {
  items: {
    address: {
      line1: "48 Sample Ridge",
      line2: "Apt 3",
      city: "Boerne",
      state: "TX",
      zip: "78006",
    },
    contact_1: { name: "June Brooks", relationship: "Aunt", phone: "+18305550151" },
    health: { nothing: true, note: null },
  },
  answers: { jersey: "ys" },
};

/** 048: an invented family whose health note is cleared again after the sign-up, which the coach sees as "Not given". */
const GARZA: Family = {
  items: {
    address: {
      line1: "7 Placeholder Court",
      line2: null,
      city: "Boerne",
      state: "TX",
      zip: "78006",
    },
    contact_1: { name: "Pilar Garza", relationship: "Aunt", phone: "+18305550161" },
    health: { nothing: true, note: null },
  },
  answers: { jersey: "ym" },
};

/** Saves a child's details, then returns what the sign-up sends: every child item asked, at the version just saved. */
async function saveFamily(parent: Persona, childId: string, family: Family) {
  const items = Object.fromEntries(
    Object.entries(family.items).map(([k, value]) => [k, { version: null, value }]),
  );
  const saved = await parent.call<{ items: Record<string, { version: number } | null> }>(
    "PUT",
    `/v1/children/${childId}/details`,
    { items },
  );
  check(saved.status === 200, `save details answered ${saved.status}`);
  const seen = Object.fromEntries(
    ["address", "contact_1", "contact_2", "health", "school", "doctor"].map((k) => [
      k,
      saved.body.items[k]?.version ?? null,
    ]),
  );
  return { questionsVersion: 1, seen, addressWithheld: false, answers: family.answers };
}

/** 049: the demo club's papers. The texts are invented and are no legal advice. */
const WAIVERS = [
  { kind: "concussion", title: "Concussion information", childSigns: true, amountCents: null },
  { kind: "liability", title: "Participation agreement", childSigns: true, amountCents: null },
  { kind: "photo", title: "Photo release", childSigns: false, amountCents: null },
  { kind: "equipment", title: "Equipment return", childSigns: false, amountCents: 25000 },
] as const;

async function addWaivers(admin: Persona, orgId: string, seasonId: string): Promise<void> {
  const base = `/v1/admin/orgs/${orgId}`;
  for (const w of WAIVERS) {
    const pdf = demoPdf(w.title, [
      "DEMO ONLY. This is not a real waiver and has no legal effect.",
      "Boerne Youth Chargers, Fall 2027.",
      "A real club adds its own PDF here, from its lawyer or insurer.",
    ]);
    const res = await fetch(`${API_BASE}${base}/waiver-files`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${admin.token}`,
        "Content-Type": "application/pdf",
        "X-File-Name": encodeURIComponent(`${w.title}.pdf`),
      },
      body: pdf as Uint8Array<ArrayBuffer>,
    });
    check(res.status === 201, `waiver upload answered ${res.status}`);
    const { fileId } = (await res.json()) as { fileId: string };
    const set = await admin.call("PUT", `${base}/seasons/${seasonId}/waivers/${w.kind}`, {
      expectedVersion: 0,
      fileId,
      childSigns: w.childSigns,
      amountCents: w.amountCents,
    });
    check(set.status === 200, `set waiver answered ${set.status}`);
  }
}

/** Opens every paper as the app does, then signs all but the photo release, with the child "too young to sign". */
async function signWaivers(parent: Persona, code: string, typedName: string) {
  type Paper = { kind: string; fileId: string; childSigns: boolean; amountCents: number | null };
  const page = await parent.post<{ waivers: Paper[] }>("/v1/registration-links/lookup", { code });
  check(page.status === 200, `link lookup answered ${page.status}`);
  const papers = [];
  for (const { kind, fileId, childSigns, amountCents } of page.body.waivers) {
    const opened = await parent.post("/v1/registration-links/waiver", { code, fileId });
    check(opened.status === 200, `opening a waiver answered ${opened.status}`);
    const signed = kind !== "photo";
    papers.push({
      kind,
      fileId,
      childAsked: childSigns,
      amountCents,
      answer: signed ? "signed" : "declined",
      typedName: signed ? typedName : null,
      childTypedName: null,
      childTooYoung: signed && childSigns,
    });
  }
  return { wordingVersion: "waiver.sign.v1", papers };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const say = (m: string) => console.log(m);

function fail(msg: string): never {
  console.error(`\nseed-demo: ${msg}`);
  process.exit(1);
}

function check(cond: unknown, what: string): asserts cond {
  if (!cond) throw new Error(`check failed: ${what}`);
}

// ---------- the stack and the API ----------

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

function sh(cmd: string, a: string[]): void {
  const r = spawnSync(cmd, a, { cwd: ROOT, stdio: ["ignore", "ignore", "pipe"], encoding: "utf8" });
  if (r.status !== 0) fail(`${cmd} ${a.join(" ")} failed:\n${r.stderr}`);
}

function ensureStack(): StackEnv {
  let s = stackStatus();
  if (!s) {
    say("starting the local Supabase stack (needs Docker running) ...");
    sh("pnpm", ["exec", "supabase", "start", "-x", SB_EXCLUDE]);
    s = stackStatus();
  }
  if (!s?.API_URL || !s.DB_URL || !s.SECRET_KEY || !s.MAILPIT_URL)
    fail("could not read the local Supabase status (is Docker running?)");
  return {
    apiUrl: s.API_URL,
    dbUrl: s.DB_URL,
    secretKey: s.SECRET_KEY,
    publishableKey: (s.PUBLISHABLE_KEY ?? s.ANON_KEY) as string,
    mailpitUrl: s.MAILPIT_URL,
  };
}

async function startApi(stack: StackEnv): Promise<ChildProcess> {
  try {
    await fetch(`${API_BASE}/healthz`);
    fail(`something already listens on port ${API_PORT}: stop that API and run again`);
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("seed-demo")) throw e;
  }
  const owner = new Harness(stack, API_BASE, stack.dbUrl);
  const pw = rand(24);
  await owner.sql(`alter role api_service with login password '${pw}'`);
  await owner.close();
  const u = new URL(stack.dbUrl);
  u.username = "api_service";
  u.password = pw;
  say("building the API ...");
  sh("pnpm", ["--filter", "@sm/api", "build"]);
  mkdirSync(CACHE, { recursive: true });
  const log = join(CACHE, "demo-api.log");
  const fd = openSync(log, "w");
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
      LINKS_HOST,
      APP_SCHEME: "sportsmgmt",
      APP_DISPLAY_NAME: "Sports",
      APPLE_TEAM_ID: "ABCDE12345",
      IOS_BUNDLE_ID: "com.example.sportsmgmt",
      ANDROID_PACKAGE: "com.example.sportsmgmt",
      ANDROID_SHA256_FINGERPRINTS: "00:11:22",
      PUSH_SENDER: "fake",
      STRIPE_MODE: "fake",
      STRIPE_RETURN_BASE_URL: API_BASE,
    },
  });
  closeSync(fd);
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${API_BASE}/healthz`)).ok) return proc;
    } catch {}
    await sleep(500);
  }
  proc.kill();
  fail(`the API did not become healthy; see ${log}`);
}

// ---------- the world ----------

const DOMAIN = "example.com";
const mail = (first: string, last: string) => `${first}.${last}@${DOMAIN}`.toLowerCase();
const name = (first: string, last: string) => ({ first, last });

const DIVISIONS = [
  { name: "K–2nd", rangeFrom: 0, rangeTo: 2, weightLimitLb: 75 },
  { name: "3rd–4th", rangeFrom: 3, rangeTo: 4, weightLimitLb: 100 },
  { name: "5th", rangeFrom: 5, rangeTo: 5, weightLimitLb: 120 },
  { name: "6th", rangeFrom: 6, rangeTo: 6, weightLimitLb: 130 },
];

interface Row {
  who: string;
  email: string;
  role: string;
  sees: string;
}

interface RealAdult {
  email: string;
  first: string;
  last: string;
}
interface SeedOptions {
  /** Hosted staging: real Stripe (test mode) is connected by an admin in the app, so the seed skips the fake gateway steps. */
  staging: boolean;
  realAdmins: RealAdult[];
  realParents: RealAdult[];
}

/** `jane.doe@x.com` is Jane; `jane@x.com:Jane Doe` names both. The address only ever comes from the command line. */
function realAdult(spec: string, fallbackLast: string): RealAdult {
  const [email, given] = spec.split(":", 2) as [string, string | undefined];
  const lower = email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(lower)) fail(`not an email address: ${spec}`);
  if (given?.trim()) {
    const [first, ...rest] = given.trim().split(/\s+/);
    return { email: lower, first: first as string, last: rest.join(" ") || fallbackLast };
  }
  const chunk =
    (lower.split("@")[0] as string).split(/[^a-z]+/).find((c) => c.length > 1) ?? "Beta";
  return { email: lower, first: chunk[0]?.toUpperCase() + chunk.slice(1), last: fallbackLast };
}

async function seed(h: Harness, opts: SeedOptions): Promise<{ rows: Row[] }> {
  const rows: Row[] = [];
  const add = (p: Persona, role: string, sees: string) =>
    rows.push({ who: `${p.firstName} ${p.lastName}`, email: p.email, role, sees });

  // The season is next year's fall when this year's registration window has passed.
  const today0 = new Date().toISOString().slice(0, 10);
  const year =
    today0 > `${new Date().getUTCFullYear()}-05-31`
      ? new Date().getUTCFullYear() + 1
      : new Date().getUTCFullYear();
  const startDate = `${Math.max(year, 2027)}-08-03`;
  const Y = startDate.slice(0, 4);
  const endDate = `${Y}-11-14`;
  const closeDate = `${Y}-07-15`;
  const ageAsOf = addDays(startDate, 30);
  const SEASON = `Fall ${Y}`;

  say("creating the organization, admins and coaches ...");
  const league = await h.createLeague("Hill Country Youth Football League");
  const orgId = await h.createOrg(league, "Boerne Youth Chargers");
  const dana = await h.firstAdmin(orgId, mail("dana", "whitfield"), name("Dana", "Whitfield"));
  const marcus = await h.adult(mail("marcus", "reyes"), name("Marcus", "Reyes"));
  await h.addCoAdmin(orgId, dana, marcus);

  say("creating the season, divisions and teams ...");
  const season = await h.createSeason(dana, orgId, {
    name: SEASON,
    startDate,
    endDate,
    ageAsOf,
  });
  const seasonId = season.id;
  const div: Record<string, string> = {};
  for (const d of DIVISIONS) div[d.name] = (await h.addDivision(dana, orgId, seasonId, d)).id;
  const team: Record<string, string> = {};
  for (const [teamName, divName] of [
    ["K–2nd Chargers", "K–2nd"],
    ["3rd–4th Chargers", "3rd–4th"],
    ["3rd–4th Blue", "3rd–4th"],
    ["5th Chargers", "5th"],
  ] as const)
    team[teamName] = (await h.addTeam(dana, orgId, seasonId, div[divName] as string, teamName)).id;

  const ray = await h.adult(mail("ray", "dawson"), name("Ray", "Dawson"));
  await h.addCoach(orgId, dana, ray, {
    teamId: team["3rd–4th Chargers"] as string,
    position: "head",
  });
  const kendra = await h.adult(mail("kendra", "price"), name("Kendra", "Price"));
  await h.addCoach(orgId, dana, kendra, {
    teamId: team["3rd–4th Chargers"] as string,
    position: "assistant",
  });
  const luis = await h.adult(mail("luis", "ortega"), name("Luis", "Ortega"));
  await h.addCoach(orgId, dana, luis, { teamId: team["5th Chargers"] as string, position: "head" });

  const base = `/v1/admin/orgs/${orgId}`;
  if (!opts.staging) {
    say("connecting the fake Stripe account and setting the fee ...");
    const conn = await dana.post<{ url: string }>(`${base}/stripe/connect`, { seasonId });
    check(conn.status === 200, `stripe connect answered ${conn.status}`);
    const hosted = await fetch(conn.body.url, { redirect: "manual" });
    check(hosted.status === 302, `the fake onboarding answered ${hosted.status}`);
    const sync = await dana.post<{ stripe: string }>(`${base}/stripe/sync`, {});
    check(sync.status === 200 && sync.body.stripe === "connected", "the org is connected (fake)");
  } else say("setting the fee (Stripe is connected later, in the app, by an admin) ...");
  const fee = await dana.post(`${base}/seasons/${seasonId}/fees/amount`, {
    expectedVersion: null,
    amountCents: FEE_CENTS,
  });
  check(fee.status === 200, `set fee answered ${fee.status}`);

  // Before the first sign-up: each one shares only what the season asked at that moment.
  const asked = await dana.call("PUT", `${base}/seasons/${seasonId}/questions`, {
    expectedVersion: 0,
    items: ["second_guardian", "contact_2", "school", "doctor", "jersey", "pants", "helmet"],
  });
  check(asked.status === 200, `set questions answered ${asked.status}`);

  say("opening registration ...");
  const open = await dana.post<{ registration: { link: string } }>(
    `${base}/seasons/${seasonId}/registration/open`,
    { expectedVersion: null, closeDate },
  );
  check(open.status === 200, `open registration answered ${open.status}`);
  const code = /r#c=([A-Za-z0-9_-]{22})$/.exec(open.body.registration.link)?.[1];
  check(code, "the registration link carries a code");

  say("creating families, registering children, putting them on teams ...");
  const priya = await h.adult(mail("priya", "ortega"), name("Priya", "Ortega"));
  const sam = await h.adult(mail("sam", "ortega"), name("Sam", "Ortega"));
  const rob = await h.adult(mail("rob", "brooks"), name("Rob", "Brooks"));
  const tanya = await h.adult(mail("tanya", "brooks"), name("Tanya", "Brooks"));
  const carlos = await h.adult(mail("carlos", "garza"), name("Carlos", "Garza"));
  const rosa = await h.adult(mail("rosa", "castillo"), name("Rosa", "Castillo"));

  const regs: Record<string, string> = {};
  const kids: Record<string, string> = {};
  const enrol = async (
    parent: Persona,
    first: string,
    last: string,
    age: number,
    grade: string,
    divName: string,
    teamName: string | null,
    family?: Family,
    /** 049: the parent's typed name; every paper but the photo release is signed. */
    signs?: string,
  ) => {
    const child = await h.createChild(parent, name(first, last), dobForAge(ageAsOf, age));
    kids[first] = child.id;
    const details = family ? await saveFamily(parent, child.id, family) : undefined;
    const signatures = signs ? await signWaivers(parent, code, signs) : undefined;
    const divisionId = div[divName] as string;
    const regId = await registerAs(parent, code, child.id, grade, divisionId, details, signatures);
    regs[first] = regId;
    if (teamName) {
      const g = await dana.get<{ version: number }>(
        `${base}/seasons/${seasonId}/registrations/${regId}`,
      );
      check(g.status === 200, `registration read answered ${g.status}`);
      const r = await dana.post(`${base}/seasons/${seasonId}/registrations/${regId}/team`, {
        expectedVersion: g.body.version,
        teamId: team[teamName],
      });
      check(r.status === 200, `put on team answered ${r.status}`);
    }
  };
  await enrol(priya, "Leo", "Ortega", 8, "3", "3rd–4th", "3rd–4th Chargers", ORTEGA);
  await enrol(priya, "Sofia", "Ortega", 10, "5", "5th", "5th Chargers");
  await enrol(rob, "Ella", "Brooks", 9, "4", "3rd–4th", "3rd–4th Chargers", BROOKS);
  await h.addGuardian(rob, kids.Ella as string, tanya, "mother");
  const ella = `${base}/seasons/${seasonId}/registrations/${regs.Ella}`;
  const hidden = await dana.call("PUT", `${ella}/guardians/${tanya.userId}/address-restriction`, {
    orderDate: addDays(new Date().toISOString().slice(0, 10), -60),
    holdsOrder: true,
    school: false,
  });
  check(hidden.status === 200, `hide address answered ${hidden.status}`);
  await h.addGuardian(priya, kids.Leo as string, sam, "father");
  await h.addGuardian(priya, kids.Sofia as string, sam, "father");
  await enrol(carlos, "Mateo", "Garza", 8, "3", "3rd–4th", "3rd–4th Blue");
  await enrol(carlos, "Nico", "Garza", 6, "1", "K–2nd", "K–2nd Chargers");
  await enrol(rosa, "Mia", "Castillo", 9, "4", "3rd–4th", null);
  // 048, on the demo coaches' team beside Leo (a note) and Ella (nothing to tell): a note not given, and a family that
  // signed up under the earlier wording and so has shared nothing.
  await enrol(rosa, "Tomas", "Castillo", 8, "3", "3rd–4th", "3rd–4th Chargers");
  // 049: the club adds its waivers now, so everyone above shows "Not signed" and Lucia is the first to sign.
  say("adding waivers ...");
  await addWaivers(dana, orgId, seasonId);
  await enrol(
    carlos,
    "Lucia",
    "Garza",
    9,
    "4",
    "3rd–4th",
    "3rd–4th Chargers",
    GARZA,
    "Carlos Garza",
  );
  const lucia = `/v1/children/${kids.Lucia}/details`;
  const held = await carlos.get<{ items: { health: { version: number } } }>(lucia);
  check(held.status === 200, `details read answered ${held.status}`);
  const cleared = await carlos.call("PUT", lucia, {
    items: { health: { version: held.body.items.health.version, value: null } },
  });
  check(cleared.status === 200, `clearing the health note answered ${cleared.status}`);
  // Diego (Rosa's second child) is left unregistered: Rosa sees "not registered" and the registration link works for him.
  await h.createChild(rosa, name("Diego", "Castillo"), dobForAge(ageAsOf, 11));

  say("recording payments ...");
  const mark = async (reg: string, method: "cash" | "cheque", note: string | null) => {
    const r = await dana.post(`${base}/seasons/${seasonId}/payments/${reg}/mark`, { method, note });
    check(r.status === 200, `mark paid answered ${r.status}`);
  };
  if (opts.staging) {
    // No fake gateway on a hosted stack: Leo is paid in cash, Mateo stays unpaid (card payments are tried with Stripe test cards).
    await mark(regs.Leo as string, "cash", null);
  } else {
    await payByCard(priya, kids.Leo as string, regs.Leo as string); // Paid (card)
    await payByCard(carlos, kids.Mateo as string, regs.Mateo as string); // then refunded in full
    const pi = await h.sql<{ pi: string }>(
      "select stripe_payment_intent_id as pi from app.card_payment where registration_id = $1 and status = 'succeeded'",
      [regs.Mateo],
    );
    check(pi.length === 1, "Mateo has one succeeded card payment");
    const refund = await rob.post("/stripe/fake/refund", {
      paymentIntentId: (pi[0] as { pi: string }).pi,
      amountCents: FEE_CENTS,
    });
    check(refund.status === 200, `the fake refund answered ${refund.status}`);
  }
  await mark(regs.Ella as string, "cheque", "Cheque 1042");
  await mark(regs.Mia as string, "cash", null);
  await mark(regs.Lucia as string, "cash", null);
  await mark(regs.Tomas as string, "cash", null);
  // Sofia and Nico stay Unpaid.

  say("adding schedule events and chat posts ...");
  const first = (weekday: number, from: string): string => {
    let d = from;
    while (new Date(`${d}T00:00:00Z`).getUTCDay() !== weekday) d = addDays(d, 1);
    return d;
  };
  const events = async (teamName: string, location: string, games: [number, string][]) => {
    const t = team[teamName] as string;
    await h.addEventsAs(dana, orgId, seasonId, t, {
      kind: "practice",
      startTime: "18:00",
      endTime: "19:30",
      arriveTime: null,
      location,
      notes: "Bring water and cleats",
      repeat: { firstDate: startDate, untilDate: addDays(startDate, 40), weekdays: [2, 4] },
    });
    for (const [offset, opponent] of games)
      await h.addEventsAs(dana, orgId, seasonId, t, {
        kind: "game",
        date: first(6, addDays(startDate, offset)),
        startTime: "10:00",
        endTime: "12:00",
        arriveTime: "09:15",
        location: "Boerne Champion Stadium",
        opponent,
        homeAway: offset % 14 === 0 ? "away" : "home",
        notes: null,
        repeat: null,
      });
  };
  await events("3rd–4th Chargers", "Cibolo Park Field 3", [
    [14, "Helotes Hawks"],
    [21, "Comfort Cougars"],
    [28, "Kerrville Knights"],
  ]);
  await events("5th Chargers", "Cibolo Park Field 2", [[14, "Bandera Bobcats"]]);
  await events("K–2nd Chargers", "Cibolo Park Field 1", [[14, "Fair Oaks Falcons"]]);

  const room = team["3rd–4th Chargers"] as string;
  const q = await h.chatPost(
    ray,
    room,
    "Welcome to the 3rd–4th Chargers. First practice is Tuesday at 6 pm.",
  );
  await h.chatPost(rob, room, "Thanks Coach! Cleats or turf shoes?", { quotePostId: q.id });
  await h.chatPost(kendra, room, "Cleats please. Bring a water bottle too.");
  await h.chatPost(priya, room, "Leo will be 10 minutes late on Thursday.");
  await h.chatPost(
    luis,
    team["5th Chargers"] as string,
    "5th grade: first practice is Tuesday at 6 pm.",
  );

  // 050: limits come after the sign-ups above, so nobody was refused.
  say("setting division places and filling a waitlist ...");
  const setPlaces = async (divName: string, placeLimit: number) => {
    const s = await dana.get<{ divisions: { id: string; version: number }[] }>(
      `${base}/seasons/${seasonId}`,
    );
    check(s.status === 200, `season read answered ${s.status}`);
    const d = s.body.divisions.find((x) => x.id === div[divName]);
    const r = await dana.call("PATCH", `${base}/seasons/${seasonId}/divisions/${div[divName]}`, {
      expectedVersion: d?.version,
      placeLimit,
    });
    check(r.status === 200, `set places answered ${r.status}`);
  };
  await setPlaces("6th", 3);
  // Six are signed up for 3rd–4th: full.
  await setPlaces("3rd–4th", 6);
  const line: { parent: Persona; child: string; entryId: string }[] = [];
  for (const [first, last, child] of [
    ["Grace", "Nguyen", "Owen"],
    ["Amir", "Patel", "Anya"],
    ["Dawn", "Walker", "Jonah"],
    ["Elena", "Flores", "Camila"],
  ] as const) {
    const parent = await h.adult(mail(first, last), name(first, last));
    const kid = await h.createChild(parent, name(child, last), dobForAge(ageAsOf, 9));
    const entryId = crypto.randomUUID();
    const joined = await parent.post("/v1/registration-links/waitlist", {
      id: entryId,
      code,
      childId: kid.id,
      grade: "4",
      divisionId: div["3rd–4th"],
      sharingWordingVersion: "waitlist.sharing.v1",
    });
    check(joined.status === 201, `join waitlist answered ${joined.status}`);
    line.push({ parent, child, entryId });
  }
  const offer = async (entryId: string, overLimit: boolean) => {
    const r = await dana.post(`${base}/seasons/${seasonId}/waitlist/offers`, {
      entries: [{ id: entryId, expectedVersion: 1 }],
      overLimit,
    });
    check(r.status === 200, `offer answered ${r.status}`);
  };
  // One more place, offered to the first in line: full again while the offer runs.
  await setPlaces("3rd–4th", 7);
  await offer(line[0]?.entryId as string, false);
  // An offer that ran out, for the second in line. Only the clock can do that, so its date is moved back (local only).
  if (!opts.staging) {
    await offer(line[1]?.entryId as string, true);
    const trigger = "waitlist_entry_require_audit";
    await h.sql(`alter table app.waitlist_entry disable trigger ${trigger}`);
    await h.sql(
      "update app.waitlist_entry set offer_last_day = app.org_today(organization_id) - 1 where id = $1",
      [line[1]?.entryId],
    );
    await h.sql(`alter table app.waitlist_entry enable trigger ${trigger}`);
  }

  say("making the club and the league findable; a second club stays private ...");
  // Private is the default: nothing is saved for this one.
  await h.createOrg(league, "Comfort Cougars Youth Football");
  const carla = await h.adult(mail("carla", "mendez"), name("Carla", "Mendez"));
  const invite = await h.leagueAdminInvite(
    league,
    `${carla.firstName} ${carla.lastName}`,
    carla.email,
  );
  await h.acceptAdminInvite(carla, invite.token);
  const publish = async (who: Persona, path: string, city: string) => {
    const r = await who.call("PUT", path, {
      isPublic: true,
      city,
      state: "TX",
      expectedVersion: null,
    });
    check(r.status === 200, `make public answered ${r.status}`);
  };
  await publish(dana, `${base}/listing`, "Boerne");
  await publish(carla, `/v1/admin/leagues/${league}/listing`, "Kerrville");

  say("starting a league that waits for our check and a club we declined ...");
  const start = async (who: Persona, path: string, body: Record<string, unknown>) => {
    const id = crypto.randomUUID();
    const res = await who.post(path, { id, ...body });
    check(res.status === 201, `POST ${path} answered ${res.status}`);
    return id;
  };
  const tess = await h.adult(mail("tess", "harlan"), name("Tess", "Harlan"));
  const waiting = await start(tess, "/v1/admin/leagues", { name: "Guadalupe Valley Flag League" });
  for (const [club, iRunIt] of [
    ["Seguin Scouts", true],
    ["Luling Lightning", false],
  ] as const)
    await start(tess, `/v1/admin/leagues/${waiting}/clubs`, { name: club, iRunIt });
  const omar = await h.adult(mail("omar", "haddad"), name("Omar", "Haddad"));
  const declined = await start(omar, "/v1/admin/orgs", { name: "Bandera FC" });
  await h.sql("select ops.decline('org', $1::uuid, $2)", [
    declined,
    "We couldn't find a club with this name. Use its full name.",
  ]);

  // The real testers (--real-admin, --real-parent): guardians of Leo and Sofia, and the admins also co-admins of the org.
  const reals = new Map<string, { who: RealAdult; admin: boolean }>();
  for (const a of opts.realParents) reals.set(a.email, { who: a, admin: false });
  for (const a of opts.realAdmins) reals.set(a.email, { who: a, admin: true });
  for (const { who, admin } of reals.values()) {
    say(
      `adding ${who.email} as ${admin ? "an org admin and " : ""}a guardian of Leo and Sofia ...`,
    );
    const p = await h.adult(who.email, { first: who.first, last: who.last });
    await h.addGuardian(priya, kids.Leo as string, p, "parent");
    await h.addGuardian(priya, kids.Sofia as string, p, "parent");
    if (admin) {
      await h.addCoAdmin(orgId, dana, p);
    }
    add(
      p,
      admin ? "Org admin (co-admin) and parent" : "Parent (second guardian)",
      admin ? "Admin tab like Dana; also Leo and Sofia" : "Leo and Sofia, same access as Priya",
    );
  }

  add(
    dana,
    "Org admin (first admin)",
    "Everything: Admin tab, Fall season, Payments, registrations, staff, schedule, chat",
  );
  add(
    carla,
    "League admin",
    "Hill Country league page: public in Find a club, its private club not listed",
  );
  add(marcus, "Org admin (co-admin)", "Same as Dana; was invited by her and joined by accepting");
  add(
    ray,
    "Coach, head, 3rd–4th Chargers",
    "Team roster and emergency details (Leo, Ella, Lucia, Tomas), schedule, team chat",
  );
  add(kendra, "Coach, assistant, 3rd–4th Chargers", "Same team as Ray, as assistant");
  add(luis, "Coach, head, 5th Chargers", "5th Chargers roster (Sofia), schedule, chat");
  add(
    priya,
    "Parent (managing guardian)",
    opts.staging
      ? "Leo (3rd–4th, Paid in cash) and Sofia (5th, Unpaid)"
      : "Leo (3rd–4th, Paid by card) and Sofia (5th, Unpaid, can pay)",
  );
  add(sam, "Parent (second guardian)", "The same two children as Priya; same access");
  add(rob, "Parent (managing guardian)", "Ella (3rd–4th Chargers, Paid by cheque with a note)");
  add(tanya, "Parent (second guardian)", "Ella, same access as Rob");
  add(
    carlos,
    "Parent",
    opts.staging
      ? "Mateo (3rd–4th Blue, Unpaid), Nico (K–2nd, Unpaid) and Lucia"
      : "Mateo (3rd–4th Blue, Refunded), Nico (K–2nd, Unpaid) and Lucia",
  );
  const inLine = [
    "has a place offered in 3rd–4th: finish the sign-up or say No thanks",
    opts.staging ? "waiting for 3rd–4th" : "was offered a place that ran out; still in line",
    "waiting for 3rd–4th",
    "waiting for 3rd–4th",
  ];
  for (const [i, x] of line.entries())
    add(x.parent, "Parent (waitlist)", `${x.child} ${inLine[i] as string}`);
  add(
    tess,
    "Started a league in the app",
    "Guadalupe Valley Flag League, waiting for our check: runs Seguin Scouts; Luling Lightning has no admin yet",
  );
  add(
    omar,
    "Started a club in the app",
    "Bandera FC, declined: correct the name and send it again",
  );
  add(
    rosa,
    "Parent",
    "Mia (no team yet, Paid by cash), Tomas (Paid by cash) and Diego (not registered yet)",
  );
  say(`seeded ${SEASON}: registration closes ${closeDate}, fee $${FEE_CENTS / 100}`);
  return { rows };
}

// ---------- output ----------

/** The hosted stack the seed may write to (`--target staging --yes`): everything comes from the environment, nothing is started or reset. */
function stagingStack(): StackEnv {
  const need = (n: string): string =>
    process.env[n] || fail(`${n} is not set (deploy/staging/seed.env.example)`);
  const stack: StackEnv = {
    apiUrl: need("STAGING_SUPABASE_URL").replace(/\/+$/, ""),
    dbUrl: need("STAGING_OWNER_DATABASE_URL"),
    secretKey: need("STAGING_SUPABASE_SECRET_KEY"),
    publishableKey: need("STAGING_SUPABASE_PUBLISHABLE_KEY"),
    mailpitUrl: "",
  };
  API_BASE = need("STAGING_API_BASE_URL").replace(/\/+$/, "");
  for (const u of [stack.apiUrl, stack.dbUrl, API_BASE])
    if (/localhost|127\.0\.0\.1|\[::1\]/.test(u))
      fail(
        "a STAGING_* value points at this machine; --target staging is for the hosted stack only",
      );
  if (!API_BASE.startsWith("https://")) fail("STAGING_API_BASE_URL must be an https address");
  return stack;
}

async function main(): Promise<void> {
  const target = optValue("target");
  if (target !== undefined && target !== "staging")
    fail(`unknown --target ${target} (only: staging)`);
  const staging = target === "staging";
  if (staging) {
    for (const f of ["reset", "serve", "serve-only", "stop"])
      if (flag(f)) fail(`--${f} is for the local stack only and is refused with --target staging`);
    stagingStack(); // validates the environment
  } else if (listOpt("real-admin").length + listOpt("real-parent").length > 0)
    fail(
      "--real-admin and --real-parent need --target staging (the local seed uses fake addresses only)",
    );
  const realAdmins = listOpt("real-admin").map((s) => realAdult(s, "Admin"));
  const realParents = listOpt("real-parent").map((s) => realAdult(s, "Parent"));
  if (staging) return seedStaging({ staging, realAdmins, realParents });

  const stack = ensureStack();
  let api: ChildProcess | null = null;
  const stopApi = () => api?.kill();
  process.on("SIGINT", () => {
    stopApi();
    process.exit(130);
  });
  if (flag("serve-only")) {
    api = await startApi(stack);
    say(`the API (fake Stripe) is up on ${API_BASE}; Ctrl-C stops it`);
    await new Promise(() => {});
    return;
  }
  if (flag("reset")) {
    say("resetting the local database (supabase db reset) ...");
    sh("scripts/db", ["reset"]);
  }
  const probe = new Harness(stack, API_BASE, stack.dbUrl);
  const exists = await probe.sql("select 1 from auth.users where email = $1", [
    mail("dana", "whitfield"),
  ]);
  await probe.close();
  if (exists.length > 0)
    fail("demo data already exists. Run again with --reset to wipe the local database first.");

  api = await startApi(stack);
  const h = new Harness(stack, API_BASE, stack.dbUrl);
  let result: Awaited<ReturnType<typeof seed>>;
  try {
    result = await seed(h, { staging: false, realAdmins, realParents });
  } catch (e) {
    stopApi();
    throw e;
  } finally {
    await h.close();
  }

  say("\nWho to sign in as (every address is fake; all codes arrive in Mailpit)\n");
  for (const r of result.rows)
    say(`${r.who.padEnd(16)} ${r.email.padEnd(30)} ${r.role}\n${"".padEnd(17)}${r.sees}`);
  say(`\nMailpit (the email sign-in code): ${stack.mailpitUrl}`);
  say("\nApp build settings for the dev app (local values):");
  say(`  EXPO_PUBLIC_API_BASE_URL=${API_BASE}`);
  say(`  EXPO_PUBLIC_SUPABASE_URL=${stack.apiUrl}`);
  say(`  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${stack.publishableKey}`);
  say(`  EXPO_PUBLIC_LINKS_HOST=${LINKS_HOST}`);

  if (flag("serve")) {
    say(`\nThe API (STRIPE_MODE=fake) is running on ${API_BASE}. Ctrl-C stops it.`);
    await new Promise(() => {});
    return;
  }
  stopApi();
  if (flag("stop")) sh("pnpm", ["exec", "supabase", "stop"]);
  say("\nDone. Start the API with: pnpm --filter @sm/e2e seed:demo --serve-only");
}

/** The hosted seed: no reset, no local stack; refuses without `--yes` and when the demo data is already there. */
async function seedStaging(opts: SeedOptions): Promise<void> {
  const stack = stagingStack();
  const host = (u: string) => new URL(u).host;
  say(
    `target: STAGING  api ${host(API_BASE)}  auth ${host(stack.apiUrl)}  database ${host(stack.dbUrl.replace(/^postgres(ql)?:/, "http:"))}`,
  );
  say(`real admins: ${opts.realAdmins.map((a) => a.email).join(", ") || "none"}`);
  say(`real parents: ${opts.realParents.map((a) => a.email).join(", ") || "none"}`);
  if (!flag("yes"))
    fail(
      "this writes demo data to the hosted staging stack. Check the line above and run again with --yes",
    );
  const probe = new Harness(stack, API_BASE, stack.dbUrl);
  try {
    const health = await fetch(`${API_BASE}/healthz`).catch(() => null);
    if (!health?.ok) fail(`the staging API did not answer ${API_BASE}/healthz with 200`);
    const exists = await probe.sql("select 1 from auth.users where email = $1", [
      mail("dana", "whitfield"),
    ]);
    if (exists.length > 0)
      fail(
        "demo data already exists on this stack. There is no reset for staging: delete the data in the Supabase dashboard first.",
      );
  } finally {
    await probe.close();
  }
  const h = new Harness(stack, API_BASE, stack.dbUrl);
  h.paceMs = Number(process.env.SEED_PACE_MS ?? 12000); // hosted gotrue: 30 token verifications per 5 min per IP by default
  let result: Awaited<ReturnType<typeof seed>>;
  try {
    result = await seed(h, opts);
  } finally {
    await h.close();
  }

  say(
    "\nWho to sign in as. The @example.com people are fake (no email arrives); the real addresses get the code by email.\n",
  );
  for (const r of result.rows)
    say(`${r.who.padEnd(16)} ${r.email.padEnd(30)} ${r.role}\n${"".padEnd(17)}${r.sees}`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
