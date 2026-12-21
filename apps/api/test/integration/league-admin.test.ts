// areas: league, admin, staff
/**
 * 008b league admin (specs/008b-league-admin): US1 (the operator invites the first league admin, who accepts, sets up the
 * second sign-in step and reads the league page) and US3 (the operator's league commands), end to end through the API and the
 * real operator CLI. Tests-first (T009): migrations 58-60, the league routes, the contracts and the CLI commands do not exist yet.
 * Expectations come from spec.md, contracts/api.md ("New and changed endpoints", "Operator CLI") and data-model.md §3-§4.
 * Isolation (FR-015, FR-016, SC-002) is in league-isolation.test.ts.
 */
import {
  AdminInviteLookupResponse,
  LeagueActivityResponse,
  LeagueDetail,
  LeaguesResponse,
  MfaStatus,
  RolesResponse,
} from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  fullName,
  leagueAuditCount,
  leagueWorld,
  makeLeagueAdmin,
  type OperatorCli,
  operatorCli,
  operatorLeagueInvite,
  setUpLeagueAdmin,
  tokenFromCliOutput,
  UUID_RE,
} from "./_league-util.js";
import {
  ageMfaCheck,
  createLeague,
  createOrg,
  enrollMfa,
  expectError,
  mustPassMfaCheck,
  newInviteToken,
  parsed,
  setUpFirstAdmin,
  tokenHashHex,
  wrongMfaAnswer,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
let cli: OperatorCli;
beforeAll(async () => {
  w = await createWorld();
  cli = await operatorCli(w);
});
afterAll(async () => {
  await w.close();
});

const OPERATOR = { kind: "operator" } as const;
const ALL_LEAGUE_PERMISSIONS = ["league.read", "league_admins.read", "league_activity.read"];
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

const leagues = async (a: Actor) => parsed(await a.get("/v1/admin/leagues"), 200, LeaguesResponse);
const detail = async (a: Actor, id: string) =>
  parsed(await a.get(`/v1/admin/leagues/${id}`), 200, LeagueDetail);
const activity = async (a: Actor, id: string, query: Record<string, string | number> = {}) =>
  parsed(await a.get(`/v1/admin/leagues/${id}/activity`, { query }), 200, LeagueActivityResponse);
const lookup = async (a: Actor, token: string) =>
  parsed(await a.post("/v1/admin-invites/lookup", { token }), 200, AdminInviteLookupResponse);
const me = async (a: Actor) =>
  (await a.get("/v1/me")).body as { admin: { orgCount: number; leagueCount: number } };
const mfaStatus = async (a: Actor) => parsed(await a.get("/v1/mfa"), 200, MfaStatus);
const rand = () => Math.random().toString(36).slice(2, 8);
const newPerson = (tag: string) => w.signIn(`${tag}-${rand()}`);

/** A world plus a league admin of HCYFL with the second step set up, named like the spec's Carla. */
async function hcWithAdmin(tag: string) {
  const lw = await leagueWorld(w);
  const carla = await newPerson(`${tag}-carla`);
  const mfa = await setUpLeagueAdmin(w, carla, lw.hc.id);
  return { lw, carla, mfa };
}

// ===================================================================================================================
// US1
// ===================================================================================================================
describe("[US1, SC-001] from `league:invite-admin` to the league page", () => {
  it("one CLI command, one link, then on the phone only Accept and the second-step setup; no other step", async () => {
    const lw = await leagueWorld(w);
    const carla = await newPerson("sc1-carla");

    // Step 0 (operator): one command. Step 1 is the person's sign-in, which is not an API call counted here.
    const inv = await cli([
      "league:invite-admin",
      "--league",
      lw.hc.id,
      "--name",
      "Carla Mendez",
      "--email",
      carla.email,
    ]);
    expect(inv.code, inv.err).toBe(0);
    const token = tokenFromCliOutput(inv.out);

    // The phone: every write the person makes between the link and the league page.
    const writes: string[] = [];
    const looked = await carla.post("/v1/admin-invites/lookup", { token }); // the invitation screen: not a decision
    expect(looked.status).toBe(200);
    expect(await me(carla)).toMatchObject({ admin: { orgCount: 0, leagueCount: 0 } });
    expect((await carla.post("/v1/admin-invites/accept", { token })).body).toEqual({
      state: "admin",
    });
    writes.push("accept");
    // Accepted: the Admin tab shows (leagueCount), and the gate asks for the second step before anything is read.
    expect(await me(carla)).toMatchObject({ admin: { orgCount: 0, leagueCount: 1 } });
    expectError(await carla.get("/v1/admin/leagues"), 403, "mfa_required");
    expect((await mfaStatus(carla)).adminLeagueCount).toBe(1);
    await enrollMfa(carla);
    writes.push("second step");

    // The league page: the leagues list names exactly one league, and its detail opens at once.
    const list = await leagues(carla);
    expect(list.leagues).toHaveLength(1);
    const page = await detail(carla, (list.leagues[0] as { id: string }).id);
    expect(page.id).toBe(lw.hc.id);
    expect(page.name).toBe(lw.hc.name);
    // Spec SC-001: invite command, one link, then sign-in, Accept, second-step setup; nothing else.
    expect(writes).toEqual(["accept", "second step"]);
  });

  it("CLI output is exactly four lines: invite id, expiry, link, the one-time notice; the contact is not printed", async () => {
    const { lw } = await hcWithAdmin("cli-out");
    const email = `glenn-${rand()}@example.test`;
    const r = await cli([
      "league:invite-admin",
      "--league",
      lw.hc.id,
      "--name",
      "Glenn Hartley",
      "--email",
      email,
    ]);
    expect(r.code, r.err).toBe(0);
    expect(r.lines).toHaveLength(4);
    // contracts/api.md "Operator CLI": invite <id> / expires <ISO time> / link <a#t= link> / Send the link yourself...
    expect(r.lines[0]).toMatch(new RegExp(`^invite ${UUID_RE.source}$`));
    expect(r.lines[1]).toMatch(/^expires \d{4}-\d{2}-\d{2}T/);
    const expires = new Date((r.lines[1] as string).slice("expires ".length)).getTime();
    expect(Math.abs(expires - (Date.now() + 7 * 86_400_000))).toBeLessThan(5 * 60_000); // FR-001: 7 days
    expect(r.lines[2]).toMatch(/^link sportsmgmt:\/\/a#t=[A-Za-z0-9_-]{43}$/);
    expect(r.lines[3]).toBe("Send the link yourself. It is shown only now.");
    expect(r.out + r.err).not.toContain(email);
    expect(r.out + r.err).not.toContain("Glenn");
  });

  it("[US1-AS1, FR-001, SC-003] stores only the token's hash and the contact apart, writes exactly one audit entry", async () => {
    const lw = await leagueWorld(w);
    const before = await leagueAuditCount(w, lw.hc.id);
    const beforeCreated = await leagueAuditCount(w, lw.hc.id, "league_invite.created");
    const email = `carla-${rand()}@example.test`;
    const r = await cli([
      "league:invite-admin",
      "--league",
      lw.hc.id,
      "--name",
      "Carla Mendez",
      "--email",
      email,
    ]);
    expect(r.code, r.err).toBe(0);
    const inviteId = (new RegExp(`^invite (${UUID_RE.source})$`).exec(r.lines[0] as string) ??
      [])[1];
    const token = tokenFromCliOutput(r.out);
    const rows = await w.sql<{ h: string; league_id: string; status: string; name: string }>(
      "select encode(token_hash, 'hex') as h, league_id, status::text, invitee_name as name from app.league_invite where id = $1",
      [inviteId],
    );
    expect(rows).toEqual([
      { h: tokenHashHex(token), league_id: lw.hc.id, status: "pending", name: "Carla Mendez" },
    ]);
    const contact = await w.sql<{ k: string; v: string }>(
      "select contact_kind::text as k, contact_value as v from app.league_invite_contact where invite_id = $1",
      [inviteId],
    );
    expect(contact).toEqual([{ k: "email", v: email }]);
    expect(await leagueAuditCount(w, lw.hc.id)).toBe(before + 1);
    expect(await leagueAuditCount(w, lw.hc.id, "league_invite.created")).toBe(beforeCreated + 1);
    const entry = await w.sql<{ actor_kind: string; invite_id: string; organization_ids: unknown }>(
      "select actor_kind, invite_id, organization_ids from audit.entry where action = 'league_invite.created' and invite_id = $1",
      [inviteId],
    );
    expect(entry).toEqual([
      { actor_kind: "operator", invite_id: inviteId, organization_ids: null },
    ]);
    expect(JSON.stringify(w.logs)).not.toContain(token);
  });

  it("the https link form is printed when LINKS_FORM=https", async () => {
    const lw = await leagueWorld(w);
    const r = await cli(
      [
        "league:invite-admin",
        "--league",
        lw.hc.id,
        "--name",
        "Mail Person",
        "--email",
        "mail.person@example.test",
      ],
      { LINKS_FORM: "https" },
    );
    expect(r.code, r.err).toBe(0);
    expect(r.lines[2]).toMatch(/^link https:\/\/links\.example\.invalid\/a#t=[A-Za-z0-9_-]{43}$/);
    const row = await w.sql<{ k: string; v: string }>(
      "select contact_kind::text as k, contact_value as v from app.league_invite_contact where league_id = $1",
      [lw.hc.id],
    );
    expect(row).toEqual([{ k: "email", v: "mail.person@example.test" }]);
    expect(r.out + r.err).not.toContain("+14155550142");
  });

  it("[US1-AS2, FR-005] the link looks up as valid_league: the operator invited, the league, the role and its second step", async () => {
    const lw = await leagueWorld(w);
    const carla = await newPerson("lookup-carla");
    const { inviteId, token } = await operatorLeagueInvite(w, lw.hc.id, {
      email: carla.email,
      name: "Carla Mendez",
    });
    const looked = await lookup(carla, token);
    expect(looked).toMatchObject({
      state: "valid_league",
      inviteId,
      inviter: { kind: "operator" },
      leagueName: lw.hc.name,
      role: { label: "League admin", needsMfa: true },
    });
    expect((looked as { role: { description: string } }).role.description).not.toBe("");
    // lookup decides nothing: the person is still no admin
    expect(await me(carla)).toMatchObject({ admin: { leagueCount: 0 } });
  });

  it("[US1-AS3, SC-003] accepting makes her a league admin at once with one audit entry and one activity line", async () => {
    const { lw, carla } = await hcWithAdmin("acc-ref"); // a reader who already holds MFA
    const joiner = await newPerson("acc-joiner");
    const { token } = await operatorLeagueInvite(w, lw.hc.id, {
      email: joiner.email,
      name: "Joiner Person",
    });
    const beforeAudit = await leagueAuditCount(w, lw.hc.id);
    const beforeItems = (await activity(carla, lw.hc.id, { limit: 50 })).items.length;
    const beforeAccepted = await leagueAuditCount(w, lw.hc.id, "league_invite.accepted");
    expect((await joiner.post("/v1/admin-invites/accept", { token })).body).toEqual({
      state: "admin",
    });
    expect(await leagueAuditCount(w, lw.hc.id)).toBe(beforeAudit + 1);
    expect(await leagueAuditCount(w, lw.hc.id, "league_invite.accepted")).toBe(beforeAccepted + 1);
    const items = (await activity(carla, lw.hc.id, { limit: 50 })).items;
    expect(items).toHaveLength(beforeItems + 1);
    expect(items[0]).toMatchObject({
      action: "league_invite.accepted",
      actor: { kind: "adult", name: fullName(joiner), isMe: false },
      subject: { name: fullName(joiner) },
      role: { label: "League admin" },
    });
    const row = await w.sql<{ league_id: string; status: string; source: string | null }>(
      "select league_id, status::text, source_invite_id as source from app.league_membership where adult_id = $1",
      [joiner.userId],
    );
    expect(row).toMatchObject([{ league_id: lw.hc.id, status: "active" }]);
    expect(row[0]?.source).not.toBeNull();
    // the link is single use
    expectError(await joiner.post("/v1/admin-invites/accept", { token }), 410, "invite_invalid");
  });

  it("[US1-AS5, FR-010, FR-015] the league page: name, count, members by name, admins and open invites, the five newest lines", async () => {
    const { lw, carla } = await hcWithAdmin("page");
    const glennEmail = `glenn-${rand()}@example.test`;
    const glenn = await operatorLeagueInvite(w, lw.hc.id, {
      email: glennEmail,
      name: "Glenn Hartley",
    });
    const page = await detail(carla, lw.hc.id);
    expect(page.name).toBe(lw.hc.name);
    expect(page.memberOrgCount).toBe(4);
    // Alphabetical by name; Round Rock (the other league) and Wimberley (standalone) are absent.
    expect(page.members).toEqual([
      { id: lw.chargers.orgId, name: lw.chargers.orgName },
      { id: lw.comfort.orgId, name: lw.comfort.orgName },
      { id: lw.fredericksburg.orgId, name: lw.fredericksburg.orgName },
      { id: lw.kerrville.orgId, name: lw.kerrville.orgName },
    ]);
    expect(page.permissions).toEqual(ALL_LEAGUE_PERMISSIONS);
    expect(page.admins).toHaveLength(1);
    expect(page.admins[0]).toMatchObject({
      firstName: carla.firstName,
      lastName: carla.lastName,
      isMe: true,
      roleLabel: "League admin",
    });
    expect(page.admins[0]?.since).toMatch(ISO);
    expect(page.openInvites).toHaveLength(1);
    expect(page.openInvites[0]).toMatchObject({
      inviteId: glenn.inviteId,
      inviteeName: "Glenn Hartley",
    });
    expect(page.openInvites[0]?.createdAt).toMatch(ISO);
    expect(page.openInvites[0]?.expiresAt).toMatch(ISO);
    // The five newest lines: league.created and four org.created plus three Carla events exist, so it is cut at five.
    expect(page.activity).toHaveLength(5);
    expect(page.activity.slice(0, 4).map((i) => i.action)).toEqual([
      "league_invite.created", // Glenn's invite, just made
      "admin.mfa_enrolled",
      "league_invite.accepted",
      "league_invite.created", // Carla's
    ]);
    // No contact reaches the page.
    expect(JSON.stringify(page)).not.toContain(glennEmail);
    expect(JSON.stringify(page)).not.toContain(carla.email);
  });

  it("a league with no members and no one else: empty lists, zero count", async () => {
    const lg = await createLeague(w, `Empty League ${rand()}`);
    const carla = await newPerson("empty-carla");
    await setUpLeagueAdmin(w, carla, lg.id);
    const page = await detail(carla, lg.id);
    expect(page).toMatchObject({ memberOrgCount: 0, members: [], openInvites: [] });
    const list = await leagues(carla);
    expect(list.leagues).toEqual([
      { id: lg.id, name: lg.name, memberOrgCount: 0, roleLabels: ["League admin"] },
    ]);
  });

  it("[US1-AS4] a league admin of two leagues lists both by name, each with its own count and role labels", async () => {
    const lw = await leagueWorld(w);
    const carla = await newPerson("two-carla");
    await setUpLeagueAdmin(w, carla, lw.hc.id);
    await makeLeagueAdmin(w, carla, lw.ct.id);
    const list = await leagues(carla);
    // "Central Texas ..." sorts before "Hill Country ..." (same suffix on both names)
    expect(list.leagues).toEqual([
      { id: lw.ct.id, name: lw.ct.name, memberOrgCount: 1, roleLabels: ["League admin"] },
      { id: lw.hc.id, name: lw.hc.name, memberOrgCount: 4, roleLabels: ["League admin"] },
    ]);
    expect(await me(carla)).toMatchObject({ admin: { orgCount: 0, leagueCount: 2 } });
    expect((await detail(carla, lw.ct.id)).members.map((m) => m.name)).toEqual([
      lw.roundRock.orgName,
    ]);
  });

  it("a league admin who holds no org role gets {orgs: []} from the org list", async () => {
    const { carla } = await hcWithAdmin("orgs-empty");
    const res = await carla.get("/v1/admin/orgs");
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({ orgs: [] });
  });
});

// ===================================================================================================================
// Endpoints: shapes, ordering, 404 before 403
// ===================================================================================================================
describe("GET /v1/admin/leagues [contracts/api.md]", () => {
  it("is {leagues: []} for someone who holds no league-area permission, even without a fresh check", async () => {
    const nobody = await newPerson("nobody");
    expect((await nobody.get("/v1/admin/leagues")).body).toEqual({ leagues: [] });
    const orgAdmin = await newPerson("orgadmin");
    const org = await createOrg(w);
    await setUpFirstAdmin(w, orgAdmin, org.orgId);
    await ageMfaCheck(w, orgAdmin, "8 days");
    expect((await orgAdmin.get("/v1/admin/leagues")).body).toEqual({ leagues: [] });
  });

  it("is 403 mfa_required when I hold a league role but the check isn't fresh, and reveals nothing", async () => {
    const { lw, carla } = await hcWithAdmin("stale-list");
    await ageMfaCheck(w, carla, "8 days");
    const res = await carla.get("/v1/admin/leagues");
    expectError(res, 403, "mfa_required");
    expect(JSON.stringify(res.body)).not.toContain(lw.hc.name);
  });
});

describe("GET /v1/admin/leagues/{id} and /activity: 404 hidden before 403 mfa_required", () => {
  it("held but not fresh: 403 mfa_required on both; not held (other league, an org id, a standalone id, an unknown id): 404 not_found", async () => {
    const { lw, carla } = await hcWithAdmin("order");
    await ageMfaCheck(w, carla, "8 days");
    for (const suffix of ["", "/activity"]) {
      expectError(await carla.get(`/v1/admin/leagues/${lw.hc.id}${suffix}`), 403, "mfa_required");
      for (const notMine of [
        lw.ct.id,
        lw.chargers.orgId, // an org id, not a league
        lw.wimberley.orgId,
        "00000000-0000-4000-8000-00000000dead",
      ]) {
        expectError(await carla.get(`/v1/admin/leagues/${notMine}${suffix}`), 404, "not_found");
      }
    }
  });

  it("a signed-in person with no role at all gets 404, not 403", async () => {
    const lw = await leagueWorld(w);
    const nobody = await newPerson("nobody-detail");
    expectError(await nobody.get(`/v1/admin/leagues/${lw.hc.id}`), 404, "not_found");
    expectError(await nobody.get(`/v1/admin/leagues/${lw.hc.id}/activity`), 404, "not_found");
  });
});

describe("GET /v1/admin/leagues/{id}/activity [FR-012, data-model §4]", () => {
  it("newest first, with the shape of each action's item; pages by cursor with nothing repeated or lost", async () => {
    const { lw, carla } = await hcWithAdmin("act");
    const glenn = await operatorLeagueInvite(w, lw.hc.id, {
      email: `glenn-${rand()}@example.test`,
      name: "Glenn Hartley",
    });
    await cli(["league:revoke-invite", "--invite", glenn.inviteId]);
    const all = await activity(carla, lw.hc.id, { limit: 50 });
    expect(all.nextCursor).toBeNull();
    const actions = all.items.map((i) => i.action);
    // newest first: revoked, Glenn's created, Carla's mfa, accepted, Carla's created, then the setup (4 orgs, the league)
    expect(actions.slice(0, 5)).toEqual([
      "league_invite.revoked",
      "league_invite.created",
      "admin.mfa_enrolled",
      "league_invite.accepted",
      "league_invite.created",
    ]);
    expect(actions.filter((a) => a === "org.created")).toHaveLength(4);
    expect(actions.filter((a) => a === "league.created")).toHaveLength(1);
    expect(actions).toHaveLength(10);
    const times = all.items.map((i) => Date.parse(i.at));
    expect([...times].sort((a, b) => b - a)).toEqual(times);

    const [revoked, created, enrolled, accepted] = all.items;
    expect(revoked).toMatchObject({
      actor: OPERATOR,
      subject: { name: "Glenn Hartley" },
      role: { label: "League admin" },
      org: null,
      changes: [],
      method: null,
    });
    expect(created).toMatchObject({ actor: OPERATOR, subject: { name: "Glenn Hartley" } });
    expect(enrolled).toMatchObject({
      actor: { kind: "adult", name: fullName(carla), isMe: true },
      method: "passkey",
      role: null,
    });
    expect(accepted).toMatchObject({
      actor: { kind: "adult", name: fullName(carla), isMe: true },
      subject: { name: fullName(carla) },
      role: { label: "League admin" },
    });
    const orgCreated = all.items.find(
      (i) => i.action === "org.created" && i.org?.name === lw.kerrville.orgName,
    );
    expect(orgCreated).toMatchObject({
      actor: OPERATOR,
      org: { name: lw.kerrville.orgName },
      changes: [{ field: "league", before: null, after: lw.hc.name }],
    });
    expect(all.items.at(-1)).toMatchObject({ action: "league.created", actor: OPERATOR });

    const seen: string[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 20; page++) {
      const p: LeagueActivityResponse = await activity(carla, lw.hc.id, {
        limit: 3,
        ...(cursor === null ? {} : { cursor }),
      });
      expect(p.items.length).toBeLessThanOrEqual(3);
      seen.push(...p.items.map((i) => i.id));
      cursor = p.nextCursor;
      if (cursor === null) break;
    }
    expect(seen).toEqual(all.items.map((i) => i.id));
    expect(new Set(seen).size).toBe(seen.length);
  });

  it("a league rename and an org added later show as lines; the league page uses the new name at once", async () => {
    const { lw, carla } = await hcWithAdmin("rename");
    const newName = `Renamed ${rand()}`;
    await w.sql("select ops.rename_league($1::uuid, $2)", [lw.hc.id, newName]);
    const added = await createOrg(w, {
      leagueId: lw.hc.id,
      leagueName: newName,
      orgName: `Newcomers ${rand()}`,
    });
    expect((await detail(carla, lw.hc.id)).name).toBe(newName);
    const items = (await activity(carla, lw.hc.id, { limit: 50 })).items;
    expect(items[0]).toMatchObject({
      action: "org.created",
      org: { name: added.orgName },
      changes: [{ field: "league", before: null, after: newName }],
    });
    expect(items[1]).toMatchObject({
      action: "league.renamed",
      actor: OPERATOR,
      changes: [{ field: "name", before: lw.hc.name, after: newName }],
    });
  });
});

// ===================================================================================================================
// Invitee states and audit counts (US1 AS7/AS8, US3 AS4, SC-003)
// ===================================================================================================================
describe("league invite lookup, accept and decline states [FR-005, FR-006, US1-AS7, US1-AS8, US3-AS4]", () => {
  it("[US3-AS4, FR-006] a second invite for a league the person already administers closes as already_league_admin and changes nothing", async () => {
    const { lw, carla } = await hcWithAdmin("already");
    const second = await operatorLeagueInvite(w, lw.hc.id, {
      email: carla.email,
      name: "Carla Again",
    });
    const looked = await lookup(carla, second.token);
    expect(looked).toMatchObject({ state: "already_league_admin" });
    const itemsBefore = (await activity(carla, lw.hc.id, { limit: 50 })).items.length;
    const members = () =>
      w.sql<{ n: number }>(
        "select count(*)::int as n from app.league_membership where league_id = $1 and adult_id = $2",
        [lw.hc.id, carla.userId],
      );
    const membersBefore = await members();
    const res = await carla.post("/v1/admin-invites/accept", { token: second.token });
    expect(res.body).toEqual({ state: "already_league_admin" });
    expect(await members()).toEqual(membersBefore);
    // The invite is closed: not open on the page, not usable again.
    expect((await detail(carla, lw.hc.id)).openInvites).toEqual([]);
    expect(await lookup(carla, second.token)).toEqual({ state: "invalid" });
    // data-model §4: league_invite.closed_already_admin is audited but not shown in activity
    expect((await activity(carla, lw.hc.id, { limit: 50 })).items).toHaveLength(itemsBefore);
    expect(await leagueAuditCount(w, lw.hc.id, "league_invite.closed_already_admin")).toBe(1);
  });

  it("[US1-AS7, SC-003] declining closes the invite, writes one audit entry and one activity line, and gives no Admin tab", async () => {
    const { lw, carla } = await hcWithAdmin("decl");
    const glenn = await newPerson("decl-glenn");
    const { token } = await operatorLeagueInvite(w, lw.hc.id, {
      email: glenn.email,
      name: "Glenn Hartley",
    });
    const beforeAudit = await leagueAuditCount(w, lw.hc.id);
    const beforeItems = (await activity(carla, lw.hc.id, { limit: 50 })).items.length;
    const res = await glenn.post("/v1/admin-invites/decline", { token });
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    expect(await leagueAuditCount(w, lw.hc.id)).toBe(beforeAudit + 1);
    expect(await leagueAuditCount(w, lw.hc.id, "league_invite.declined")).toBe(1);
    const items = (await activity(carla, lw.hc.id, { limit: 50 })).items;
    expect(items).toHaveLength(beforeItems + 1);
    expect(items[0]).toMatchObject({
      action: "league_invite.declined",
      actor: { kind: "adult", name: fullName(glenn), isMe: false },
      role: { label: "League admin" },
    });
    expect(await me(glenn)).toMatchObject({ admin: { orgCount: 0, leagueCount: 0 } });
    expect((await detail(carla, lw.hc.id)).openInvites).toEqual([]);
    expect(await lookup(glenn, token)).toEqual({ state: "invalid" });
    expectError(await glenn.post("/v1/admin-invites/decline", { token }), 410, "invite_invalid");
    expectError(await glenn.post("/v1/admin-invites/accept", { token }), 410, "invite_invalid");
  });

  it("[US1-AS8, FR-003, SC-003] cancelling an open invite stops the link, writes one audit entry and one activity line", async () => {
    const { lw, carla } = await hcWithAdmin("revoke");
    const glenn = await newPerson("revoke-glenn");
    const { inviteId, token } = await operatorLeagueInvite(w, lw.hc.id, {
      email: glenn.email,
      name: "Glenn Hartley",
    });
    expect((await detail(carla, lw.hc.id)).openInvites.map((i) => i.inviteeName)).toEqual([
      "Glenn Hartley",
    ]);
    const beforeAudit = await leagueAuditCount(w, lw.hc.id);
    const beforeItems = (await activity(carla, lw.hc.id, { limit: 50 })).items.length;
    const r = await cli(["league:revoke-invite", "--invite", inviteId]);
    expect(r.code, r.err).toBe(0);
    expect(r.lines).toEqual([`invite ${inviteId} revoked`]);
    expect(await leagueAuditCount(w, lw.hc.id)).toBe(beforeAudit + 1);
    expect(await leagueAuditCount(w, lw.hc.id, "league_invite.revoked")).toBe(1);
    const items = (await activity(carla, lw.hc.id, { limit: 50 })).items;
    expect(items).toHaveLength(beforeItems + 1);
    expect(items[0]).toMatchObject({
      action: "league_invite.revoked",
      actor: OPERATOR,
      subject: { name: "Glenn Hartley" },
      role: { label: "League admin" },
    });
    expect(await lookup(glenn, token)).toEqual({ state: "invalid" });
    expectError(await glenn.post("/v1/admin-invites/accept", { token }), 410, "invite_invalid");
    expect((await detail(carla, lw.hc.id)).openInvites).toEqual([]);
  });

  it("an expired invite is invalid on lookup, accept and decline, and is not an open invite on the page", async () => {
    const { lw, carla } = await hcWithAdmin("expired");
    const glenn = await newPerson("expired-glenn");
    const { inviteId, token } = await operatorLeagueInvite(w, lw.hc.id, {
      email: glenn.email,
      name: "Glenn Hartley",
    });
    await w.sql(
      "update app.league_invite set created_at = now() - interval '8 days', expires_at = now() - interval '1 day' where id = $1",
      [inviteId],
    );
    expect(await lookup(glenn, token)).toEqual({ state: "invalid" });
    expectError(await glenn.post("/v1/admin-invites/accept", { token }), 410, "invite_invalid");
    expectError(await glenn.post("/v1/admin-invites/decline", { token }), 410, "invite_invalid");
    expect((await detail(carla, lw.hc.id)).openInvites).toEqual([]);
  });

  it("an unknown token is invalid for lookup (not a league or an org invite)", async () => {
    const nobody = await newPerson("unknown-token");
    expect(await lookup(nobody, newInviteToken())).toEqual({ state: "invalid" });
  });

  it("an org invite link still looks up as an org invite (the dispatch by target changes nothing for orgs)", async () => {
    const org = await createOrg(w);
    const hal = await newPerson("org-still");
    const token = newInviteToken();
    await w.sql(
      "select ops.create_admin_invite($1::uuid, $2, 'email'::app.contact_kind, $3, decode($4, 'hex'))",
      [org.orgId, "Hal Admin", hal.email, tokenHashHex(token)],
    );
    expect(await lookup(hal, token)).toMatchObject({ state: "valid", orgName: org.orgName });
  });
});

// ===================================================================================================================
// me, MFA, roles
// ===================================================================================================================
describe("me.admin.leagueCount and the second step for a league-only admin [FR-007, FR-008]", () => {
  it("leagueCount counts leagues where I hold a league-area permission, without the second step; orgCount is unchanged", async () => {
    const lw = await leagueWorld(w);
    const dana = await newPerson("dana");
    await setUpFirstAdmin(w, dana, lw.chargers.orgId);
    expect(await me(dana)).toMatchObject({ admin: { orgCount: 1, leagueCount: 0 } });
    await makeLeagueAdmin(w, dana, lw.hc.id);
    expect(await me(dana)).toMatchObject({ admin: { orgCount: 1, leagueCount: 1 } });
    await ageMfaCheck(w, dana, "8 days"); // not fresh: the tab still shows
    expect(await me(dana)).toMatchObject({ admin: { orgCount: 1, leagueCount: 1 } });
  });

  it("a league-only admin can enrol: MfaStatus carries adminLeagueCount 1 and adminOrgCount 0, and enrolment succeeds", async () => {
    const lw = await leagueWorld(w);
    const carla = await newPerson("enrol-carla");
    await makeLeagueAdmin(w, carla, lw.hc.id);
    const before = await mfaStatus(carla);
    expect(before).toMatchObject({ adminOrgCount: 0, adminLeagueCount: 1, factor: null });
    await enrollMfa(carla); // asserts 200 on enroll and verify
    const after = await mfaStatus(carla);
    expect(after).toMatchObject({ adminLeagueCount: 1, check: { fresh: true } });
    expect(after.factor).not.toBeNull();
  });

  it("someone who is no admin of anything is still refused (not_admin) and has adminLeagueCount 0", async () => {
    const nobody = await newPerson("not-admin");
    expect(await mfaStatus(nobody)).toMatchObject({ adminOrgCount: 0, adminLeagueCount: 0 });
    expectError(await nobody.post("/v1/mfa/enroll", { kind: "passkey" }), 403, "not_admin");
  });

  it("an org-only admin has adminLeagueCount 0; one factor serves a dual-role admin (both counts 1)", async () => {
    const lw = await leagueWorld(w);
    const dana = await newPerson("dual-mfa");
    const mfa = await setUpFirstAdmin(w, dana, lw.chargers.orgId);
    expect(await mfaStatus(dana)).toMatchObject({ adminOrgCount: 1, adminLeagueCount: 0 });
    await makeLeagueAdmin(w, dana, lw.hc.id);
    const status = await mfaStatus(dana);
    expect(status).toMatchObject({ adminOrgCount: 1, adminLeagueCount: 1 });
    expect(status.factor?.kind).toBe(mfa.kind); // no second factor was asked for (FR-008)
    expect((await detail(dana, lw.hc.id)).id).toBe(lw.hc.id); // the same check opens the league
  });

  it("[US2-AS3] a dual-role person passes one second step, then reads the league and her org in the same session", async () => {
    const lw = await leagueWorld(w);
    const dana = await newPerson("dual-one-check");
    const mfa = await setUpFirstAdmin(w, dana, lw.chargers.orgId);
    await makeLeagueAdmin(w, dana, lw.hc.id);
    await ageMfaCheck(w, dana, "8 days"); // the check is stale for both
    expectError(await dana.get(`/v1/admin/leagues/${lw.hc.id}`), 403, "mfa_required");
    expectError(await dana.get(`/v1/admin/orgs/${lw.chargers.orgId}`), 403, "mfa_required");
    await mustPassMfaCheck(dana, mfa); // one answer
    expect((await dana.get(`/v1/admin/leagues/${lw.hc.id}`)).status).toBe(200);
    expect((await dana.get(`/v1/admin/orgs/${lw.chargers.orgId}`)).status).toBe(200);
  });
});

describe("GET /v1/roles omits league roles [contracts/api.md, R5]", () => {
  it("every listed role is org or team scoped and no league permission is listed on any role", async () => {
    const { carla } = await hcWithAdmin("roles");
    const lw = await leagueWorld(w);
    const orgAdmin = await newPerson("roles-orgadmin");
    await setUpFirstAdmin(w, orgAdmin, lw.chargers.orgId);
    for (const who of [orgAdmin, carla]) {
      const roles = parsed(await who.get("/v1/roles"), 200, RolesResponse).roles;
      expect(roles.length).toBeGreaterThan(0);
      for (const r of roles) {
        expect(["org", "team"]).toContain(r.scope as string);
        expect(r.label).not.toBe("League admin");
        expect(r.permissions.filter((p) => (p as string).startsWith("league"))).toEqual([]);
        expect(r.invitable && (r.scope as string) === "league").toBe(false);
      }
    }
  });
});

// ===================================================================================================================
// FR-013, FR-012: second-step events of a league-only admin show in the league's activity
// ===================================================================================================================
describe("second-step lockout and operator reset of a league admin [FR-012, FR-013, edge cases]", () => {
  it("five wrong tries lock her out and the league's activity says so; the operator's reset is a line too", async () => {
    const lw = await leagueWorld(w);
    const carla = await newPerson("lock-carla");
    const glenn = await newPerson("lock-glenn");
    await setUpLeagueAdmin(w, carla, lw.hc.id);
    await setUpLeagueAdmin(w, glenn, lw.hc.id); // the reader, with his own fresh check
    for (let i = 0; i < 5; i++) await wrongMfaAnswer(carla);
    let items = (await activity(glenn, lw.hc.id, { limit: 50 })).items;
    expect(items[0]).toMatchObject({
      action: "admin.mfa_locked_out",
      actor: { kind: "adult", name: fullName(carla), isMe: false },
    });
    expect(await leagueAuditCount(w, lw.hc.id, "admin.mfa_locked_out")).toBe(1);

    const reset = await cli(["mfa:reset", "--adult", carla.userId, "--identity-checked"]);
    expect(reset.code, reset.err).toBe(0);
    items = (await activity(glenn, lw.hc.id, { limit: 50 })).items;
    expect(items[0]).toMatchObject({
      action: "admin.mfa_reset",
      actor: OPERATOR,
      subject: { name: fullName(carla) },
      method: "operator",
    });
    expect(await leagueAuditCount(w, lw.hc.id, "admin.mfa_reset")).toBe(1);
    // the reset removed her factor and did not remove her role
    // (the reset signs every phone of hers out, as for an org admin: she signs in again first)
    expect((await mfaStatus(await w.secondSession(carla))).adminLeagueCount).toBe(1);
    expect((await detail(glenn, lw.hc.id)).admins.map((a) => a.firstName).sort()).toEqual(
      [carla.firstName, glenn.firstName].sort(),
    );
  });

  it("the set-up of the second step is a league activity line only for the person's leagues", async () => {
    const { lw, carla } = await hcWithAdmin("enrol-line");
    const other = await hcWithAdmin("enrol-other"); // another league world
    const mine = (await activity(carla, lw.hc.id, { limit: 50 })).items;
    expect(mine.filter((i) => i.action === "admin.mfa_enrolled")).toHaveLength(1);
    const theirs = (await activity(other.carla, other.lw.hc.id, { limit: 50 })).items;
    expect(theirs.filter((i) => i.action === "admin.mfa_enrolled")).toHaveLength(1);
  });
});

// ===================================================================================================================
// US3: the operator's league commands
// ===================================================================================================================
describe("league:invite-admin refusals [US3-AS2, US3-AS3, FR-002]", () => {
  const invites = async (leagueId: string) =>
    (
      await w.sql<{ n: number }>(
        "select count(*)::int as n from app.league_invite where league_id = $1",
        [leagueId],
      )
    )[0]?.n;

  it("[US3-AS3] an unknown league id prints `Not found.`, exits 1 and writes nothing", async () => {
    const before = (
      await w.sql<{ n: number }>("select count(*)::int as n from app.league_invite")
    )[0]?.n;
    const r = await cli([
      "league:invite-admin",
      "--league",
      "00000000-0000-4000-8000-00000000beef",
      "--name",
      "Nobody",
      "--email",
      "nobody@example.test",
    ]);
    expect(r.code).toBe(1);
    expect(r.err.trim()).toBe("Not found.");
    expect(r.out).toBe("");
    expect(
      (await w.sql<{ n: number }>("select count(*)::int as n from app.league_invite"))[0]?.n,
    ).toBe(before);
    // a standalone org's id is not a league either
    const lw = await leagueWorld(w);
    const orgId = await cli([
      "league:invite-admin",
      "--league",
      lw.wimberley.orgId,
      "--name",
      "Nobody",
      "--email",
      "nobody@example.test",
    ]);
    expect(orgId.code).toBe(1);
    expect(orgId.err.trim()).toBe("Not found.");
  });

  it("an email is required: no --email is refused with the shared wording, writing nothing; --phone is not an option (025)", async () => {
    const lw = await leagueWorld(w);
    const none = await cli(["league:invite-admin", "--league", lw.hc.id, "--name", "X Y"]);
    expect(none.code).toBe(1);
    expect(none.err.trim()).toBe("Give --email: invites are for an email address.");
    const phone = await cli([
      "league:invite-admin",
      "--league",
      lw.hc.id,
      "--name",
      "X Y",
      "--phone",
      "+14155550142",
    ]);
    expect(phone.code).not.toBe(0);
    expect(await invites(lw.hc.id)).toBe(0);
  });

  it("[FR-002] the 11th admin-or-invite is refused with the league's name and nothing is written; an open invite counts, a closed one doesn't", async () => {
    const lg = await createLeague(w, `Full League ${rand()}`);
    const made: string[] = [];
    for (let i = 0; i < 9; i++)
      made.push(
        (await operatorLeagueInvite(w, lg.id, { email: `f${i}-${rand()}@example.test` })).inviteId,
      );
    const carla = await newPerson("full-carla");
    await makeLeagueAdmin(w, carla, lg.id); // the 10th: an active admin counts as much as an open invite
    const auditBefore = await leagueAuditCount(w, lg.id);
    const invitesBefore = await invites(lg.id);
    const refused = await cli([
      "league:invite-admin",
      "--league",
      lg.id,
      "--name",
      "Eleventh",
      "--email",
      `eleventh-${rand()}@example.test`,
    ]);
    expect(refused.code).toBe(1);
    expect(refused.err.trim()).toBe(`${lg.name} already has 10 league admins and open invites.`);
    expect(refused.out).toBe("");
    expect(await invites(lg.id)).toBe(invitesBefore);
    expect(await leagueAuditCount(w, lg.id)).toBe(auditBefore);
    // Cancelling one frees a place.
    expect((await cli(["league:revoke-invite", "--invite", made[0] as string])).code).toBe(0);
    const ok = await cli([
      "league:invite-admin",
      "--league",
      lg.id,
      "--name",
      "Eleventh",
      "--email",
      `eleventh-${rand()}@example.test`,
    ]);
    expect(ok.code, ok.err).toBe(0);
  });
});

describe("league:show [US3-AS1, FR-004]", () => {
  it("prints the league, each admin (name, since, second step), each open invite and each member; no contact", async () => {
    const lw = await leagueWorld(w);
    const carla = await newPerson("show-carla");
    const luis = await newPerson("show-luis");
    const mfaCarla = await setUpLeagueAdmin(w, carla, lw.hc.id);
    await makeLeagueAdmin(w, luis, lw.hc.id); // no second step yet
    const glennEmail = `glenn-${rand()}@example.test`;
    const glenn = await operatorLeagueInvite(w, lw.hc.id, {
      email: glennEmail,
      name: "Glenn Hartley",
    });
    const revoked = await operatorLeagueInvite(w, lw.hc.id, {
      email: `r-${rand()}@example.test`,
      name: "Gone Person",
    });
    await cli(["league:revoke-invite", "--invite", revoked.inviteId]);

    const r = await cli(["league:show", "--league", lw.hc.id]);
    expect(r.code, r.err).toBe(0);
    expect(r.lines[0]).toBe(`league ${lw.hc.id}  ${lw.hc.name}`);
    const rest = r.lines.slice(1);
    const adminLine = (a: Actor, factor: string) =>
      new RegExp(
        `^admin  ${UUID_RE.source}  ${fullName(a)}  since \\d{4}-\\d{2}-\\d{2}T[^ ]+  second step: ${factor}$`,
      );
    const admins = rest.filter((l) => l.startsWith("admin  "));
    expect(admins).toHaveLength(2);
    const carlaLine = admins.find((l) => l.includes(fullName(carla)));
    const luisLine = admins.find((l) => l.includes(fullName(luis)));
    expect(carlaLine).toMatch(adminLine(carla, mfaCarla.kind));
    expect(luisLine).toMatch(adminLine(luis, "none"));
    const invitesOut = rest.filter((l) => l.startsWith("invite  "));
    expect(invitesOut).toHaveLength(1);
    expect(invitesOut[0]).toMatch(
      new RegExp(`^invite  ${glenn.inviteId}  Glenn Hartley  expires \\d{4}-\\d{2}-\\d{2}T[^ ]+$`),
    );
    expect(rest.filter((l) => l.startsWith("member  "))).toEqual(
      [lw.chargers, lw.comfort, lw.fredericksburg, lw.kerrville].map(
        (o) => `member  ${o.orgId}  ${o.orgName}`,
      ),
    );
    // order: admins, then invites, then members; nothing else is printed
    const kinds = rest.map((l) => l.split(" ")[0]);
    expect(kinds).toEqual([...kinds].sort((a, b) => order(a) - order(b)));
    expect(rest).toHaveLength(2 + 1 + 4);
    // no contact; no ids of orgs outside the league
    expect(r.out).not.toContain(glennEmail);
    expect(r.out).not.toContain(carla.email);
    expect(r.out).not.toContain(lw.roundRock.orgId);
    expect(r.out).not.toContain(lw.wimberley.orgId);
    expect(r.out).not.toContain("Gone Person");
  });

  it("a league with nobody: the three empty lines", async () => {
    const lg = await createLeague(w, `Bare League ${rand()}`);
    const r = await cli(["league:show", "--league", lg.id]);
    expect(r.code, r.err).toBe(0);
    expect(r.lines).toEqual([
      `league ${lg.id}  ${lg.name}`,
      "No league admins.",
      "No open invites.",
      "No member organizations.",
    ]);
  });

  it("[US3-AS3] an unknown league: `Not found.`, exit 1", async () => {
    const r = await cli(["league:show", "--league", "00000000-0000-4000-8000-00000000beef"]);
    expect(r.code).toBe(1);
    expect(r.err.trim()).toBe("Not found.");
    expect(r.out).toBe("");
  });
});
const order = (k: string | undefined): number =>
  ["league", "admin", "invite", "member"].indexOf(k ?? "");

describe("league:revoke-invite refusals [contracts/api.md]", () => {
  it("an unknown invite is `Not found.`; a used or already-cancelled invite is `That invite is not valid.`", async () => {
    const unknown = await cli([
      "league:revoke-invite",
      "--invite",
      "00000000-0000-4000-8000-00000000beef",
    ]);
    expect(unknown.code).toBe(1);
    expect(unknown.err.trim()).toBe("Not found.");

    const lw = await leagueWorld(w);
    const carla = await newPerson("rv-carla");
    const used = await operatorLeagueInvite(w, lw.hc.id, {
      email: carla.email,
      name: "Carla Mendez",
    });
    await carla.post("/v1/admin-invites/accept", { token: used.token });
    const afterUse = await cli(["league:revoke-invite", "--invite", used.inviteId]);
    expect(afterUse.code).toBe(1);
    expect(afterUse.err.trim()).toBe("That invite is not valid.");

    const open = await operatorLeagueInvite(w, lw.hc.id, {
      email: `x-${rand()}@example.test`,
      name: "Glenn Hartley",
    });
    expect((await cli(["league:revoke-invite", "--invite", open.inviteId])).code).toBe(0);
    const twice = await cli(["league:revoke-invite", "--invite", open.inviteId]);
    expect(twice.code).toBe(1);
    expect(twice.err.trim()).toBe("That invite is not valid.");
    // the audit trail has exactly one revocation
    expect(await leagueAuditCount(w, lw.hc.id, "league_invite.revoked")).toBe(1);
  });

  it("an org admin invite id is not a league invite: `Not found.`", async () => {
    const org = await createOrg(w);
    const rows = await w.sql<{ id: string }>(
      "select ops.create_admin_invite($1::uuid, 'X Y', 'email'::app.contact_kind, $2, decode($3, 'hex')) as id",
      [org.orgId, `o-${rand()}@example.test`, tokenHashHex(newInviteToken())],
    );
    const r = await cli(["league:revoke-invite", "--invite", (rows[0] as { id: string }).id]);
    expect(r.code).toBe(1);
    expect(r.err.trim()).toBe("Not found.");
  });
});
