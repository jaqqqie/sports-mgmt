// areas: admin, staff
/**
 * SC-004 / FR-023 / US2-8 over HTTP: three orgs in two leagues (O1 and O2 share a league), an adult who is both an admin
 * and a guardian, a removed admin who still has a fresh check, pending and awaiting invitees. No persona reads or
 * changes anything of an org they are not an active, MFA-checked admin of, and a foreign id looks exactly like an
 * unknown id. Tests-first: routes/admin*.ts and the 002 migrations do not exist yet.
 */
import { randomUUID } from "node:crypto";
import { OrgsResponse } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  addCoAdmin,
  addCoAdminWithMfa,
  addDivision,
  addTeam,
  coachUser,
  createOrg,
  createSeason,
  divisionBody,
  expectError,
  inviteCoAdmin,
  makeFirstAdmin,
  membershipIdOf,
  noticeKinds,
  orgDetail,
  parsed,
  seasonBody,
  setUpFirstAdmin,
  teamBody,
  teamStaffUrl,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  // The route sweeps below send several hundred requests as one adult; the default 120/min limiter would answer 429.
  // A clock that moves one second per limiter check keeps the limiter in play but out of the way.
  // Invite create is 20 a day: move the clock a day per limiter check.
  const DAY_MS = 24 * 60 * 60 * 1000;
  let t = Date.now();
  w = await createWorld({ limiterNow: () => (t += DAY_MS) });
});
afterAll(async () => {
  await w.close();
});

interface OrgFixture {
  orgId: string;
  orgName: string;
  leagueName: string;
  /** a membership of another admin in this org */
  membershipId: string;
  pendingInviteId: string;
  awaitingInviteId: string;
  /** 004: this org's season and its one division */
  seasonId: string;
  seasonName: string;
  divisionId: string;
  divisionName: string;
  /** 005: this org's team in that division */
  teamId: string;
  teamName: string;
  /**
   * 006: targets of the staff routes. Placeholders here (a refusal never looks them up); the coach describe below
   * replaces them with a real coach's ids.
   */
  staffAssignmentId: string;
  staffAdultId: string;
  staffMembershipId: string;
}
interface Fixture {
  hal: Actor;
  ida: Actor;
  dana: Actor;
  jon: Actor;
  kim: Actor;
  lee: Actor;
  mia: Actor;
  olga: Actor;
  danaChildId: string;
  olgaChildId: string;
  o1: OrgFixture;
  o2: OrgFixture;
  o3: OrgFixture;
}
let f: Fixture;

const staffPlaceholders = () => ({
  staffAssignmentId: randomUUID(),
  staffAdultId: randomUUID(),
  staffMembershipId: randomUUID(),
});

async function openInvites(admin: Actor, orgId: string, tag: string) {
  const pendingPerson = await w.signIn(`iso-pend-${tag}`);
  const awaitingPerson = await w.signIn(`iso-await-${tag}`);
  const pending = await inviteCoAdmin(admin, orgId, pendingPerson, "Pending Person");
  const awaiting = await inviteCoAdmin(admin, orgId, awaitingPerson, "Awaiting Person");
  await awaitingPerson.post("/v1/admin-invites/accept", { token: awaiting.token });
  return { pending, awaiting, pendingPerson, awaitingPerson };
}

