// areas: home, registration, guardian-invites
/**
 * [016 T003; FR-002, FR-003, SC-001, Principle I; US1-AS1, AS3, AS5, AS7, AS8; spec Edge "Who sees an acceptance", "Who sees a sign-up", "Siblings";
 *  contracts/api.md `GET /v1/family/needs-you`]
 * The Needs-you read: guardian acceptances waiting for the managing guardian (confirm_guardian), then open season sign-ups of an org the
 * guardian's child already plays with (season_sign_up).
 *
 * World (built through the API; every date relative to the org's today so no test meets a calendar edge):
 *   Org A (the Chargers' stand-in): season 1 "Fall 2027" open (the children's earlier registrations), season 2 "Spring 2028" open, closing in 40 days.
 *   priya: managing guardian of Leo and Sofia, both registered in season 1. bob: second guardian of Leo (not managing).
 *   Another family (zoe) with Zed registered in season 1 of A too (sees her own child only), and another org B with its own season; an outsider with no child.
 * Rules pinned from the spec's words (not the likeliest implementation): a withdrawn or removed child is not nudged back into that season; a child whose
 * ONLY registration in the org was withdrawn does not qualify (needs an ACTIVE registration elsewhere in the org); the co-guardian sees sign-ups
 * (any guardian) but not acceptances (managing only).
 */
