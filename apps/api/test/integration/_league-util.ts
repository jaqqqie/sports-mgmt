/**
 * 008b (specs/008b-league-admin, T009): helpers for the league admin tests. Additive; `_util.ts` is the API lane's.
 * Personas are built the way production builds them: the operator invites (ops.* as the owner, or the real CLI), the
 * person accepts through the API, then sets up the second sign-in step through the API.
 */
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { expect } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  createLeague,
  createOrg,
  enrollMfa,
  type MfaSetup,
  newInviteToken,
  type Org,
  tokenHashHex,
} from "./_util.js";
import { readStackEnv } from "./setup.js";

const letters = (n: number) =>
  Array.from(randomBytes(n), (b) => String.fromCharCode(97 + (b % 26))).join("");

export const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
export const fullName = (a: Actor): string => `${a.firstName} ${a.lastName}`;

/** `ops.create_league_admin_invite` as the operator (the function the CLI calls). Returns the id and the raw token. */
export async function operatorLeagueInvite(
  w: World,
  leagueId: string,
  invitee: { email: string; name?: string },
): Promise<{ inviteId: string; token: string }> {
  const token = newInviteToken();
  const rows = await w.sql<{ id: string }>(
    "select ops.create_league_admin_invite($1::uuid, $2, 'email'::app.contact_kind, $3, decode($4, 'hex')) as id",
    [leagueId, invitee.name ?? "League Admin", invitee.email, tokenHashHex(token)],
  );
  return { inviteId: (rows[0] as { id: string }).id, token };
}

/** Operator invite, then accepted by `actor` through the API (state `admin`). No second step yet. */
export async function makeLeagueAdmin(
  w: World,
  actor: Actor,
  leagueId: string,
  name?: string,
): Promise<string> {
  const inv = await operatorLeagueInvite(w, leagueId, {
    email: actor.email,
    name: name ?? fullName(actor),
  });
  const res = await actor.post("/v1/admin-invites/accept", { token: inv.token });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect((res.body as { state: string }).state).toBe("admin");
  return inv.inviteId;
}

/** A league admin who also sets up the second sign-in step (passkey by default). */
export async function setUpLeagueAdmin(
  w: World,
  actor: Actor,
  leagueId: string,
  name?: string,
): Promise<MfaSetup> {
  await makeLeagueAdmin(w, actor, leagueId, name);
  return enrollMfa(actor);
}

export interface LeagueWorld {
  /** Hill Country (HCYFL): four members. */
  hc: { id: string; name: string };
  /** Central Texas (CTYFL): one member. */
  ct: { id: string; name: string };
  chargers: Org;
  comfort: Org;
  fredericksburg: Org;
  kerrville: Org;
  roundRock: Org;
  /** Standalone. */
  wimberley: { orgId: string; orgName: string };
}

/**
 * Spec example data: HCYFL = {Chargers, Comfort, Fredericksburg, Kerrville}, CTYFL = {Round Rock}, Wimberley standalone.
 * Names carry a letters-only suffix so repeated runs against one database never share a name.
 */
export async function leagueWorld(w: World): Promise<LeagueWorld> {
  const s = letters(5);
  const hc = await createLeague(w, `Hill Country Youth Football and Cheer ${s}`);
  const ct = await createLeague(w, `Central Texas Youth Football League ${s}`);
  const mk = (league: { id: string; name: string }, orgName: string) =>
    createOrg(w, { leagueId: league.id, leagueName: league.name, orgName: `${orgName} ${s}` });
  // Created out of alphabetical order on purpose: member lists are ordered by name, not by creation.
  const kerrville = await mk(hc, "Kerrville Youth Football");
  const chargers = await mk(hc, "Boerne Youth Chargers");
  const fredericksburg = await mk(hc, "Fredericksburg Youth Football");
  const comfort = await mk(hc, "Comfort Youth Bobcats");
  const roundRock = await mk(ct, "Round Rock Youth Football");
  const orgName = `Wimberley Youth Football ${s}`;
  const rows = await w.sql<{ id: string }>("select ops.create_org(null::uuid, $1) as id", [
    orgName,
  ]);
  return {
    hc,
    ct,
    chargers,
    comfort,
    fredericksburg,
    kerrville,
    roundRock,
    wimberley: { orgId: (rows[0] as { id: string }).id, orgName },
  };
}

/** Audit entries of the league (`league_ids` holds it), optionally of one action. Owner read, for counting only. */
export async function leagueAuditCount(w: World, leagueId: string, action?: string) {
  const rows = await w.sql<{ n: number }>(
    `select count(*)::int as n from audit.entry where league_ids @> array[$1::uuid]${
      action === undefined ? "" : " and action = $2"
    }`,
    action === undefined ? [leagueId] : [leagueId, action],
  );
  return (rows[0] as { n: number }).n;
}

// --- the real operator CLI, as in operator-cli.test.ts (black-box: a spawned process against the local stack) ---

const run = promisify(execFile);
const API_DIR = fileURLToPath(new URL("../../", import.meta.url));

export interface CliResult {
  code: number;
  out: string;
  err: string;
  /** Output lines, without the trailing newline. */
  lines: string[];
}
export type OperatorCli = (
  args: string[],
  env?: Record<string, string | undefined>,
) => Promise<CliResult>;

/** Gives `sm_operator` a login for this run and returns a function that spawns `src/operator/cli.ts`. */
export async function operatorCli(w: World): Promise<OperatorCli> {
  const stack = readStackEnv();
  const password = randomBytes(16).toString("hex");
  await w.sql(`alter role sm_operator with login password '${password}'`);
  const u = new URL(stack.dbUrl);
  u.username = "sm_operator";
  u.password = password;
  return async (args, env = {}) => {
    const full: Record<string, string | undefined> = {
      ...process.env,
      OPERATOR_DATABASE_URL: u.toString(),
      SUPABASE_URL: stack.apiUrl,
      SUPABASE_SECRET_KEY: stack.secretKey,
      LINKS_HOST: "links.example.invalid",
      APP_SCHEME: "sportsmgmt",
      LINKS_FORM: "scheme",
      APP_DISPLAY_NAME: "Sports",
      ...env,
    };
    for (const k of Object.keys(full)) if (full[k] === undefined) delete full[k];
    const done = (code: number, out: string, err: string): CliResult => ({
      code,
      out,
      err,
      lines: out.split("\n").filter((l) => l !== ""),
    });
    try {
      const r = await run(process.execPath, ["--import", "tsx", "src/operator/cli.ts", ...args], {
        cwd: API_DIR,
        env: full as NodeJS.ProcessEnv,
        timeout: 60_000,
      });
      return done(0, r.stdout, r.stderr);
    } catch (e) {
      const x = e as { code?: number; stdout?: string; stderr?: string };
      return done(typeof x.code === "number" ? x.code : 1, x.stdout ?? "", x.stderr ?? "");
    }
  };
}

/** The raw token from the CLI's `link <url>` line (the same `a#t=<43 chars>` form as the org invite). */
export function tokenFromCliOutput(out: string): string {
  const m = /\/?a#t=([A-Za-z0-9_-]{43})/.exec(out);
  expect(m, `no invite link in output:\n${out}`).not.toBeNull();
  return (m as RegExpExecArray)[1] as string;
}
