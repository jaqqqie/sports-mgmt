// areas: admin, admin-mfa, league
/**
 * The operator CLI (FR-003, FR-004, FR-017, quickstart §4): `pnpm --filter @sm/api operator <command>` is
 * `tsx src/operator/cli.ts`. Black-box: each test spawns the real entry with the documented environment against the
 * local stack, so no internal module names are pinned. It connects as `sm_operator` (OPERATOR_DATABASE_URL) and uses
 * the Auth Admin API for gotrue factor deletes. Tests-first: `src/operator/*` and migration 23 do not exist yet.
 */
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { AdminInviteLookupResponse, MfaStatus } from "@sm/contracts";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  addCoAdminWithMfa,
  createLeague,
  createOrg,
  createStandaloneOrg,
  expectError,
  gotrueFactorCount,
  makeFirstAdmin,
  newStandaloneAdminOrg,
  noticeKinds,
  orgAuditCount,
  orgDetail,
  parsed,
  refreshStatus,
  refreshTokenOf,
  setUpFirstAdmin,
} from "./_util.js";
import { createWorld, readStackEnv } from "./setup.js";

const run = promisify(execFile);
const API_DIR = fileURLToPath(new URL("../../", import.meta.url));
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

let w: World;
let operatorUrl: string;
let operatorPassword: string;
const stack = readStackEnv();

beforeAll(async () => {
  w = await createWorld();
  operatorPassword = randomBytes(16).toString("hex");
  await w.sql(`alter role sm_operator with login password '${operatorPassword}'`);
  const u = new URL(stack.dbUrl);
  u.username = "sm_operator";
  u.password = operatorPassword;
  operatorUrl = u.toString();
});
afterAll(async () => {
  await w.close();
});

interface Result {
  code: number;
  out: string;
  err: string;
}
async function operator(
  args: string[],
  env: Record<string, string | undefined> = {},
): Promise<Result> {
  const full: Record<string, string | undefined> = {
    ...process.env,
    OPERATOR_DATABASE_URL: operatorUrl,
    SUPABASE_URL: stack.apiUrl,
    SUPABASE_SECRET_KEY: stack.secretKey,
    LINKS_HOST: "links.example.invalid",
    APP_SCHEME: "sportsmgmt",
    LINKS_FORM: "scheme",
    APP_DISPLAY_NAME: "Sports",
    ...env,
  };
  for (const k of Object.keys(full)) if (full[k] === undefined) delete full[k];
  try {
    const r = await run(process.execPath, ["--import", "tsx", "src/operator/cli.ts", ...args], {
      cwd: API_DIR,
      env: full as NodeJS.ProcessEnv,
      timeout: 60_000,
    });
    return { code: 0, out: r.stdout, err: r.stderr };
  } catch (e) {
    const x = e as { code?: number; stdout?: string; stderr?: string };
    return {
      code: typeof x.code === "number" ? x.code : 1,
      out: x.stdout ?? "",
      err: x.stderr ?? "",
    };
  }
}
const idOf = (r: Result): string => {
  const m = UUID.exec(r.out);
  expect(m, `no id in output:\n${r.out}\n${r.err}`).not.toBeNull();
  return (m as RegExpExecArray)[0];
};
const rand = () => Math.random().toString(36).slice(2, 8);
const lookup = async (a: Actor, token: string) =>
  parsed(await a.post("/v1/admin-invites/lookup", { token }), 200, AdminInviteLookupResponse);
const tokenOf = (out: string): string => {
  const m = /\/?a#t=([A-Za-z0-9_-]{43})/.exec(out);
  expect(m, `no invite link in output:\n${out}`).not.toBeNull();
  return (m as RegExpExecArray)[1] as string;
};