import { randomUUID } from "node:crypto";
import { NeedsYouResponse } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  dobForAge,
  openRegistration,
  type RegWorld,
  registerOk,
  registrationUrl,
  regWorld,
  windowUrl,
} from "./_registration-util.js";
import {
  addDivision,
  createSeason,
  expectError,
  HCYFL_DIVISIONS,
  parsed,
  shiftIso,
  tokenFromInviteUrl,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

const needsOk = async (actor: Actor) =>
  parsed(await actor.get("/v1/family/needs-you"), 200, NeedsYouResponse).items;
const signUps = async (actor: Actor) =>
  (await needsOk(actor)).filter((i) => i.kind === "season_sign_up");
const confirms = async (actor: Actor) =>
  (await needsOk(actor)).filter((i) => i.kind === "confirm_guardian");
const names = (items: Awaited<ReturnType<typeof signUps>>) =>
  items.map((i) => (i.kind === "season_sign_up" ? i.children.map((c) => c.name) : []));

interface Season {
  seasonId: string;
  name: string;
  code: string;
  division: Record<string, string>;
}
/** A further season of `rw`'s org, divisions added, registration opened (closing `closeInDays` from today, or never). Dates relative to today. */
async function addOpenSeason(
  rw: RegWorld,
  name: string,
  closeInDays: number | null,
  startInDays = 200,
): Promise<Season> {
  let page = await createSeason(rw.admin, rw.org.orgId, {
    name,
    startDate: shiftIso(rw.today, startInDays),
    endDate: shiftIso(rw.today, startInDays + 100),
    ageAsOf: shiftIso(rw.today, startInDays + 30),
  });
  for (const d of HCYFL_DIVISIONS)
    page = await addDivision(rw.admin, rw.org.orgId, page.id, { ...d, basis: "grade" });
  const division: Record<string, string> = {};
  for (const d of page.divisions) division[d.name] = d.id;
  const { code } = await openRegistration(
    { admin: rw.admin, org: rw.org, seasonId: page.id },
    { closeDate: closeInDays === null ? null : shiftIso(rw.today, closeInDays) },
  );
  return { seasonId: page.id, name, code, division };
}

/** A guardian's child (age fits grade 3 in season 1) registered in season 1 of `rw`. */
async function enrolled(
  rw: RegWorld & { code: string },
  guardian: Actor,
  first: string,
  extra: { preferredName?: string; last?: string } = {},
) {
  const child = await w.createChild(guardian, {
    firstName: first,
    lastName: extra.last ?? guardian.lastName,
    ...(extra.preferredName === undefined ? {} : { preferredName: extra.preferredName }),
    dateOfBirth: dobForAge(rw.ageAsOf, 8),
  });
  const registrationId = await registerOk(guardian, rw.code, child.id, {
    grade: "3",
    divisionId: rw.division["3rd-4th"] as string,
  });
  return { childId: child.id, registrationId };
}
const inSeason = (s: Season, guardian: Actor, childId: string) =>
  registerOk(guardian, s.code, childId, {
    grade: "3",
    divisionId: s.division["3rd-4th"] as string,
  });

/** Org A with season 1 open, plus priya with Leo and Sofia on season 1. */
async function world(tag: string) {
  const rw = await regWorld(w, tag);
  const opened = await openRegistration(rw);
  const a = { ...rw, code: opened.code };
  const priya = await w.signIn(`${tag}-priya`);
  const leo = await enrolled(a, priya, "Leo");
  const sofia = await enrolled(a, priya, "Sofia");
  return { a, priya, leo, sofia };
}

/** Invite as `managing`, accept as `invitee`; returns the invite id (still awaiting confirmation). */
async function inviteAndAccept(managing: Actor, childId: string, invitee: Actor) {
  const created = await managing.post<{ invite: { inviteId: string }; inviteUrl: string }>(
    `/v1/children/${childId}/invites`,
    {
      inviteeName: "Sam Invitee",
      relationship: "father",
      contact: { kind: "email", value: invitee.email },
    },
  );
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const inviteId = created.body.invite.inviteId;
  const accepted = await invitee.post("/v1/invites/accept", {
    token: tokenFromInviteUrl(created.body.inviteUrl),
  });
  expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
  return inviteId;
}

describe("[FR-002] access", () => {
  it("no token: 401", async () => {
    const who = await w.signIn("ny-401");
    const res = await who.get("/v1/family/needs-you", { token: null });
    expect(res.status).toBe(401);
  });
  it("[US1-AS6] an adult with no children (and no invites): { items: [] }", async () => {
    const who = await w.signIn("ny-none");
    expect(parsed(await who.get("/v1/family/needs-you"), 200, NeedsYouResponse)).toEqual({
      items: [],
    });
  });
  it("a signed-in person without a profile: 409 profile_required (as the other family reads)", async () => {
    const who = await w.signIn("ny-noprofile", { profile: false });
    expectError(await who.get("/v1/family/needs-you"), 409, "profile_required");
  });
});

describe("[US1-AS1, FR-002] a guardian acceptance waiting for the managing guardian", () => {
  it("appears for the managing guardian once the co-guardian accepted; not before; gone after confirm", async () => {
    const { priya, leo } = await world("ny-c1");
    const sam = await w.signIn("ny-c1-sam", {
      profile: { firstName: "Sam", lastName: "Ortega", phone: "+15125550142" },
    });
    expect(await confirms(priya)).toEqual([]);
    const inviteId = await inviteAndAccept(priya, leo.childId, sam);
    const items = await confirms(priya);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: "confirm_guardian",
      inviteId,
      child: { id: leo.childId, name: "Leo" },
      accepterName: "Sam Ortega",
    });
    expect(Number.isNaN(Date.parse((items[0] as { acceptedAt: string }).acceptedAt))).toBe(false);
    // the accepter is not a guardian yet: nothing for them
    expect(await needsOk(sam)).toEqual([]);
    expect((await priya.post(`/v1/invites/${inviteId}/confirm`)).status).toBe(200);
    expect(await confirms(priya)).toEqual([]);
  });
  it("a rejected acceptance is gone", async () => {
    const { priya, leo } = await world("ny-c2");
    const gran = await w.signIn("ny-c2-gran");
    const inviteId = await inviteAndAccept(priya, leo.childId, gran);
    expect(await confirms(priya)).toHaveLength(1);
    expect((await priya.post(`/v1/invites/${inviteId}/reject`)).status).toBe(204);
    expect(await confirms(priya)).toEqual([]);
  });
  it("an expired acceptance (acceptance_expires_at passed) is gone", async () => {
    const { priya, leo } = await world("ny-c3");
    const gran = await w.signIn("ny-c3-gran");
    const inviteId = await inviteAndAccept(priya, leo.childId, gran);
    await w.sql(
      "update app.guardian_invite set acceptance_expires_at = now() - interval '1 second' where id = $1::uuid",
      [inviteId],
    );
    expect(await confirms(priya)).toEqual([]);
  });
  it("an invite nobody accepted yet (pending) is not shown", async () => {
    const { priya, leo } = await world("ny-c4");
    const gran = await w.signIn("ny-c4-gran");
    const created = await priya.post(`/v1/children/${leo.childId}/invites`, {
      inviteeName: "Gran Pat",
      relationship: "grandparent",
      contact: { kind: "email", value: gran.email },
    });
    expect(created.status).toBe(201);
    expect(await confirms(priya)).toEqual([]);
  });
  it("a co-guardian who does not manage the child sees no acceptance; another family sees none", async () => {
    const { priya, leo } = await world("ny-c5");
    const bob = await w.signIn("ny-c5-bob");
    await w.addGuardian(leo.childId, priya, bob, "father");
    const cora = await w.signIn("ny-c5-cora");
    const other = await w.signIn("ny-c5-other");
    await w.createChild(other, { firstName: "Otto" });
    const inviteId = await inviteAndAccept(priya, leo.childId, cora);
    expect((await confirms(priya)).map((i) => i.kind === "confirm_guardian" && i.inviteId)).toEqual(
      [inviteId],
    );
    expect(await confirms(bob)).toEqual([]);
    expect(await needsOk(other)).toEqual([]);
  });
  it("[US1-AS7] oldest acceptance first (it expires first); the child's preferred name is used", async () => {
    const rw = await regWorld(w, "ny-c6");
    const opened = await openRegistration(rw);
    const a = { ...rw, code: opened.code };
    const priya = await w.signIn("ny-c6-priya");
    const leo = await enrolled(a, priya, "Leopold", { preferredName: "Leo" });
    const sofia = await enrolled(a, priya, "Sofia");
    const g1 = await w.signIn("ny-c6-g1");
    const g2 = await w.signIn("ny-c6-g2");
    // Sofia's invite is accepted first, so it comes first although Leo's child id was created first
    const forSofia = await inviteAndAccept(priya, sofia.childId, g1);
    const forLeo = await inviteAndAccept(priya, leo.childId, g2);
    const items = await confirms(priya);
    expect(items.map((i) => i.kind === "confirm_guardian" && i.inviteId)).toEqual([
      forSofia,
      forLeo,
    ]);
    expect(items.map((i) => i.kind === "confirm_guardian" && i.child.name)).toEqual([
      "Sofia",
      "Leo",
    ]);
  });
});