beforeAll(async () => {
  // leagues and orgs: L1 = {O1, O2}, L2 = {O3}
  const o1 = await createOrg(w, { leagueName: "HCYFL", orgName: "Chargers" });
  const o2 = await createOrg(w, {
    leagueId: o1.leagueId,
    leagueName: "HCYFL",
    orgName: "Mustangs",
  });
  const o3 = await createOrg(w, { leagueName: "Hill Country", orgName: "Rams" });

  const [hal, ida, dana, jon, kim, olga] = (await Promise.all(
    ["hal", "ida", "dana", "jon", "kim", "olga"].map((n) => w.signIn(`iso-${n}`)),
  )) as [Actor, Actor, Actor, Actor, Actor, Actor];

  await setUpFirstAdmin(w, hal, o1.orgId);
  await setUpFirstAdmin(w, dana, o2.orgId);
  await setUpFirstAdmin(w, ida, o3.orgId); // Ida: O3 by the operator ...
  await addCoAdmin(hal, o1.orgId, ida); // ... and O1 by Hal
  await addCoAdmin(dana, o2.orgId, jon); // Jon: awaiting MFA setup
  const kimAdded = await addCoAdminWithMfa(hal, o1.orgId, kim);
  await hal.post(`/v1/admin/orgs/${o1.orgId}/admins/${kimAdded.membershipId}/remove`); // Kim: removed, factor kept

  const danaChild = await w.createChild(dana, { firstName: "Danakid" });
  const olgaChild = await w.createChild(olga, { firstName: "Olgakid" });

  const i1 = await openInvites(hal, o1.orgId, "o1");
  const i2 = await openInvites(dana, o2.orgId, "o2");
  const i3 = await openInvites(ida, o3.orgId, "o3");

  // 004: one season with one division in each org, made by that org's own admin (two leagues, three orgs)
  const mkSeason = async (admin: Actor, orgId: string, tag: string) => {
    const season = await createSeason(admin, orgId, { name: `${tag} Fall 2027` });
    const page = await addDivision(admin, orgId, season.id, { name: `${tag} 5th` });
    const divisionId = (page.divisions[0] as { id: string }).id;
    // 005: one team in it (two leagues, three orgs; the same team name would be allowed, the names differ for the text checks)
    const withTeam = await addTeam(admin, orgId, season.id, divisionId, { name: `${tag} Navy` });
    return {
      seasonId: season.id,
      seasonName: season.name,
      divisionId,
      divisionName: `${tag} 5th`,
      teamId: (withTeam.divisions[0] as { teams: { id: string }[] }).teams[0]?.id as string,
      teamName: `${tag} Navy`,
    };
  };
  const s1 = await mkSeason(hal, o1.orgId, "Alpha");
  const s2 = await mkSeason(dana, o2.orgId, "Bravo");
  const s3 = await mkSeason(ida, o3.orgId, "Charlie");

  f = {
    hal,
    ida,
    dana,
    jon,
    kim,
    olga,
    lee: i1.pendingPerson,
    mia: i1.awaitingPerson,
    danaChildId: danaChild.id,
    olgaChildId: olgaChild.id,
    o1: {
      orgId: o1.orgId,
      orgName: o1.orgName,
      leagueName: o1.leagueName,
      membershipId: await membershipIdOf(hal, o1.orgId, ida),
      pendingInviteId: i1.pending.inviteId,
      awaitingInviteId: i1.awaiting.inviteId,
      ...s1,
      ...staffPlaceholders(),
    },
    o2: {
      orgId: o2.orgId,
      orgName: o2.orgName,
      leagueName: o2.leagueName,
      membershipId: await membershipIdOf(dana, o2.orgId, dana),
      pendingInviteId: i2.pending.inviteId,
      awaitingInviteId: i2.awaiting.inviteId,
      ...s2,
      ...staffPlaceholders(),
    },
    o3: {
      orgId: o3.orgId,
      orgName: o3.orgName,
      leagueName: o3.leagueName,
      membershipId: await membershipIdOf(ida, o3.orgId, ida),
      pendingInviteId: i3.pending.inviteId,
      awaitingInviteId: i3.awaiting.inviteId,
      ...s3,
      ...staffPlaceholders(),
    },
  };
}, 120_000);

