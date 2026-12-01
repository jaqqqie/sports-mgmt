/**
 * SC-004 / FR-023 / US2-8 over HTTP: three orgs in two leagues (O1 and O2 share a league), an adult who is both an admin
 * and a guardian, a removed admin who still has a fresh check, pending and awaiting invitees. No persona reads or
 * changes anything of an org they are not an active, MFA-checked admin of, and a foreign id looks exactly like an
 * unknown id. Tests-first: routes/admin*.ts and the 002 migrations do not exist yet.
 */
import { OrgsResponse } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  addCoAdmin,
  addCoAdminWithMfa,
  createOrg,
  expectError,
  inviteCoAdmin,
  makeFirstAdmin,
  membershipIdOf,
  noticeKinds,
  orgDetail,
  parsed,
  setUpFirstAdmin,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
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
    },
    o2: {
      orgId: o2.orgId,
      orgName: o2.orgName,
      leagueName: o2.leagueName,
      membershipId: await membershipIdOf(dana, o2.orgId, dana),
      pendingInviteId: i2.pending.inviteId,
      awaitingInviteId: i2.awaiting.inviteId,
    },
    o3: {
      orgId: o3.orgId,
      orgName: o3.orgName,
      leagueName: o3.leagueName,
      membershipId: await membershipIdOf(ida, o3.orgId, ida),
      pendingInviteId: i3.pending.inviteId,
      awaitingInviteId: i3.awaiting.inviteId,
    },
  };
}, 120_000);

type Route = {
  name: string;
  method: "GET" | "POST";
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
const UNKNOWN: OrgFixture = {
  orgId: "00000000-0000-4000-8000-0000000000a1",
  orgName: "",
  leagueName: "",
  membershipId: "00000000-0000-4000-8000-0000000000a2",
  pendingInviteId: "00000000-0000-4000-8000-0000000000a3",
  awaitingInviteId: "00000000-0000-4000-8000-0000000000a4",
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
    let n = 0;
    for (const [label, who, orgs] of FOREIGN()) {
      for (const o of orgs) {
        for (const r of ROUTES) {
          const res = await hit(who, r, o);
          expectError(res, 404, "not_found");
          const unknown = await hit(who, r, UNKNOWN);
          expect(errorOf(res.body).message, `${label} ${r.name}`).toBe(
            errorOf(unknown.body).message,
          );
          n++;
        }
      }
    }
    expect(n).toBeGreaterThan(200);
  });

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
      ]);
    const before = [await snap(f.o1.orgId), await snap(f.o2.orgId), await snap(f.o3.orgId)];
    for (const [, who, orgs] of FOREIGN())
      for (const o of orgs) for (const r of ROUTES) await hit(who, r, o);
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
    expect(ida.map((o) => o.league.name)).toEqual(["HCYFL", "Hill Country"]);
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
    expect(me.body.admin).toEqual({ orgCount: 2 });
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