describe("league:create, org:create [FR-001, FR-003, FR-021]", () => {
  it("create a league and an org under it; ids are printed; both are audited with the operator as actor", async () => {
    const leagueName = `League${rand()}`;
    const orgName = `Org${rand()}`;
    const lg = await operator(["league:create", "--name", leagueName]);
    expect(lg.code, lg.err).toBe(0);
    const leagueId = idOf(lg);
    const og = await operator(["org:create", "--league", leagueId, "--name", orgName]);
    expect(og.code, og.err).toBe(0);
    const orgId = idOf(og);

    const rows = await w.sql<{ league: string; org: string; league_id: string }>(
      "select l.name as league, o.name as org, o.league_id from app.organization o join app.league l on l.id = o.league_id where o.id = $1",
      [orgId],
    );
    expect(rows).toEqual([{ league: leagueName, org: orgName, league_id: leagueId }]);
    const audit = await w.sql<{ action: string; actor_kind: string; actor_display_name: string }>(
      "select action, actor_kind, actor_display_name from audit.entry where action in ('league.created', 'org.created') and (league_id = $1 or organization_ids @> array[$2::uuid]) order by id",
      [leagueId, orgId],
    );
    expect(audit.map((a) => a.action)).toEqual(["league.created", "org.created"]);
    for (const a of audit)
      expect(a).toMatchObject({ actor_kind: "operator", actor_display_name: "Sports app team" });
  });

  it("refuses a missing or unknown league and an empty name, creating nothing", async () => {
    const before = (
      (await w.sql<{ n: number }>("select count(*)::int as n from app.organization"))[0] as {
        n: number;
      }
    ).n;
    // 008: --league is optional now (an org may have no league); the unknown-league refusal below stays
    expect(
      (
        await operator([
          "org:create",
          "--league",
          "00000000-0000-4000-8000-000000000000",
          "--name",
          "Ghost",
        ])
      ).code,
    ).not.toBe(0);
    expect((await operator(["league:create", "--name", ""])).code).not.toBe(0);
    expect(
      (
        (await w.sql<{ n: number }>("select count(*)::int as n from app.organization"))[0] as {
          n: number;
        }
      ).n,
    ).toBe(before);
  });
});