type Route = {
  name: string;
  method: "GET" | "POST" | "PATCH";
  path: (o: OrgFixture) => string;
  body?: unknown;
};
const ROUTES: Route[] = [
  { name: "org page", method: "GET", path: (o) => `/v1/admin/orgs/${o.orgId}` },
  { name: "org activity", method: "GET", path: (o) => `/v1/admin/orgs/${o.orgId}/activity` },
  {
    name: "create invite",
    method: "POST",
    path: (o) => `/v1/admin/orgs/${o.orgId}/invites`,
    body: { inviteeName: "Intruder", contact: { kind: "email", value: "intruder@example.test" } },
  },
  {
    name: "admin detail",
    method: "GET",
    path: (o) => `/v1/admin/orgs/${o.orgId}/admins/${o.membershipId}`,
  },
  {
    name: "remove admin",
    method: "POST",
    path: (o) => `/v1/admin/orgs/${o.orgId}/admins/${o.membershipId}/remove`,
  },
  {
    name: "reset second step",
    method: "POST",
    path: (o) => `/v1/admin/orgs/${o.orgId}/admins/${o.membershipId}/reset-mfa`,
  },
  { name: "leave", method: "POST", path: (o) => `/v1/admin/orgs/${o.orgId}/leave` },
  {
    name: "reshare invite",
    method: "POST",
    path: (o) => `/v1/admin/invites/${o.pendingInviteId}/reshare`,
  },
  {
    name: "revoke invite",
    method: "POST",
    path: (o) => `/v1/admin/invites/${o.pendingInviteId}/revoke`,
  },
  {
    name: "acceptance",
    method: "GET",
    path: (o) => `/v1/admin/invites/${o.awaitingInviteId}/acceptance`,
  },
  {
    name: "confirm",
    method: "POST",
    path: (o) => `/v1/admin/invites/${o.awaitingInviteId}/confirm`,
  },
  { name: "reject", method: "POST", path: (o) => `/v1/admin/invites/${o.awaitingInviteId}/reject` },
];
// 004 (FR-011, SC-003): the 11 season routes, with valid bodies so only isolation can refuse them
const SEASON_ROUTES: Route[] = [
  {
    name: "archived seasons",
    method: "GET",
    path: (o) => `/v1/admin/orgs/${o.orgId}/seasons/archived`,
  },
  {
    name: "copy sources",
    method: "GET",
    path: (o) => `/v1/admin/orgs/${o.orgId}/seasons/copy-sources`,
  },
  {
    name: "create season",
    method: "POST",
    path: (o) => `/v1/admin/orgs/${o.orgId}/seasons`,
    body: seasonBody({ name: "Intruder Season" }),
  },
  {
    name: "season page",
    method: "GET",
    path: (o) => `/v1/admin/orgs/${o.orgId}/seasons/${o.seasonId}`,
  },
  {
    name: "edit season",
    method: "PATCH",
    path: (o) => `/v1/admin/orgs/${o.orgId}/seasons/${o.seasonId}`,
    body: { name: "Intruder Rename", expectedVersion: 1 },
  },
  {
    name: "archive season",
    method: "POST",
    path: (o) => `/v1/admin/orgs/${o.orgId}/seasons/${o.seasonId}/archive`,
    body: { expectedVersion: 1 },
  },
  {
    name: "restore season",
    method: "POST",
    path: (o) => `/v1/admin/orgs/${o.orgId}/seasons/${o.seasonId}/restore`,
    body: { expectedVersion: 1 },
  },
  {
    name: "delete season",
    method: "POST",
    path: (o) => `/v1/admin/orgs/${o.orgId}/seasons/${o.seasonId}/delete`,
    body: { expectedVersion: 1 },
  },
  {
    name: "add division",
    method: "POST",
    path: (o) => `/v1/admin/orgs/${o.orgId}/seasons/${o.seasonId}/divisions`,
    body: divisionBody({ name: "Intruder Division" }),
  },
  {
    name: "edit division",
    method: "PATCH",
    path: (o) => `/v1/admin/orgs/${o.orgId}/seasons/${o.seasonId}/divisions/${o.divisionId}`,
    body: { name: "Intruder Division Rename", expectedVersion: 1 },
  },
  {
    name: "remove division",
    method: "POST",
    path: (o) => `/v1/admin/orgs/${o.orgId}/seasons/${o.seasonId}/divisions/${o.divisionId}/remove`,
    body: { expectedVersion: 1 },
  },
];
// 005 (FR-009, SC-004): the 5 team routes, with valid bodies so only isolation can refuse them
const TEAM_ROUTES: Route[] = [
  {
    name: "add team",
    method: "POST",
    path: (o) => `/v1/admin/orgs/${o.orgId}/seasons/${o.seasonId}/divisions/${o.divisionId}/teams`,
    body: teamBody({ name: "Intruder Team" }),
  },
  {
    name: "edit team",
    method: "PATCH",
    path: (o) => `/v1/admin/orgs/${o.orgId}/seasons/${o.seasonId}/teams/${o.teamId}`,
    body: { name: "Intruder Team Rename", expectedVersion: 1 },
  },
  {
    name: "archive team",
    method: "POST",
    path: (o) => `/v1/admin/orgs/${o.orgId}/seasons/${o.seasonId}/teams/${o.teamId}/archive`,
    body: { expectedVersion: 1 },
  },
  {
    name: "restore team",
    method: "POST",
    path: (o) => `/v1/admin/orgs/${o.orgId}/seasons/${o.seasonId}/teams/${o.teamId}/restore`,
    body: { expectedVersion: 1 },
  },
  {
    name: "delete team",
    method: "POST",
    path: (o) => `/v1/admin/orgs/${o.orgId}/seasons/${o.seasonId}/teams/${o.teamId}/delete`,
    body: { expectedVersion: 1 },
  },
];
SEASON_ROUTES.push(...TEAM_ROUTES);
ROUTES.push(...SEASON_ROUTES);
// 006 (SC-004, FR-007): the staff routes and a coach invite, with valid bodies so only isolation can refuse them
const STAFF_ROUTES: Route[] = [
  {
    name: "create coach invite",
    method: "POST",
    path: (o) => `/v1/admin/orgs/${o.orgId}/invites`,
    body: {
      id: "00000000-0000-4000-8000-0000000000e1",
      inviteeName: "Intruder",
      contact: { kind: "email", value: "intruder@example.test" },
      roleKey: "coach",
      teamId: "00000000-0000-4000-8000-0000000000e2",
      position: "assistant",
    },
  },
  { name: "staff page", method: "GET", path: (o) => `/v1/admin/orgs/${o.orgId}/staff` },
  {
    name: "person page",
    method: "GET",
    path: (o) => `/v1/admin/orgs/${o.orgId}/people/${o.staffAdultId}`,
  },
  {
    name: "assign staff",
    method: "POST",
    path: (o) => teamStaffUrl(o.orgId, o.seasonId, o.teamId),
    body: {
      id: "00000000-0000-4000-8000-0000000000e3",
      adultId: "00000000-0000-4000-8000-0000000000e4",
      roleKey: "coach",
      position: "assistant",
    },
  },
  {
    name: "change position",
    method: "POST",
    path: (o) => `${teamStaffUrl(o.orgId, o.seasonId, o.teamId)}/${o.staffAssignmentId}/position`,
    body: { expectedVersion: 1, position: "assistant", expectedHeadAssignmentId: null },
  },
  {
    name: "remove from team",
    method: "POST",
    path: (o) => `${teamStaffUrl(o.orgId, o.seasonId, o.teamId)}/${o.staffAssignmentId}/remove`,
    body: { expectedVersion: 1 },
  },
  {
    name: "remove from staff",
    method: "POST",
    path: (o) => `/v1/admin/orgs/${o.orgId}/memberships/${o.staffMembershipId}/remove-from-staff`,
    body: { expectedAssignmentIds: [] },
  },
];
ROUTES.push(...STAFF_ROUTES);
const UNKNOWN: OrgFixture = {
  orgId: "00000000-0000-4000-8000-0000000000a1",
  orgName: "",
  leagueName: "",
  membershipId: "00000000-0000-4000-8000-0000000000a2",
  pendingInviteId: "00000000-0000-4000-8000-0000000000a3",
  awaitingInviteId: "00000000-0000-4000-8000-0000000000a4",
  seasonId: "00000000-0000-4000-8000-0000000000a5",
  seasonName: "",
  divisionId: "00000000-0000-4000-8000-0000000000a6",
  divisionName: "",
  teamId: "00000000-0000-4000-8000-0000000000a7",
  teamName: "",
  staffAssignmentId: "00000000-0000-4000-8000-0000000000a8",
  staffAdultId: "00000000-0000-4000-8000-0000000000a9",
  staffMembershipId: "00000000-0000-4000-8000-0000000000aa",
};