describe("[US1-AS3, AS5, AS8, FR-002] an open sign-up of an org the child already plays with", () => {
  it("one row for both siblings, in name order, with the org, season, close date and the link's code", async () => {
    const { a, priya, leo, sofia } = await world("ny-s1");
    expect(await signUps(priya)).toEqual([]); // no other season open yet
    const s2 = await addOpenSeason(a, "Spring 2028", 40);
    const items = await signUps(priya);
    expect(items).toEqual([
      {
        kind: "season_sign_up",
        seasonId: s2.seasonId,
        seasonName: "Spring 2028",
        orgName: a.org.orgName,
        closeDate: shiftIso(a.today, 40),
        code: s2.code,
        children: [
          { id: leo.childId, name: "Leo" },
          { id: sofia.childId, name: "Sofia" },
        ],
      },
    ]);
  });
  it("[AS8] registering one sibling leaves the other; registering both clears the row", async () => {
    const { a, priya, leo, sofia } = await world("ny-s2");
    const s2 = await addOpenSeason(a, "Spring 2028", 40);
    await inSeason(s2, priya, leo.childId);
    expect(names(await signUps(priya))).toEqual([["Sofia"]]);
    await inSeason(s2, priya, sofia.childId);
    expect(await needsOk(priya)).toEqual([]);
  });
  it("[AS5] a season with no close date: closeDate is null", async () => {
    const { a, priya } = await world("ny-s3");
    await addOpenSeason(a, "Spring 2028", null);
    const [item] = await signUps(priya);
    expect(item).toMatchObject({ seasonName: "Spring 2028", closeDate: null });
  });
  it("the child's preferred name is used, and siblings sort by that name, not by first name", async () => {
    const rw = await regWorld(w, "ny-s4");
    const opened = await openRegistration(rw);
    const a = { ...rw, code: opened.code };
    const priya = await w.signIn("ny-s4-priya");
    // first-name order: Zack, Zoe. Display-name order: Aaron (preferred for Zoe), Zack
    await enrolled(a, priya, "Zack");
    await enrolled(a, priya, "Zoe", { preferredName: "Aaron" });
    await addOpenSeason(a, "Spring 2028", 40);
    expect(names(await signUps(priya))).toEqual([["Aaron", "Zack"]]);
  });
  it("a child with no registration in the org is not offered its seasons; a child only registered elsewhere neither", async () => {
    const { a, priya } = await world("ny-s5");
    const newcomer = await w.signIn("ny-s5-new");
    await w.createChild(newcomer, { firstName: "Nia" });
    // priya also has Pia, who never registered anywhere
    await w.createChild(priya, { firstName: "Pia" });
    await addOpenSeason(a, "Spring 2028", 40);
    expect(await needsOk(newcomer)).toEqual([]);
    expect(names(await signUps(priya))).toEqual([["Leo", "Sofia"]]); // not Pia
    // a child registered with ANOTHER org does not get this org's season
    const b = await regWorld(w, "ny-s5-b");
    const bOpen = await openRegistration(b);
    await enrolled({ ...b, code: bOpen.code }, newcomer, "Nia2");
    expect(await signUps(newcomer)).toEqual([]);
  });
  it("another family with a child in the same org sees its own child only; the outsider sees nothing", async () => {
    const { a, priya } = await world("ny-s6");
    const zoe = await w.signIn("ny-s6-zoe");
    await enrolled(a, zoe, "Zed");
    const outsider = await w.signIn("ny-s6-out");
    await addOpenSeason(a, "Spring 2028", 40);
    expect(names(await signUps(zoe))).toEqual([["Zed"]]);
    expect(names(await signUps(priya))).toEqual([["Leo", "Sofia"]]);
    expect(await needsOk(outsider)).toEqual([]);
  });
  it("a second guardian of the child sees the sign-up too (any guardian may register)", async () => {
    const { a, priya, leo } = await world("ny-s7");
    const bob = await w.signIn("ny-s7-bob");
    await w.addGuardian(leo.childId, priya, bob, "father");
    await addOpenSeason(a, "Spring 2028", 40);
    expect(names(await signUps(bob))).toEqual([["Leo"]]);
  });
  it("two orgs: a child playing with both gets a row for each", async () => {
    const { a, priya, leo } = await world("ny-s8");
    const b = await regWorld(w, "ny-s8-b");
    const bOpen = await openRegistration(b);
    const bLeo = await registerOk(priya, bOpen.code, leo.childId, {
      grade: "3",
      divisionId: b.division["3rd-4th"] as string,
    });
    expect(bLeo).toBeTruthy();
    const sa = await addOpenSeason(a, "Spring 2028", 40);
    const sb = await addOpenSeason(b, "Spring 2028", 40);
    const items = await signUps(priya);
    expect(items.map((i) => i.kind === "season_sign_up" && i.seasonId).sort()).toEqual(
      [sa.seasonId, sb.seasonId].sort(),
    );
  });
  it("[AS7] order: earliest close date first, no close date last; confirmations before sign-ups", async () => {
    const { a, priya, leo } = await world("ny-s9");
    const never = await addOpenSeason(a, "Summer 2028", null, 400);
    const late = await addOpenSeason(a, "Spring 2028", 40, 200);
    const soon = await addOpenSeason(a, "Winter 2028", 20, 300);
    const gran = await w.signIn("ny-s9-gran");
    await inviteAndAccept(priya, leo.childId, gran);
    const items = await needsOk(priya);
    expect(items.map((i) => i.kind)).toEqual([
      "confirm_guardian",
      "season_sign_up",
      "season_sign_up",
      "season_sign_up",
    ]);
    expect(items.slice(1).map((i) => i.kind === "season_sign_up" && i.seasonId)).toEqual([
      soon.seasonId,
      late.seasonId,
      never.seasonId,
    ]);
  });
});