describe("admin:invite prints a working first-admin link [US1-1, US1-2, FR-014, SI-5]", () => {
  it("the printed link looks up as the operator's invite and accepting it makes the person an admin at once", async () => {
    const org = await createOrg(w);
    const hal = await w.signIn("cli-hal");
    const r = await operator([
      "admin:invite",
      "--org",
      org.orgId,
      "--name",
      "Hal Admin",
      "--email",
      hal.email,
    ]);
    expect(r.code, r.err).toBe(0);
    expect(r.out).toMatch(/sportsmgmt:\/\/a#t=[A-Za-z0-9_-]{43}/);
    expect(r.out).toMatch(
      new RegExp(new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10).slice(0, 7)),
    ); // expiry shown (this or next month)
    const token = tokenOf(r.out);
    const looked = await lookup(hal, token);
    expect(looked).toMatchObject({
      state: "valid",
      inviter: { kind: "operator" },
      orgName: org.orgName,
      leagueName: org.leagueName,
    });
    expect((await hal.post("/v1/admin-invites/accept", { token })).body).toEqual({
      state: "admin",
    });
    // the token itself is only in the printed link: nothing else prints or stores it
    const stored = await w.sql<{ h: string }>(
      "select encode(token_hash, 'hex') as h from app.admin_invite where id = $1",
      [(looked as { inviteId: string }).inviteId],
    );
    expect(stored[0]?.h).toHaveLength(64);
    expect(JSON.stringify(w.logs)).not.toContain(token);
  });

  it("the https form is printed when LINKS_FORM=https", async () => {
    const org = await createOrg(w);
    const r = await operator(
      [
        "admin:invite",
        "--org",
        org.orgId,
        "--name",
        "Mail Person",
        "--email",
        "mail.person@example.test",
      ],
      { LINKS_FORM: "https" },
    );
    expect(r.code, r.err).toBe(0);
    expect(r.out).toMatch(/https:\/\/links\.example\.invalid\/a#t=[A-Za-z0-9_-]{43}/);
    const row = await w.sql<{ k: string; v: string }>(
      "select contact_kind::text as k, contact_value as v from app.admin_invite_contact where organization_id = $1",
      [org.orgId],
    );
    expect(row).toEqual([{ k: "email", v: "mail.person@example.test" }]);
  });

  it("is refused when the org already has an admin: no link is printed and no invite is created (SI-5)", async () => {
    const org = await createOrg(w);
    const hal = await w.signIn("cli-has-admin");
    await setUpFirstAdmin(w, hal, org.orgId);
    const before = await w.sql("select 1 from app.admin_invite where organization_id = $1", [
      org.orgId,
    ]);
    const r = await operator([
      "admin:invite",
      "--org",
      org.orgId,
      "--name",
      "Second",
      "--email",
      "second@example.test",
    ]);
    expect(r.code).not.toBe(0);
    expect(r.out + r.err).not.toMatch(/#t=/);
    expect(
      await w.sql("select 1 from app.admin_invite where organization_id = $1", [org.orgId]),
    ).toHaveLength(before.length);
  });

  it("needs an email: no --email is refused with a plain message, and --phone is not an option any more (025)", async () => {
    const org = await createOrg(w);
    const none = await operator(["admin:invite", "--org", org.orgId, "--name", "Nobody"]);
    expect(none.code).not.toBe(0);
    expect(none.err.trim()).toBe("Give --email: invites are for an email address.");
    expect(
      (
        await operator([
          "admin:invite",
          "--org",
          org.orgId,
          "--name",
          "Phone",
          "--phone",
          "+14155550143",
        ])
      ).code,
    ).not.toBe(0);
    expect(
      await w.sql("select 1 from app.admin_invite where organization_id = $1", [org.orgId]),
    ).toHaveLength(0);
  });

  it("admin:revoke-invite kills the link at once", async () => {
    const org = await createOrg(w);
    const x = await w.signIn("cli-revoke");
    const r = await operator([
      "admin:invite",
      "--org",
      org.orgId,
      "--name",
      "Rev",
      "--email",
      x.email,
    ]);
    const token = tokenOf(r.out);
    const inviteId = ((await lookup(x, token)) as { inviteId: string }).inviteId;
    const rv = await operator(["admin:revoke-invite", "--invite", inviteId]);
    expect(rv.code, rv.err).toBe(0);
    expect(await lookup(x, token)).toEqual({ state: "invalid" });
    expect(await orgAuditCount(w, org.orgId, "admin_invite.revoked")).toBe(1);
  });
});

describe("orgs:list, org:show, adult:find [quickstart §4]", () => {
  it("list the org with its counts, show its admins and open invites, find an adult by e-mail", async () => {
    const org = await createOrg(w);
    const hal = await w.signIn("cli-show-a");
    const ida = await w.signIn("cli-show-b");
    await setUpFirstAdmin(w, hal, org.orgId);
    await addCoAdminWithMfa(hal, org.orgId, ida);
    const list = await operator(["orgs:list"]);
    expect(list.code, list.err).toBe(0);
    const line = list.out.split("\n").find((l) => l.includes(org.orgName));
    expect(line, "the org is listed").toBeDefined();
    expect(line).toContain(org.leagueName);
    expect(line).toMatch(/\b2\b/); // active admins

    const show = await operator(["org:show", "--org", org.orgId]);
    expect(show.code, show.err).toBe(0);
    for (const name of [hal.firstName, ida.firstName]) expect(show.out).toContain(name);
    expect(show.out).not.toContain(hal.email); // e-mail only through adult:find, by exact address
    expect(show.out).toMatch(/active/);

    const found = await operator(["adult:find", "--email", ida.email]);
    expect(found.code, found.err).toBe(0);
    expect(found.out).toContain(ida.userId);
    expect(found.out).toContain(ida.firstName);
    const none = await operator(["adult:find", "--email", "nobody-here@example.test"]);
    expect(none.out).not.toMatch(UUID);
  });
});

// ===================================================================================================================
// 008a (specs/008-league-layer T013 + T016, contracts/api.md "Operator CLI"). Black-box like the rest of this file.
// Output: `org <id> added to <league name>` / `taken out of` / `moved from <a> to <b>`; refusals exit 1, change nothing and print one of
// `Not found.`, `<org> is already in <league>.`, `<org> has no league.`, `<org> is in <league>, not <expected>.`
// (by its name: spec "Changed after approval", 2026-12-04).
// ===================================================================================================================
const orgRef = (o: { orgId: string; orgName: string }) => o.orgName;
const leagueIdOf = async (orgId: string) =>
  (
    (
      await w.sql<{ league_id: string | null }>(
        "select league_id from app.organization where id = $1",
        [orgId],
      )
    )[0] as { league_id: string | null }
  ).league_id;
const changeEntries = async (orgId: string) => orgAuditCount(w, orgId, "org.league_changed");

describe('org:create without --league, orgs:list "No league" [US1-AS1, US1-AS7, FR-002, FR-008]', () => {
  it("creates an org with no league, prints its id, and audits one org.created with no league", async () => {
    const name = `Wimberley${rand()}`;
    const r = await operator(["org:create", "--name", name]);
    expect(r.code, r.err).toBe(0);
    expect(r.out.trim()).toMatch(new RegExp(`^org ${UUID.source}$`));
    const orgId = idOf(r);
    expect(await leagueIdOf(orgId)).toBeNull();
    const audit = await w.sql<{ action: string; league_id: string | null }>(
      "select action, league_id from audit.entry where organization_ids @> array[$1::uuid]",
      [orgId],
    );
    expect(audit).toEqual([{ action: "org.created", league_id: null }]);
  });

  it("with --league it still creates the org in that league and prints org <id>", async () => {
    const lg = await createLeague(w);
    const r = await operator(["org:create", "--league", lg.id, "--name", `InLeague${rand()}`]);
    expect(r.code, r.err).toBe(0);
    expect(r.out.trim()).toMatch(new RegExp(`^org ${UUID.source}$`));
    expect(await leagueIdOf(idOf(r))).toBe(lg.id);
  });

  it("orgs:list shows a standalone org as `league: No league` with its admin and invite counts, and a league org as `league: <name> (<id>)`", async () => {
    const standalone = await createStandaloneOrg(w);
    const withLeague = await createOrg(w);
    const list = await operator(["orgs:list"]);
    expect(list.code, list.err).toBe(0);
    const a = list.out.split("\n").find((l) => l.includes(standalone.orgName));
    expect(a, "the standalone org is listed").toBeDefined();
    expect(a).toContain("league: No league");
    expect(a).not.toMatch(/null|undefined/);
    expect(a).toMatch(/admins: 0/);
    expect(a).toMatch(/open invites: 0/);
    const b = list.out.split("\n").find((l) => l.includes(withLeague.orgName));
    expect(b).toContain(`league: ${withLeague.leagueName} (${withLeague.leagueId})`);
  });
});

describe("org:join-league, org:leave-league, org:move-league [US2-AS1..AS3, FR-003, FR-005, SC-002]", () => {
  it("join, move and leave print the contract's sentences and each write exactly one org.league_changed entry", async () => {
    const org = await createStandaloneOrg(w);
    const a = await createLeague(w);
    const b = await createLeague(w);

    const join = await operator(["org:join-league", "--org", org.orgId, "--league", a.id]);
    expect(join.code, join.err).toBe(0);
    expect(join.out.trim()).toBe(`org ${org.orgId} added to ${a.name}`);
    expect(await leagueIdOf(org.orgId)).toBe(a.id);
    expect(await changeEntries(org.orgId)).toBe(1);

    const move = await operator([
      "org:move-league",
      "--org",
      org.orgId,
      "--from",
      a.id,
      "--to",
      b.id,
    ]);
    expect(move.code, move.err).toBe(0);
    expect(move.out.trim()).toBe(`org ${org.orgId} moved from ${a.name} to ${b.name}`);
    expect(await leagueIdOf(org.orgId)).toBe(b.id);
    expect(await changeEntries(org.orgId)).toBe(2);

    const leave = await operator(["org:leave-league", "--org", org.orgId, "--league", b.id]);
    expect(leave.code, leave.err).toBe(0);
    expect(leave.out.trim()).toBe(`org ${org.orgId} taken out of ${b.name}`);
    expect(await leagueIdOf(org.orgId)).toBeNull();
    expect(await changeEntries(org.orgId)).toBe(3);
    const actors = await w.sql<{ actor_kind: string; actor_display_name: string }>(
      "select actor_kind, actor_display_name from audit.entry where action = 'org.league_changed' and organization_ids @> array[$1::uuid]",
      [org.orgId],
    );
    for (const e of actors)
      expect(e).toMatchObject({ actor_kind: "operator", actor_display_name: "Sports app team" });
  });

  it("the admins hear of a change once (org_league_changed, audience admin), and the org page shows the league", async () => {
    const x = await newStandaloneAdminOrg(w, "cli-lg");
    const a = await createLeague(w);
    expect((await operator(["org:join-league", "--org", x.org.orgId, "--league", a.id])).code).toBe(
      0,
    );
    const kinds = (await noticeKinds(x.admin)).filter((k) => k.startsWith("org_league_changed"));
    expect(kinds).toEqual(["org_league_changed:admin"]);
    expect((await orgDetail(x.admin, x.org.orgId)).league).toEqual({ id: a.id, name: a.name });
  });

  const refusal = (r: Result) => r.out + r.err;

  it("[US2-AS4] join a league the org is already in: exit 1, says it is already there, writes nothing", async () => {
    const org = await createStandaloneOrg(w);
    const a = await createLeague(w);
    await operator(["org:join-league", "--org", org.orgId, "--league", a.id]);
    const before = await changeEntries(org.orgId);
    const r = await operator(["org:join-league", "--org", org.orgId, "--league", a.id]);
    expect(r.code).toBe(1);
    expect(refusal(r)).toMatch(new RegExp(`${orgRef(org)} is already in ${a.name}\\.`));
    expect(await changeEntries(org.orgId)).toBe(before);
    expect(await leagueIdOf(org.orgId)).toBe(a.id);
  });

  it("[US2-AS5] take an org with no league out of a league: exit 1, says it has no league, writes nothing", async () => {
    const org = await createStandaloneOrg(w);
    const a = await createLeague(w);
    const r = await operator(["org:leave-league", "--org", org.orgId, "--league", a.id]);
    expect(r.code).toBe(1);
    expect(refusal(r)).toMatch(new RegExp(`${orgRef(org)} has no league\\.`));
    expect(await changeEntries(org.orgId)).toBe(0);
  });

  it("[FR-004, edge: a stale take-out or move] the org is in another league than the one named: exit 1, `<org> is in <league>, not <expected>.`", async () => {
    const org = await createStandaloneOrg(w);
    const a = await createLeague(w);
    const b = await createLeague(w);
    await operator(["org:join-league", "--org", org.orgId, "--league", a.id]);
    const leave = await operator(["org:leave-league", "--org", org.orgId, "--league", b.id]);
    expect(leave.code).toBe(1);
    expect(refusal(leave)).toMatch(new RegExp(`${orgRef(org)} is in ${a.name}, not ${b.name}\\.`));
    const move = await operator([
      "org:move-league",
      "--org",
      org.orgId,
      "--from",
      b.id,
      "--to",
      a.id,
    ]);
    expect(move.code).toBe(1);
    expect(refusal(move)).toMatch(new RegExp(`${orgRef(org)} is in ${a.name}, not ${b.name}\\.`));
    expect(await leagueIdOf(org.orgId)).toBe(a.id);
    expect(await changeEntries(org.orgId)).toBe(1);
  });

  it("[US2-AS4] a move to the league the org is already in is refused as already there", async () => {
    const org = await createStandaloneOrg(w);
    const a = await createLeague(w);
    await operator(["org:join-league", "--org", org.orgId, "--league", a.id]);
    const r = await operator(["org:move-league", "--org", org.orgId, "--from", a.id, "--to", a.id]);
    expect(r.code).toBe(1);
    expect(refusal(r)).toMatch(new RegExp(`${orgRef(org)} is already in ${a.name}\\.`));
    expect(await changeEntries(org.orgId)).toBe(1);
  });

  it("[review 008a] a no-op move of an org with no league says it has no league, not `already in .`", async () => {
    const org = await createStandaloneOrg(w);
    const a = await createLeague(w);
    const r = await operator(["org:move-league", "--org", org.orgId, "--from", a.id, "--to", a.id]);
    expect(r.code).toBe(1);
    expect(refusal(r)).toMatch(new RegExp(`${orgRef(org)} has no league\\.`));
    expect(await changeEntries(org.orgId)).toBe(0);
  });

  it("[US2-AS6] an unknown org or league: `Not found.`, exit 1, nothing changes", async () => {
    const org = await createStandaloneOrg(w);
    const a = await createLeague(w);
    const ghost = "00000000-0000-4000-8000-000000000000";
    const cases: string[][] = [
      ["org:join-league", "--org", ghost, "--league", a.id],
      ["org:join-league", "--org", org.orgId, "--league", ghost],
      ["org:leave-league", "--org", ghost, "--league", a.id],
      ["org:move-league", "--org", ghost, "--from", a.id, "--to", a.id],
      ["org:move-league", "--org", org.orgId, "--from", ghost, "--to", a.id],
    ];
    for (const args of cases) {
      const r = await operator(args);
      expect(r.code, args.join(" ")).toBe(1);
      expect(refusal(r), args.join(" ")).toContain("Not found.");
    }
    expect(await leagueIdOf(org.orgId)).toBeNull();
    expect(await changeEntries(org.orgId)).toBe(0);
  });

  it("a missing option is a usage error, exit 1, nothing changes; the usage lists the move commands and the league admin commands", async () => {
    const org = await createStandaloneOrg(w);
    for (const args of [
      ["org:join-league", "--org", org.orgId],
      ["org:leave-league", "--league", org.orgId],
      ["org:move-league", "--org", org.orgId, "--from", org.orgId],
    ]) {
      const r = await operator(args);
      expect(r.code, args.join(" ")).toBe(1);
    }
    const usage = await operator([]);
    for (const c of [
      "org:join-league",
      "org:leave-league",
      "org:move-league",
      "league:invite-admin",
      "league:show",
      "league:revoke-invite",
    ])
      expect(usage.err + usage.out).toContain(c);
    expect(await changeEntries(org.orgId)).toBe(0);
  });
});

describe("mfa:reset [FR-004, FR-010, US3-3]", () => {
  it("needs --identity-checked; then removes the second step everywhere, deletes the gotrue factor, notifies the other admins and the person", async () => {
    const org = await createOrg(w);
    const owner = await w.signIn("cli-mfa-o");
    const lost = await w.signIn("cli-mfa-l");
    await setUpFirstAdmin(w, owner, org.orgId);
    const added = await addCoAdminWithMfa(owner, org.orgId, lost);
    expect((await lost.get(`/v1/admin/orgs/${org.orgId}`)).status).toBe(200);

    const refused = await operator(["mfa:reset", "--adult", lost.userId]);
    expect(refused.code).not.toBe(0);
    expect(parsed(await lost.get("/v1/mfa"), 200, MfaStatus).factor).not.toBeNull();
    expect(await gotrueFactorCount(w, lost.userId)).toBe(1);

    const lostRefresh = await refreshTokenOf(w, lost.sessionId);
    const r = await operator(["mfa:reset", "--adult", lost.userId, "--identity-checked"]);
    expect(r.code, r.err).toBe(0);
    expectError(await lost.get("/v1/mfa"), 401, "unauthenticated"); // every session of theirs ended (F1)
    expect(await refreshStatus(lostRefresh)).toBeGreaterThanOrEqual(400);
    expect(
      await w.sql("select 1 from auth.sessions where user_id = $1 and id = $2", [
        lost.userId,
        lost.sessionId,
      ]),
    ).toHaveLength(0);
    const lostNew = await w.secondSession(lost);
    expect(parsed(await lostNew.get("/v1/mfa"), 200, MfaStatus).factor).toBeNull();
    expectError(await lostNew.get(`/v1/admin/orgs/${org.orgId}`), 403, "mfa_required");
    expect(await gotrueFactorCount(w, lost.userId)).toBe(0);
    const f = await w.sql<{ status: string; removed_reason: string; removed_by_kind: string }>(
      "select status::text, removed_reason::text, removed_by_kind::text from app.mfa_factor where auth_factor_id = $1",
      [added.mfa.factorId],
    );
    expect(f).toEqual([
      { status: "removed", removed_reason: "operator_reset", removed_by_kind: "operator" },
    ]);
    expect(await orgAuditCount(w, org.orgId, "admin.mfa_reset")).toBe(1);
    expect((await noticeKinds(owner)).filter((k) => k.startsWith("admin_mfa_reset"))).toEqual([
      "admin_mfa_reset:admin",
    ]);
    expect((await noticeKinds(lostNew)).filter((k) => k.startsWith("admin_mfa_reset"))).toEqual([
      "admin_mfa_reset:subject",
    ]);
    const items = (
      await owner.get<{ items: { kind: string; params: { method?: string } }[] }>("/v1/notices")
    ).body.items;
    expect(items.find((i) => i.kind === "admin_mfa_reset")?.params.method).toBe("operator");
  });

  it("an adult with no second step: a clear failure, nothing changes", async () => {
    const org = await createOrg(w);
    const x = await w.signIn("cli-mfa-none");
    await makeFirstAdmin(w, x, org.orgId); // an admin who never set up a second step
    const before = await orgAuditCount(w, org.orgId);
    const r = await operator(["mfa:reset", "--adult", x.userId, "--identity-checked"]);
    expect(r.code).not.toBe(0);
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
  });
});

describe("admin:remove and admin:restore [FR-004, FR-017]", () => {
  it("the operator can remove the LAST admin (an adult cannot), the org stays, a new first-admin invite is allowed, and restore brings the admin back", async () => {
    const org = await createOrg(w);
    const hal = await w.signIn("cli-last");
    await setUpFirstAdmin(w, hal, org.orgId);
    const membershipId = (
      await w.sql<{ id: string }>(
        "select id from app.membership where organization_id = $1 and adult_id = $2",
        [org.orgId, hal.userId],
      )
    )[0]?.id as string;

    expect((await operator(["admin:remove", "--membership", membershipId])).code).not.toBe(0); // needs --identity-checked
    expect(
      (
        await w.sql<{ status: string }>("select status::text from app.membership where id = $1", [
          membershipId,
        ])
      )[0]?.status,
    ).toBe("active");

    const rm = await operator(["admin:remove", "--membership", membershipId, "--identity-checked"]);
    expect(rm.code, rm.err).toBe(0);
    expect(
      (
        await w.sql<{ status: string; ended_by_kind: string; ended_by_adult_id: string | null }>(
          "select status::text, ended_by_kind::text, ended_by_adult_id from app.membership where id = $1",
          [membershipId],
        )
      )[0],
    ).toEqual({ status: "removed", ended_by_kind: "operator", ended_by_adult_id: null });
    expect(await w.sql("select 1 from app.organization where id = $1", [org.orgId])).toHaveLength(
      1,
    );
    expectError(await hal.get(`/v1/admin/orgs/${org.orgId}`), 404, "not_found");
    expect((await hal.get<{ admin: { orgCount: number } }>("/v1/me")).body.admin.orgCount).toBe(0);
    expect((await noticeKinds(hal)).filter((k) => k.startsWith("admin_removed"))).toEqual([
      "admin_removed:subject",
    ]);

    // no admin left: the operator may invite a new first admin again
    const inv = await operator([
      "admin:invite",
      "--org",
      org.orgId,
      "--name",
      "Replacement",
      "--email",
      "replacement@example.test",
    ]);
    expect(inv.code, inv.err).toBe(0);

    const restore = await operator([
      "admin:restore",
      "--membership",
      membershipId,
      "--identity-checked",
    ]);
    expect(restore.code, restore.err).toBe(0);
    expect((await hal.get<{ admin: { orgCount: number } }>("/v1/me")).body.admin.orgCount).toBe(1);
    expect(await orgAuditCount(w, org.orgId, "admin.restored")).toBe(1);
    // a restored admin is an admin whose second step is still on file: they still need to pass the check
    const phone = await w.secondSession(hal);
    expectError(await phone.get(`/v1/admin/orgs/${org.orgId}`), 403, "mfa_required");
  });

  it("restoring an active admin is refused", async () => {
    const org = await createOrg(w);
    const hal = await w.signIn("cli-restore-active");
    await setUpFirstAdmin(w, hal, org.orgId);
    const membershipId = (
      await w.sql<{ id: string }>("select id from app.membership where organization_id = $1", [
        org.orgId,
      ])
    )[0]?.id as string;
    expect(
      (await operator(["admin:restore", "--membership", membershipId, "--identity-checked"])).code,
    ).not.toBe(0);
  });
});

describe("league:rename and org:rename [FR-019]", () => {
  it("rename, and every admin of the org (or of every org in the league) is told with old and new names", async () => {
    const org = await createOrg(w);
    const hal = await w.signIn("cli-rn");
    await setUpFirstAdmin(w, hal, org.orgId);
    const newOrg = `Renamed${rand()}`;
    const newLeague = `RenamedLeague${rand()}`;
    expect((await operator(["org:rename", "--org", org.orgId, "--name", newOrg])).code).toBe(0);
    expect(
      (await operator(["league:rename", "--league", org.leagueId, "--name", newLeague])).code,
    ).toBe(0);
    const d = await orgDetail(hal, org.orgId);
    expect(d.name).toBe(newOrg);
    expect(d.league?.name).toBe(newLeague);
    const kinds = (await noticeKinds(hal))
      .filter((k) => k.startsWith("org_renamed") || k.startsWith("league_renamed"))
      .sort();
    expect(kinds).toEqual(["league_renamed:admin", "org_renamed:admin"]);
  });
});

describe("the CLI's own hygiene [Principle II, FR-025]", () => {
  it("never prints the database password or the secret key, even when it fails", async () => {
    for (const args of [
      ["league:create", "--name", `L${rand()}`],
      ["org:create", "--name", "x"],
      ["no-such-command"],
      [],
    ]) {
      const r = await operator(args);
      for (const secret of [operatorPassword, stack.secretKey]) {
        expect(r.out).not.toContain(secret);
        expect(r.err).not.toContain(secret);
      }
    }
    expect((await operator(["no-such-command"])).code).not.toBe(0);
  });

  it("without OPERATOR_DATABASE_URL it stops and names the variable only", async () => {
    const r = await operator(["orgs:list"], { OPERATOR_DATABASE_URL: undefined });
    expect(r.code).not.toBe(0);
    expect(r.out + r.err).toContain("OPERATOR_DATABASE_URL");
  });

  it("the operator role reaches ops.* and nothing else (no app, authz or audit access)", async () => {
    const sql = postgres(operatorUrl, { max: 1, prepare: false, onnotice: () => {} });
    try {
      expect(await sql`select count(*)::int as n from ops.list_orgs()`).toHaveLength(1);
      for (const q of [
        "select 1 from app.adult limit 1",
        "select 1 from audit.entry limit 1",
        "select authz.has_permission(null, 'staff.read')",
        "select app.my_mfa_status()",
      ])
        await expect(sql.unsafe(q), q).rejects.toMatchObject({ code: "42501" });
    } finally {
      await sql.end({ timeout: 5 });
    }
  });

  it("neither the API's role nor the signed-in role can call ops.* (execute is never granted to them)", async () => {
    for (const role of ["authenticated", "api_service", "anon", "service_role"])
      await expect(
        w.sql(`set local role ${role}; select ops.create_league('nope')`),
        role,
      ).rejects.toMatchObject({ code: "42501" });
    expect(await w.sql("select 1 from app.league where name = 'nope'")).toHaveLength(0);
  });
});