async function hit(who: Actor, r: Route, o: OrgFixture) {
  return who.request(r.method, r.path(o), r.body === undefined ? {} : { json: r.body });
}
const errorOf = (b: unknown) => (b as { error: { code: string; message: string } }).error;

describe("[SC-004, FR-023, US2-8] nobody touches an org they are not an active, checked admin of", () => {
  // persona -> orgs they do NOT administer
  const FOREIGN = (): [string, Actor, OrgFixture[]][] => [
    ["hal (O1)", f.hal, [f.o2, f.o3]],
    ["ida (O1 + O3, two leagues)", f.ida, [f.o2]],
    ["dana (O2, also a guardian)", f.dana, [f.o1, f.o3]],
    ["jon (O2, no second step yet)", f.jon, [f.o1, f.o3]],
    ["kim (removed from O1, still has a fresh check)", f.kim, [f.o1, f.o2, f.o3]],
    ["lee (holds a pending invite for O1)", f.lee, [f.o1, f.o2, f.o3]],
    ["mia (accepted, awaiting confirmation for O1)", f.mia, [f.o1, f.o2, f.o3]],
    ["olga (outsider)", f.olga, [f.o1, f.o2, f.o3]],
  ];

  it("every admin route answers 404 not_found for every foreign org, and the body equals an unknown id's", async () => {
    // Reads only (every answer is a 404), so the requests for one org run together; the unknown-id
    // answer is fetched once per caller and route instead of once per foreign org.
    let n = 0;
    for (const [label, who, orgs] of FOREIGN()) {
      const unknown = await Promise.all(ROUTES.map((r) => hit(who, r, UNKNOWN)));
      for (const o of orgs) {
        const answers = await Promise.all(ROUTES.map((r) => hit(who, r, o)));
        answers.forEach((res, i) => {
          const r = ROUTES[i] as Route;
          expectError(res, 404, "not_found");
          expect(errorOf(res.body).message, `${label} ${r.name}`).toBe(
            errorOf((unknown[i] as typeof res).body).message,
          );
          n++;
        });
      }
    }
    expect(n).toBeGreaterThan(200);
  }, 60_000);

  it("an own org's path with another org's membership or invite id is 404 too (no cross-org id mixing)", async () => {
    // Hal administers O1 only: O2's membership id under O1's path, and O2's invite ids by themselves
    const memberRoutes = ROUTES.filter((r) => r.path(f.o1).includes("/admins/"));
    expect(memberRoutes).toHaveLength(3);
    for (const r of memberRoutes)
      expectError(
        await hit(f.hal, r, { ...f.o1, membershipId: f.o2.membershipId }),
        404,
        "not_found",
      );
    for (const r of ROUTES.filter((x) => x.path(f.o1).startsWith("/v1/admin/invites/")))
      expectError(await hit(f.hal, r, f.o2), 404, "not_found");
    // Ida administers O1 and O3: O1's path with O3's membership id is still refused (the id must belong to the path org)
    for (const r of memberRoutes)
      expectError(
        await hit(f.ida, r, { ...f.o1, membershipId: f.o3.membershipId }),
        404,
        "not_found",
      );
  });

  it("nothing changed: the foreign orgs' admins, invites and entries are exactly as they were", async () => {
    const snap = async (orgId: string) =>
      JSON.stringify([
        await w.sql(
          "select adult_id, status::text from app.membership where organization_id = $1 order by id",
          [orgId],
        ),
        await w.sql(
          "select id, status::text, encode(token_hash, 'hex') as h from app.admin_invite where organization_id = $1 order by id",
          [orgId],
        ),
        await w.sql(
          "select count(*)::int as n from audit.entry where organization_ids @> array[$1::uuid]",
          [orgId],
        ),
        await w.sql(
          "select id, name, version, archived_at from app.season where organization_id = $1 order by id",
          [orgId],
        ),
        await w.sql(
          "select id, name, version from app.division where organization_id = $1 order by id",
          [orgId],
        ),
        await w.sql(
          "select id, name, division_id, version, archived_at from app.team where organization_id = $1 order by id",
          [orgId],
        ),
      ]);
    const before = [await snap(f.o1.orgId), await snap(f.o2.orgId), await snap(f.o3.orgId)];
    for (const [, who, orgs] of FOREIGN())
      for (const o of orgs) await Promise.all(ROUTES.map((r) => hit(who, r, o))); // every answer is a refusal: one org's routes can run together
    expect([await snap(f.o1.orgId), await snap(f.o2.orgId), await snap(f.o3.orgId)]).toEqual(
      before,
    );
  });

  it("each admin sees exactly their own orgs, with only their own leagues", async () => {
    const list = async (a: Actor) => parsed(await a.get("/v1/admin/orgs"), 200, OrgsResponse).orgs;
    expect((await list(f.hal)).map((o) => o.id)).toEqual([f.o1.orgId]);
    expect((await list(f.dana)).map((o) => o.id)).toEqual([f.o2.orgId]);
    const ida = await list(f.ida);
    expect(ida.map((o) => o.name)).toEqual(["Chargers", "Rams"]); // across two leagues, sorted by name
    expect(ida.map((o) => o.league?.name)).toEqual(["HCYFL", "Hill Country"]);
    expect(ida.some((o) => o.id === f.o2.orgId)).toBe(false); // same league as O1 gives nothing
    for (const nobody of [f.kim, f.lee, f.mia, f.olga]) expect(await list(nobody)).toEqual([]);
    // Jon is an admin whose second step is not set up: refused, not an empty list
    expectError(await f.jon.get("/v1/admin/orgs"), 403, "mfa_required");
  });

  it("own orgs work and show only that org's people and invites (no names from other orgs)", async () => {
    const d = await orgDetail(f.hal, f.o1.orgId);
    expect(d.id).toBe(f.o1.orgId);
    const text = JSON.stringify(d);
    expect(text).not.toContain(f.dana.firstName);
    expect(text).not.toContain(f.jon.firstName);
    expect(text).not.toContain(f.o2.orgName);
    expect(text).not.toContain(f.o3.orgName);
    expect(d.admins.map((a) => a.adultId).sort()).toEqual([f.hal.userId, f.ida.userId].sort()); // Kim was removed
    expect((await orgDetail(f.ida, f.o3.orgId)).id).toBe(f.o3.orgId);
    expect((await orgDetail(f.dana, f.o2.orgId)).id).toBe(f.o2.orgId);
  });

  it("[FR-005] being an admin gives no access to family data, and being a guardian gives none to org data", async () => {
    // Hal and Ida are admin-only: no children at all, and not Dana's or Olga's
    const empty = await f.hal.get<{ children: unknown[] }>("/v1/children");
    expect(empty.body).toEqual({ children: [] });
    expectError(await f.hal.get(`/v1/children/${f.danaChildId}`), 404, "not_found");
    expectError(await f.ida.get(`/v1/children/${f.olgaChildId}`), 404, "not_found");
    // Dana: her own child works as in 001, Olga's child is not visible through her admin role
    expect((await f.dana.get(`/v1/children/${f.danaChildId}`)).status).toBe(200);
    expectError(await f.dana.get(`/v1/children/${f.olgaChildId}`), 404, "not_found");
    const kids = (
      await f.dana.get<{ children: { id: string }[] }>("/v1/children")
    ).body.children.map((c) => c.id);
    expect(kids).toEqual([f.danaChildId]);
    // Olga (guardian only) sees none of O1..O3 even though her child exists
    expectError(await f.olga.get(`/v1/admin/orgs/${f.o2.orgId}`), 404, "not_found");
    // and no admin response mentions a child
    for (const t of [JSON.stringify(await orgDetail(f.dana, f.o2.orgId))]) {
      expect(t).not.toContain("Danakid");
      expect(t).not.toContain(f.danaChildId);
    }
  });

  it("notices never cross orgs: Hal and Ida read nothing about O2, and Dana nothing about O1", async () => {
    const orgIds = async (a: Actor) =>
      (
        await a.get<{ items: { organizationId: string | null }[] }>("/v1/notices", {
          query: { limit: 50 },
        })
      ).body.items.map((i) => i.organizationId);
    expect(await orgIds(f.hal)).not.toContain(f.o2.orgId);
    expect(await orgIds(f.hal)).not.toContain(f.o3.orgId);
    expect(await orgIds(f.dana)).not.toContain(f.o1.orgId);
    expect(await orgIds(f.dana)).not.toContain(f.o3.orgId);
    expect(await orgIds(f.olga)).toEqual([]);
    expect(await noticeKinds(f.olga)).toEqual([]);
    // Ida holds roles in O1 and O3 across leagues, and sees both (but never O2)
    expect(await orgIds(f.ida)).toEqual(expect.arrayContaining([f.o1.orgId]));
    expect(await orgIds(f.ida)).not.toContain(f.o2.orgId);
  });

  it("/v1/me tells an admin only how many orgs they administer, never names", async () => {
    const me = await f.ida.get<{ admin: { orgCount: number } }>("/v1/me");
    expect(me.body.admin).toEqual({ orgCount: 2, leagueCount: 0, receivesUpdates: true });
    for (const name of [f.o1.orgName, f.o2.orgName, f.o3.orgName, "HCYFL", "Hill Country"])
      expect(JSON.stringify(me.body)).not.toContain(name);
    expect((await f.kim.get<{ admin: { orgCount: number } }>("/v1/me")).body.admin.orgCount).toBe(
      0,
    );
    expect((await f.jon.get<{ admin: { orgCount: number } }>("/v1/me")).body.admin.orgCount).toBe(
      1,
    );
  });

  it("an org created after the fact is invisible to existing admins", async () => {
    const lone = await createOrg(w);
    const x = await w.signIn("iso-lone");
    await makeFirstAdmin(w, x, lone.orgId);
    expectError(await f.hal.get(`/v1/admin/orgs/${lone.orgId}`), 404, "not_found");
  });
});

