// areas: rosters, coach, registration
/**
 * [048 A3, A5] POST /v1/emergency/details and /v1/emergency/openings: exactly the allowed fields, to the team's coaches only; openings
 * once each, audited, and shown in the family's and the club's Activity. Two clubs, two teams, two families, a coach who left.
 * The answer's schema is loose and local so this typechecks before the contracts exist.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  leakedRows,
  MARKERS,
  saveDetails,
  signUpDetails,
  steppingClock,
  WORDING_V3,
} from "./_details-util.js";
import type { Actor, ApiResponse, World } from "./_harness.js";
import { officeUser } from "./_office.js";
import { guardianWith, registerBody, registerOk } from "./_registration-util.js";
import { coachOf, D34, GOLD, NAVY, putOn, type RosterWorld, rosterWorld } from "./_roster-util.js";
import { expectError, newAdminOrg } from "./_util.js";
import { createWorld } from "./setup.js";

const DETAILS = "/v1/emergency/details";
const OPENINGS = "/v1/emergency/openings";
const NOTE = /Qznote|peanut|Qzcontact|\+1512555017/;

interface Player {
  registrationId: string;
  firstName: string;
  shared: boolean;
  health: { nothing: boolean; note: string | null } | null;
  contacts: Record<string, unknown>[];
  guardians: Record<string, unknown>[];
}
interface Team {
  teamId: string;
  players: Player[];
}

let w: World;
const clock = steppingClock();

let rw: RosterWorld;
let other: RosterWorld;
let luis: Awaited<ReturnType<typeof coachOf>>;
let kendra: Awaited<ReturnType<typeof coachOf>>;
let ray: Awaited<ReturnType<typeof coachOf>>;
let cody: Awaited<ReturnType<typeof coachOf>>;
let mum: Actor;
let dad: Actor;
let priya: Actor;
let ava: { id: string; dateOfBirth: string };
let ben: { id: string };
let avaReg: string;
let benReg: string;

async function signUpV3(actor: Actor, code: string, childId: string, divisionId: string) {
  const id = randomUUID();
  const res = await actor.post("/v1/registrations", {
    ...registerBody(code, childId, { id, divisionId, sharingWordingVersion: WORDING_V3 }),
    details: { ...(await signUpDetails(actor, code, childId)), addressWithheld: false },
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return id;
}

const take = (a: Actor) => a.post<{ teams: Team[] }>(DETAILS);
const teams = async (a: Actor) => {
  const res = await take(a);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.teams;
};
const players = async (a: Actor) => (await teams(a)).flatMap((t) => t.players);
const opening = (registrationId: string, over: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  registrationId,
  openedAt: new Date().toISOString(),
  ...over,
});
const record = (a: Actor, openings: unknown) =>
  a.post<{ done: string[] }>(OPENINGS, { openings } as Record<string, unknown>);
async function done(a: Actor, openings: unknown[]) {
  const res = await record(a, openings);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.done;
}
const stored = async (ids: string[]) =>
  (
    await w.sql<{ n: number }>(
      "select count(*)::int as n from app.emergency_opening where id = any($1::uuid[])",
      [ids],
    )
  )[0]?.n;
const audits = async (action: string, childId: string) =>
  (
    await w.sql<{ n: number }>(
      "select count(*)::int as n from audit.entry where child_id = $1::uuid and action = $2",
      [childId, action],
    )
  )[0]?.n;

beforeAll(async () => {
  w = await createWorld({ limiterNow: clock.limiterNow });
  rw = await rosterWorld(w, "emg");
  other = await rosterWorld(w, "emg-other");

  const first = await guardianWith(w, "emg-mum", { firstName: "Ava", lastName: "Nguyen" });
  mum = first.actor;
  ava = first.child;
  dad = await w.signIn("emg-dad");
  await w.addGuardian(ava.id, mum, dad);
  const second = await guardianWith(w, "emg-priya", { firstName: "Ben", lastName: "Ortega" });
  priya = second.actor;
  ben = second.child;

  await saveDetails(mum, ava.id, [
    "address",
    "contact_1",
    "health",
    "doctor",
    "insurance",
    "school",
  ]);
  avaReg = await signUpV3(mum, rw.code, ava.id, rw.division[D34] as string);
  benReg = await registerOk(priya, rw.code, ben.id, { divisionId: rw.division[D34] as string });
  await putOn(rw, avaReg, NAVY);
  await putOn(rw, benReg, GOLD);

  const coach = (x: RosterWorld, tag: string, team: string, lastName: string) =>
    coachOf(w, x, tag, team, "head", { firstName: tag.slice(-4), lastName });
  luis = await coach(rw, "emg-luis", NAVY, "Ortiz");
  kendra = await coachOf(w, rw, "emg-kendra", NAVY, "assistant", {
    firstName: "Kendra",
    lastName: "Price",
  });
  ray = await coach(rw, "emg-ray", GOLD, "Dawson");
  cody = await coach(other, "emg-cody", NAVY, "Webb");
});
afterAll(async () => {
  await w.close();
});

describe("what a coach's phone gets", () => {
  it("is exactly the allowed fields for the team's players", async () => {
    const res = await take(luis.coach);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const team = res.body.teams.find((t) => t.teamId === rw.team[NAVY]) as Team;
    expect(Object.keys(team).sort()).toEqual([
      "lastDay",
      "orgName",
      "players",
      "teamId",
      "teamName",
    ]);
    expect(team).toMatchObject({ lastDay: rw.endDate, orgName: rw.org.orgName, teamName: NAVY });
    const p = team.players.find((x) => x.registrationId === avaReg) as Player;
    expect(Object.keys(p).sort()).toEqual([
      "age",
      "contacts",
      "firstName",
      "grade",
      "guardians",
      "health",
      "lastName",
      "registrationId",
      "shared",
    ]);
    expect(p).toMatchObject({
      firstName: "Ava",
      shared: true,
      health: { nothing: false, note: "Qznote peanut" },
      contacts: [{ name: "Qzcontact One", relationship: "Qzaunt", phone: "+15125550177" }],
    });
    expect(p.guardians).toHaveLength(2);
    for (const g of p.guardians) expect(Object.keys(g).sort()).toEqual(["name", "phone"]);
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(
      /Qzaddr|Qzcity|79999|Qzdoctor|\+15125550188|Qzinsurer|QZPOL|Qzschool|@/,
    );
    expect(text).not.toContain(ava.dateOfBirth);
    expect(text).not.toContain(benReg);
  });

  it("says a family on the older wording has not shared, and gives nothing else of theirs", async () => {
    const p = (await players(ray.coach)).find((x) => x.registrationId === benReg);
    expect(p).toMatchObject({ shared: false, health: null, contacts: [], guardians: [] });
  });

  it("gives nothing to anyone who does not coach that team", async () => {
    expect((await players(cody.coach)).map((p) => p.registrationId)).toEqual([]);
    expect((await players(ray.coach)).map((p) => p.registrationId)).toEqual([benReg]);
    const registrar = (
      await officeUser(w, rw, "registrar", "emg-reg", { firstName: "Rita", lastName: "Reg" })
    ).actor;
    const treasurer = (
      await officeUser(w, rw, "treasurer", "emg-tres", { firstName: "Tom", lastName: "Tres" })
    ).actor;
    const outsider = (await newAdminOrg(w, "emg-outsider")).admin;
    for (const who of [rw.admin, outsider, registrar, treasurer, mum, dad, priya]) {
      const res = await take(who);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body).toEqual({ teams: [] });
    }
  });

  it("is recorded as sent once per coach and sign-up", async () => {
    await take(kendra.coach);
    const before = await audits("registration.emergency_sent", ava.id);
    expect(before).toBeGreaterThan(0);
    await take(kendra.coach);
    await take(luis.coach);
    expect(await audits("registration.emergency_sent", ava.id)).toBe(before);
    expect(await leakedRows(w, ava.id)).toEqual([]);
  });
});

describe("openings", () => {
  it("are taken once each, however often and however many at once", async () => {
    await take(luis.coach);
    const one = opening(avaReg);
    const before = (await audits("registration.emergency_opened", ava.id)) ?? 0;
    const both = await Promise.all([record(luis.coach, [one]), record(luis.coach, [one])]);
    for (const res of both) {
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.done).toEqual([one.id]);
    }
    expect(await done(luis.coach, [one])).toEqual([one.id]);
    expect(await stored([one.id])).toBe(1);
    expect(await audits("registration.emergency_opened", ava.id)).toBe(before + 1);
  });

  it("forged ones are dealt with and written nowhere", async () => {
    await take(luis.coach);
    await take(kendra.coach);
    const theirs = opening(avaReg);
    await done(kendra.coach, [theirs]);
    const forged = [opening(benReg), opening(randomUUID()), { ...theirs }];
    expect((await done(luis.coach, forged)).sort()).toEqual(forged.map((o) => o.id).sort());
    expect(await stored(forged.slice(0, 2).map((o) => o.id))).toBe(0);
    const owner = await w.sql<{ adult_id: string }>(
      "select adult_id from app.emergency_opening where id = $1::uuid",
      [theirs.id],
    );
    expect(owner).toEqual([{ adult_id: kendra.coach.userId }]);
    const never = opening(avaReg);
    expect(await done(cody.coach, [never])).toEqual([never.id]);
    expect(await stored([never.id])).toBe(0);
    expect(await audits("registration.emergency_opened", ben.id)).toBe(0);
  });

  it("keep their time between the first sending and now", async () => {
    await take(luis.coach);
    const future = opening(avaReg, { openedAt: "2099-01-01T00:00:00.000Z" });
    const early = opening(avaReg, { openedAt: "2001-01-01T00:00:00.000Z" });
    await done(luis.coach, [future, early]);
    const rows = await w.sql<{ ok: boolean }>(
      `select (o.opened_at >= c.first_sent_at - interval '1 millisecond' and o.opened_at <= now()) as ok
         from app.emergency_opening o join app.emergency_copy c using (adult_id, registration_id) where o.id = any($1::uuid[])`,
      [[future.id, early.id]],
    );
    expect(rows).toEqual([{ ok: true }, { ok: true }]);
  });

  it("refuses a malformed list or more than 200, writing nothing and echoing no detail", async () => {
    await take(luis.coach);
    const good = opening(avaReg);
    const bad = [
      [good, { ...opening(avaReg), id: "Qznote" }],
      [good, { ...opening(avaReg), openedAt: "not a time" }],
      [good, { id: randomUUID(), openedAt: new Date().toISOString() }],
      [good, ...Array.from({ length: 200 }, () => opening(avaReg))],
      "Qznote peanut",
    ];
    for (const openings of bad) {
      const res: ApiResponse = await record(luis.coach, openings);
      expectError(res, 422, "validation_failed");
      expect(JSON.stringify(res.body)).not.toMatch(NOTE);
    }
    expect(await stored([good.id])).toBe(0);
    const many = Array.from({ length: 200 }, () => opening(avaReg));
    expect(await done(luis.coach, many)).toHaveLength(200);
    expect(JSON.stringify(w.logs)).not.toMatch(MARKERS);
  });

  it("show in the family's and the club's Activity with the time, and in no other club's", async () => {
    await take(luis.coach);
    const openedAt = new Date().toISOString();
    await done(luis.coach, [opening(avaReg, { openedAt })]);
    type Item = { action: string; registration?: { openedAt?: string | null } | null };
    // every page: the openings recorded above push the sending past the first one
    const read = async (a: Actor, url: string) => {
      const items: Item[] = [];
      let cursor: string | null = null;
      do {
        const res: ApiResponse<{ items: Item[]; nextCursor: string | null }> = await a.get(url, {
          query: { limit: 50, ...(cursor ? { cursor } : {}) },
        });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
        expect(JSON.stringify(res.body)).not.toMatch(NOTE);
        items.push(...res.body.items);
        cursor = res.body.nextCursor;
      } while (cursor);
      return items;
    };
    for (const [who, url] of [
      [mum, `/v1/children/${ava.id}/activity`],
      [dad, `/v1/children/${ava.id}/activity`],
      [rw.admin, `/v1/admin/orgs/${rw.org.orgId}/activity`],
    ] as const) {
      const items = await read(who, url);
      expect(
        items.map((i) => i.action),
        url,
      ).toEqual(
        expect.arrayContaining(["registration.emergency_sent", "registration.emergency_opened"]),
      );
      const opened = items.find((i) => i.action === "registration.emergency_opened");
      expect(opened?.registration?.openedAt, url).toMatch(/^\d{4}-\d\d-\d\dT/);
    }
    const theirs = await read(other.admin, `/v1/admin/orgs/${other.org.orgId}/activity`);
    expect(theirs.filter((i) => i.action.startsWith("registration.emergency"))).toEqual([]);
  });

  it("are still taken from a coach who has since left, who gets nothing more", async () => {
    await take(kendra.coach);
    const res = await kendra.coach.post(`/v1/teams/${rw.team[NAVY]}/step-down`, {
      assignmentId: kendra.assignmentId,
      expectedVersion: 1,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await teams(kendra.coach)).toEqual([]);
    const late = opening(avaReg);
    expect(await done(kendra.coach, [late])).toEqual([late.id]);
    expect(await stored([late.id])).toBe(1);
  });
});

describe("limits", () => {
  it("allows 20 downloads a minute and refuses the next", async () => {
    clock.stop();
    for (let i = 0; i < 20; i++) expect((await take(cody.coach)).status, `call ${i + 1}`).toBe(200);
    expectError(await take(cody.coach), 429, "rate_limited");
  });
});
