/**
 * Per-flow seeds and checks for the runner (T035): what the `# RUNNER:` comments in e2e/flows/*.yaml ask the
 * harness to do. Seeds run before the first segment and put `EMAIL`, `EMAIL2`, `INVITE_URL` in `c.env`.
 * `checks` run, in order, at the comments that say "via the API" / "with the admin API". Personas are
 * `@example.test`; nothing here prints an address, a token or a code.
 */
import { spawnSync } from "node:child_process";
import type { Harness, Persona } from "./harness.ts";
import type { Mailpit } from "./mailpit.ts";
import { PLANS_001 } from "./plans-001.ts";
import { PLANS_002 } from "./plans-002.ts";
import { PLANS_004 } from "./plans-004.ts";
import { PLANS_005 } from "./plans-005.ts";
import { PLANS_006 } from "./plans-006.ts";
import { PLANS_007 } from "./plans-007.ts";
import { PLANS_008 } from "./plans-008.ts";
import { PLANS_008B } from "./plans-008b.ts";
import { PLANS_009 } from "./plans-009.ts";
import { PLANS_010 } from "./plans-010.ts";
import { PLANS_011 } from "./plans-011.ts";
import { PLANS_012 } from "./plans-012.ts";
import { PLANS_013 } from "./plans-013.ts";
import { PLANS_015 } from "./plans-015.ts";
import { PLANS_016 } from "./plans-016.ts";
import { PLANS_017 } from "./plans-017.ts";
import { PLANS_018 } from "./plans-018.ts";
import { PLANS_020 } from "./plans-020.ts";

export interface Ctx {
  h: Harness;
  mail: Mailpit;
  udid: string;
  scheme: string;
  linksHost: string;
  env: Record<string, string>;
  /** Filled by the seed of the flow that uses it. */
  s: State;
  variant?: string | undefined;
  pasteboard: () => string;
  /** Raw text of the simulator's pasteboard captured by the runner's last pbpaste step, by name (002). */
  copied: Record<string, string>;
  /** Dismiss the system Face ID sheet's Cancel button (the runner drives Maestro for it). */
  cancelFaceId: () => Promise<void>;
}

export interface State {
  alice: Persona;
  bob: Persona;
  child: { id: string };
  invite: { inviteId: string; url: string };
  // 002 (org admin with MFA)
  orgId: string;
  hal: Persona;
  ida: Persona;
  adminInvite: { inviteId: string; token: string };
  olga: Persona;
  carla: Persona;
  // 004 (seasons and divisions)
  /** Ida's seeded seasons by name, and the divisions of the first of them by name. */
  seasons: Record<string, string>;
  divisions: Record<string, string>;
  /** The second org of a two-org admin (`admin-seasons-us3-02` variant `two-orgs`). */
  org2Id: string;
  // 005 (teams): Ida's seeded teams by name (names are unique within the season).
  teams: Record<string, string>;
  // 006 (staff and coaches): the coach on the phone (EMAIL2, or EMAIL in the coach-only flows) and the harness-side staff by first name.
  coach: Persona;
  people: Record<string, Persona>;
  // 008b (league admin): HCYFL's id (its first member is the org in `orgId`).
  leagueId: string;
}

export interface Plan {
  enroll?: boolean;
  variants?: string[];
  seed: (c: Ctx) => Promise<void>;
  checks?: ((c: Ctx) => Promise<void>)[];
  biometric?: (c: Ctx, kind: "match" | "nomatch") => Promise<void>;
}

export const ALICE = { first: "Alice", last: "Rivera" };
export const BOB = { first: "Bob", last: "Rivera" };
export const CARLA = { first: "Carla", last: "Mendes" };
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function assert(cond: unknown, what: string): asserts cond {
  if (!cond) throw new Error(`check failed: ${what}`);
}

export async function alice(
  c: Ctx,
  key = "EMAIL",
  opts: { child?: boolean } = {},
): Promise<Persona> {
  const a = await c.h.adult(c.h.email("alice"), ALICE);
  c.env[key] = a.email;
  c.s.alice = a;
  if (opts.child !== false) c.s.child = await c.h.createChild(a);
  return a;
}
export async function bob(c: Ctx, key: string): Promise<Persona> {
  const b = await c.h.adult(c.h.email("bob"), BOB);
  c.env[key] = b.email;
  c.s.bob = b;
  await c.h.addGuardian(c.s.alice, c.s.child.id, b);
  return b;
}
export const fresh = (c: Ctx, key = "EMAIL") => {
  c.env[key] = c.h.email("fresh");
};
/** Alice invites `email` (025: only the person who signs in with that address can accept, so pass the accepter's own). */
export async function pendingInvite(c: Ctx, email: string): Promise<void> {
  const inv = await c.h.invite(c.s.alice, c.s.child.id, { email });
  c.s.invite = inv;
  c.env.INVITE_URL = inv.url;
}
export const inviteStatus = async (c: Ctx) =>
  (
    await c.h.sql<{ status: string; close_reason: string | null }>(
      "select status::text, close_reason from app.guardian_invite where id = $1",
      [c.s.invite.inviteId],
    )
  )[0];
export async function noticeKinds(p: Persona): Promise<string[]> {
  const r = await p.get<{ items: { kind: string }[] }>("/v1/notices?limit=50");
  assert(r.status === 200, "notices list");
  return r.body.items.map((i) => i.kind);
}

export function notify(udid: string, name: string): void {
  spawnSync("xcrun", ["simctl", "spawn", udid, "notifyutil", "-p", name], { stdio: "ignore" });
}

export async function biometric(c: Ctx, kind: "match" | "nomatch"): Promise<void> {
  await sleep(2000); // the sheet is up ~1.5 s after the app asks (research S2)
  if (kind === "match") {
    notify(c.udid, "com.apple.BiometricKit_Sim.pearl.match");
    await sleep(1500);
    return;
  }
  notify(c.udid, "com.apple.BiometricKit_Sim.pearl.nomatch");
  await sleep(1500);
  await c.cancelFaceId();
}

export function planFor(base: string): Plan {
  // Built on each call: plans-001/002/004/005/006/007/008/008b/009/010/011/012/015/016/017 import this module's helpers, so nothing here may run at import time.
  const p = {
    ...PLANS_001,
    ...PLANS_002,
    ...PLANS_004,
    ...PLANS_005,
    ...PLANS_006,
    ...PLANS_007,
    ...PLANS_008,
    ...PLANS_008B,
    ...PLANS_009,
    ...PLANS_010,
    ...PLANS_011,
    ...PLANS_012,
    ...PLANS_013,
    ...PLANS_015,
    ...PLANS_016,
    ...PLANS_017,
    ...PLANS_018,
    ...PLANS_020,
  }[base];
  if (!p) throw new Error(`no runner plan for flow ${base}`);
  return p;
}