describe("[FR-002] who is not nudged, and when a window is not open", () => {
  it("a child withdrawn from that season is not nudged back (the sibling still is)", async () => {
    const { a, priya, leo } = await world("ny-n1");
    const s2 = await addOpenSeason(a, "Spring 2028", 40);
    const reg = await inSeason(s2, priya, leo.childId);
    expect(
      (await priya.post(`/v1/children/${leo.childId}/registrations/${reg}/withdraw`)).status,
    ).toBe(204);
    expect(names(await signUps(priya))).toEqual([["Sofia"]]);
  });
  it("a child removed by the org from that season is not nudged back", async () => {
    const { a, priya, leo } = await world("ny-n2");
    const s2 = await addOpenSeason(a, "Spring 2028", 40);
    const reg = await inSeason(s2, priya, leo.childId);
    const res = await a.admin.post(`${registrationUrl(a.org.orgId, s2.seasonId, reg)}/remove`, {
      expectedVersion: 1,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    expect(names(await signUps(priya))).toEqual([["Sofia"]]);
  });
  it("a child whose only registration in the org was withdrawn does not qualify", async () => {
    const rw = await regWorld(w, "ny-n3");
    const opened = await openRegistration(rw);
    const a = { ...rw, code: opened.code };
    const priya = await w.signIn("ny-n3-priya");
    const mia = await enrolled(a, priya, "Mia");
    const leo = await enrolled(a, priya, "Leo");
    expect(
      (await priya.post(`/v1/children/${mia.childId}/registrations/${mia.registrationId}/withdraw`))
        .status,
    ).toBe(204);
    await addOpenSeason(a, "Spring 2028", 40);
    expect(names(await signUps(priya))).toEqual([["Leo"]]);
    // control: both ways the other child's own registration was kept
    expect(leo.childId).toBeTruthy();
  });
  it("a closed window (closed by the org) is not offered", async () => {
    const { a, priya } = await world("ny-n4");
    const s2 = await addOpenSeason(a, "Spring 2028", 40);
    expect(await signUps(priya)).toHaveLength(1);
    const res = await a.admin.post(`${windowUrl(a.org.orgId, s2.seasonId)}/close`, {
      expectedVersion: 1,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await needsOk(priya)).toEqual([]);
  });
  it("a close date that passed (the org's today) is not offered; the close date itself still is", async () => {
    const { a, priya } = await world("ny-n5");
    const s2 = await addOpenSeason(a, "Spring 2028", 40);
    await w.sql(
      "update app.registration_window set close_date = $2::date where season_id = $1::uuid",
      [s2.seasonId, a.today],
    );
    expect(await signUps(priya)).toHaveLength(1); // closes today: open until the end of today
    await w.sql(
      "update app.registration_window set close_date = $2::date where season_id = $1::uuid",
      [s2.seasonId, shiftIso(a.today, -1)],
    );
    expect(await needsOk(priya)).toEqual([]);
  });
  it("a season that has ended is not offered", async () => {
    const { a, priya } = await world("ny-n6");
    const s2 = await addOpenSeason(a, "Spring 2028", null);
    await w.sql(
      "update app.season set start_date = $2::date, end_date = $3::date where id = $1::uuid",
      [s2.seasonId, shiftIso(a.today, -20), shiftIso(a.today, -1)],
    );
    expect(await needsOk(priya)).toEqual([]);
  });
  it("an archived season is not offered", async () => {
    const { a, priya } = await world("ny-n7");
    const s2 = await addOpenSeason(a, "Spring 2028", null);
    const url = `/v1/admin/orgs/${a.org.orgId}/seasons/${s2.seasonId}`;
    const page = await a.admin.get<{ version: number }>(url);
    const res = await a.admin.post(`${url}/archive`, { expectedVersion: page.body.version });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await needsOk(priya)).toEqual([]);
  });
  it("a season whose registration was never opened is not offered", async () => {
    const { a, priya } = await world("ny-n8");
    await createSeason(a.admin, a.org.orgId, {
      id: randomUUID(),
      name: "Spring 2028",
      startDate: shiftIso(a.today, 200),
      endDate: shiftIso(a.today, 300),
      ageAsOf: shiftIso(a.today, 230),
    });
    expect(await needsOk(priya)).toEqual([]);
  });
});