describe("[SC-003, FR-011] seasons and divisions never cross orgs", () => {
  const ids = (o: OrgFixture) => ({ seasonId: o.seasonId, divisionId: o.divisionId });

  it("an admin's own org path with another org's season or division id is 410 gone (the id is not in this org), never the other org's data", async () => {
    // Hal administers O1 only; Ida administers O1 and O3 (two leagues); Dana administers O2.
    const cases: [string, Actor, OrgFixture, OrgFixture][] = [
      ["hal O1 path, O2 ids (same league)", f.hal, f.o1, f.o2],
      ["hal O1 path, O3 ids (other league)", f.hal, f.o1, f.o3],
      ["ida O1 path, O3 ids (an org she also administers)", f.ida, f.o1, f.o3],
      ["dana O2 path, O1 ids", f.dana, f.o2, f.o1],
    ];
    let n = 0;
    for (const [label, who, path, foreign] of cases) {
      const mixed: OrgFixture = { ...path, ...ids(foreign) };
      for (const r of SEASON_ROUTES.filter((x) =>
        x.path(mixed).includes(`/seasons/${foreign.seasonId}`),
      )) {
        const res = await hit(who, r, mixed);
        expectError(res, 410, "gone");
        expect(JSON.stringify(res.body), `${label} ${r.name}`).not.toContain(foreign.seasonName);
        n++;
      }
      // a division of the foreign org under the path org's own season is 410 too
      const half: OrgFixture = { ...path, divisionId: foreign.divisionId };
      for (const r of SEASON_ROUTES.filter((x) => x.path(half).includes("/divisions/"))) {
        expectError(await hit(who, r, half), 410, "gone");
        n++;
      }
    }
    expect(n).toBeGreaterThan(20);
  });

  it("copying from another org's season is 410 (the source is not in this org) and creates nothing", async () => {
    const body = seasonBody({ name: "Copy Thief", copyFromSeasonId: f.o2.seasonId });
    expectError(await f.hal.post(`/v1/admin/orgs/${f.o1.orgId}/seasons`, body), 410, "gone");
    expect(await w.sql("select 1 from app.season where id = $1", [body.id])).toEqual([]);
    expect((await orgDetail(f.hal, f.o1.orgId)).seasons.items.map((i) => i.name)).toEqual([
      f.o1.seasonName,
    ]);
  });

  it("each admin reads only their own org's seasons on the org page, in copy-sources and in the archived list", async () => {
    const own: [Actor, OrgFixture, OrgFixture[]][] = [
      [f.hal, f.o1, [f.o2, f.o3]],
      [f.dana, f.o2, [f.o1, f.o3]],
      [f.ida, f.o3, [f.o1, f.o2]],
      [f.ida, f.o1, [f.o2, f.o3]],
    ];
    for (const [who, o, others] of own) {
      const d = await orgDetail(who, o.orgId);
      expect(d.seasons.items.map((i) => i.id)).toEqual([o.seasonId]);
      const sources = await who.get(`/v1/admin/orgs/${o.orgId}/seasons/copy-sources`);
      const archived = await who.get(`/v1/admin/orgs/${o.orgId}/seasons/archived`);
      const page = await who.get(`/v1/admin/orgs/${o.orgId}/seasons/${o.seasonId}`);
      expect([sources.status, archived.status, page.status]).toEqual([200, 200, 200]);
      const text = JSON.stringify([d, sources.body, archived.body, page.body]);
      for (const x of others) {
        expect(text).not.toContain(x.seasonName);
        expect(text).not.toContain(x.divisionName);
        expect(text).not.toContain(x.seasonId);
        expect(text).not.toContain(x.divisionId);
        // 005: no team of another org, by name or id
        expect(text).not.toContain(x.teamName);
        expect(text).not.toContain(x.teamId);
      }
      // ... and their own team is on their own season page
      expect(JSON.stringify(page.body)).toContain(o.teamName);
    }
  });

  it("an admin without a fresh check (jon, O2) is refused 403 mfa_required on every season route of their own org", async () => {
    for (const r of SEASON_ROUTES) expectError(await hit(f.jon, r, f.o2), 403, "mfa_required");
  });

  it("guardians and outsiders get nothing: dana's child and olga's child give no access to any org's seasons, and the activity of O1 never names O2's seasons", async () => {
    for (const r of SEASON_ROUTES) expectError(await hit(f.olga, r, f.o2), 404, "not_found");
    const activity = JSON.stringify(
      (await f.hal.get(`/v1/admin/orgs/${f.o1.orgId}/activity`, { query: { limit: 50 } })).body,
    );
    expect(activity).toContain(f.o1.seasonName);
    expect(activity).not.toContain(f.o2.seasonName);
    expect(activity).not.toContain(f.o3.seasonName);
    expect(JSON.stringify(await orgDetail(f.hal, f.o1.orgId))).not.toContain(f.o2.divisionName);
  });
});

describe("[SC-004, FR-009] teams never cross orgs", () => {
  const teamRoutes = TEAM_ROUTES.filter((r) => r.name !== "add team");

  it("an admin's own org and season with another org's team id is 410 gone on edit, archive, restore and delete, never the other org's data", async () => {
    // Hal administers O1 only; Ida administers O1 and O3 (two leagues); Dana administers O2.
    const cases: [string, Actor, OrgFixture, OrgFixture][] = [
      ["hal O1 path, O2 team (same league)", f.hal, f.o1, f.o2],
      ["hal O1 path, O3 team (other league)", f.hal, f.o1, f.o3],
      ["ida O1 path, O3 team (an org she also administers)", f.ida, f.o1, f.o3],
      ["dana O2 path, O1 team", f.dana, f.o2, f.o1],
    ];
    for (const [label, who, path, foreign] of cases)
      for (const r of teamRoutes) {
        const res = await hit(who, r, { ...path, teamId: foreign.teamId });
        expectError(res, 410, "gone");
        expect(JSON.stringify(res.body), `${label} ${r.name}`).not.toContain(foreign.teamName);
      }
  });

  it("adding a team to another org's division, even under the path org's own season, is 410 and creates nothing", async () => {
    const body = teamBody({ name: "Division Thief" });
    const own = { ...f.o1, divisionId: f.o2.divisionId };
    expectError(await hit(f.hal, { ...(TEAM_ROUTES[0] as Route), body }, own), 410, "gone");
    expect(await w.sql("select 1 from app.team where id = $1", [body.id])).toEqual([]);
  });

  it("moving an own team into another org's division is 410 gone with fields.divisionId, and the team stays put", async () => {
    for (const [who, path, foreign] of [
      [f.hal, f.o1, f.o2],
      [f.hal, f.o1, f.o3],
      [f.dana, f.o2, f.o1],
    ] as [Actor, OrgFixture, OrgFixture][]) {
      const res = await who.patch(
        `/v1/admin/orgs/${path.orgId}/seasons/${path.seasonId}/teams/${path.teamId}`,
        { divisionId: foreign.divisionId, expectedVersion: 1 },
      );
      expectError(res, 410, "gone");
      expect((res.body as { error: { fields?: unknown } }).error.fields).toEqual({
        divisionId: "gone",
      });
      const rows = await w.sql<{ division_id: string; version: number }>(
        "select division_id, version from app.team where id = $1",
        [path.teamId],
      );
      expect(rows).toEqual([{ division_id: path.divisionId, version: 1 }]);
    }
  });

  it("copying teams from another org's season is 410 (the source is not in this org); no season, no divisions, no teams", async () => {
    const body = seasonBody({
      name: "Team Thief",
      copyFromSeasonId: f.o2.seasonId,
      copyTeams: true,
    });
    expectError(await f.hal.post(`/v1/admin/orgs/${f.o1.orgId}/seasons`, body), 410, "gone");
    expect(await w.sql("select 1 from app.season where id = $1", [body.id])).toEqual([]);
    expect(
      await w.sql("select 1 from app.team where organization_id = $1 and name = $2", [
        f.o1.orgId,
        f.o2.teamName,
      ]),
    ).toEqual([]);
  });

  it("copy-sources count only the org's own teams (1 each), and no other org's team name is in any response", async () => {
    for (const [who, o, others] of [
      [f.hal, f.o1, [f.o2, f.o3]],
      [f.dana, f.o2, [f.o1, f.o3]],
      [f.ida, f.o3, [f.o1, f.o2]],
    ] as [Actor, OrgFixture, OrgFixture[]][]) {
      const res = await who.get<{ items: { teamCount: number }[] }>(
        `/v1/admin/orgs/${o.orgId}/seasons/copy-sources`,
      );
      expect(res.body.items.map((i) => i.teamCount)).toEqual([1]);
      for (const x of others) expect(JSON.stringify(res.body)).not.toContain(x.teamName);
    }
  });

  it("an admin without a fresh check (jon, O2) is refused 403 mfa_required on every team route of their own org; guardians and outsiders get 404", async () => {
    for (const r of TEAM_ROUTES) {
      expectError(await hit(f.jon, r, f.o2), 403, "mfa_required");
      expectError(await hit(f.olga, r, f.o2), 404, "not_found");
    }
  });

  it("the activity of an org names its own teams and never another org's", async () => {
    const activity = JSON.stringify(
      (await f.hal.get(`/v1/admin/orgs/${f.o1.orgId}/activity`, { query: { limit: 50 } })).body,
    );
    expect(activity).toContain(f.o1.teamName);
    expect(activity).not.toContain(f.o2.teamName);
    expect(activity).not.toContain(f.o3.teamName);
  });
});

describe("[SC-004, FR-007, FR-009, US3-5] a coach touches no org route, in any org, their own included", () => {
  interface CoachFx {
    who: Actor;
    own: OrgFixture;
  }
  let coaches: CoachFx[];
  let real: Record<string, OrgFixture>;

  beforeAll(async () => {
    const mk = async (admin: Actor, o: OrgFixture, tag: string) => {
      const c = await coachUser(
        w,
        admin,
        { org: { orgId: o.orgId } as never, seasonId: o.seasonId },
        o.teamId,
        "head",
        `iso-coach-${tag}`,
      );
      return {
        who: c.coach,
        own: {
          ...o,
          staffAssignmentId: c.assignmentId,
          staffAdultId: c.coach.userId,
          staffMembershipId: c.membershipId,
        },
      };
    };
    coaches = [await mk(f.hal, f.o1, "o1"), await mk(f.dana, f.o2, "o2")];
    real = { [f.o1.orgId]: (coaches[0] as CoachFx).own, [f.o2.orgId]: (coaches[1] as CoachFx).own };
  }, 60_000);

  const rows = async () =>
    JSON.stringify([
      await w.sql(
        "select id, membership_id, position::text, status::text, version from app.team_assignment order by id",
      ),
      await w.sql("select id, adult_id, role, status::text from app.membership order by id"),
    ]);

  it("every route is 404 not_found for every org with the body of an unknown id, and no assignment or membership changes", async () => {
    // Only this file's orgs change, but the whole-table snapshot is taken between two quiet moments of this file.
    const before = await rows();
    let n = 0;
    for (const { who, own } of coaches) {
      const unknown = await Promise.all(ROUTES.map((r) => hit(who, r, UNKNOWN)));
      for (const o of [f.o1, f.o2, f.o3]) {
        const target = o.orgId === own.orgId ? own : o; // real staff ids in their own org
        const answers = await Promise.all(ROUTES.map((r) => hit(who, r, target)));
        answers.forEach((res, i) => {
          const r = ROUTES[i] as Route;
          if (r.name === "org page" || r.name === "list orgs") {
            // (the list route is not in ROUTES; the org page is an org route like the rest)
          }
          expectError(res, 404, "not_found");
          expect(errorOf(res.body).message, r.name).toBe(
            errorOf((unknown[i] as typeof res).body).message,
          );
          n++;
        });
      }
    }
    expect(n).toBeGreaterThan(200);
    expect(await rows()).toBe(before);
  }, 120_000);

  it("the Admin list is empty, the second step is not theirs, and they hold no admin tab", async () => {
    for (const { who } of coaches) {
      expect(parsed(await who.get("/v1/admin/orgs"), 200, OrgsResponse).orgs).toEqual([]);
      expectError(await who.post("/v1/mfa/challenge"), 403, "not_admin");
      expect((await who.get<{ admin: { orgCount: number } }>("/v1/me")).body.admin.orgCount).toBe(
        0,
      );
    }
  });

  it("a coach opens only their own team: another team of the same org and the other orgs' teams are 404", async () => {
    const [c1, c2] = coaches as [CoachFx, CoachFx];
    expect((await c1.who.get(`/v1/teams/${f.o1.teamId}`)).status).toBe(200);
    expect((await c2.who.get(`/v1/teams/${f.o2.teamId}`)).status).toBe(200);
    for (const id of [f.o2.teamId, f.o3.teamId])
      expectError(await c1.who.get(`/v1/teams/${id}`), 404, "not_found");
    for (const id of [f.o1.teamId, f.o3.teamId])
      expectError(await c2.who.get(`/v1/teams/${id}`), 404, "not_found");
  });

  it("an admin without a fresh check (jon, O2) is 403 mfa_required on every staff route; an outsider (olga) gets 404", async () => {
    for (const r of STAFF_ROUTES) {
      expectError(await hit(f.jon, r, f.o2), 403, "mfa_required");
      expectError(await hit(f.olga, r, f.o2), 404, "not_found");
    }
  });

  it("the staff page of an org names only that org's people", async () => {
    const page = await f.hal.get(`/v1/admin/orgs/${f.o1.orgId}/staff`);
    expect(page.status).toBe(200);
    const text = JSON.stringify(page.body);
    expect(text).toContain((real[f.o1.orgId] as OrgFixture).staffAdultId);
    expect(text).not.toContain((real[f.o2.orgId] as OrgFixture).staffAdultId);
  });
});
