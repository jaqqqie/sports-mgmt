/**
 * 050 (specs/050-places-and-waitlist, tests-first): helpers for the waitlist integration tests. The schemas are loose and
 * local so the tests typecheck before the contracts exist.
 */
import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { z } from "zod";
import type { Actor, ApiResponse, World } from "./_harness.js";
import {
  guardianWith,
  type openWorld,
  register,
  registerBody,
  registrationUrl,
} from "./_registration-util.js";
import { divisionBody, parsed } from "./_util.js";
import type { PaymentsWorld } from "./setup.js";

export const WORDING_WAITLIST = "waitlist.sharing.v1";
const DAY_MS = 86_400_000;

/** Every limited request is a day after the last, so no limit is met. */
export function waitlistClock() {
  let now = Date.now();
  return { limiterNow: () => (now += DAY_MS) };
}

export type Club = Awaited<ReturnType<typeof openWorld>>;
export type Family = Awaited<ReturnType<typeof guardianWith>>;

export const family = (w: World, tag: string, firstName = "Leo") =>
  guardianWith(w, tag, { firstName });

export const seasonBase = (c: Club) => `/v1/admin/orgs/${c.org.orgId}/seasons/${c.seasonId}`;
export const lineUrl = (c: Club) => `${seasonBase(c)}/waitlist`;

export const errorOf = (res: { body: unknown }) =>
  (res.body as { error?: { code?: string; fields?: Record<string, string> } } | null)?.error;

export function expectRefused(res: ApiResponse, status: number, code: string): void {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  expect(errorOf(res)?.code).toBe(code);
}

let names = 0;
/** A new grade-3 division with this many places (null: no limit), added by the club's admin. */
export async function placesDivision(club: Club, placeLimit: number | null): Promise<string> {
  const body = {
    ...divisionBody({
      name: `Places ${++names}`,
      rangeFrom: 3,
      rangeTo: 3,
      weightLimitLb: null,
    }),
    placeLimit,
  };
  const res = await club.admin.post(`${seasonBase(club)}/divisions`, body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return body.id;
}

const Division = z.object({
  id: z.string(),
  version: z.number().int(),
  placeLimit: z.number().int().nullable(),
  placesHeld: z.number().int().nullable(),
  waitingCount: z.number().int().nullable(),
});
export const Season = z.object({
  waitlist: z.object({
    on: z.boolean(),
    afterClose: z.boolean(),
    offerDays: z.number().int(),
    version: z.number().int(),
  }),
  divisions: z.array(Division),
});

export async function season(club: Club, as: Actor = club.admin) {
  return parsed(await as.get(seasonBase(club)), 200, Season);
}
export async function divisionOf(club: Club, divisionId: string, as: Actor = club.admin) {
  const d = (await season(club, as)).divisions.find((x) => x.id === divisionId);
  expect(d, "the division is on the season page").toBeDefined();
  return d as z.infer<typeof Division>;
}
export async function setLimit(club: Club, divisionId: string, placeLimit: number | null) {
  const { version } = await divisionOf(club, divisionId);
  return club.admin.patch(`${seasonBase(club)}/divisions/${divisionId}`, {
    expectedVersion: version,
    placeLimit,
  });
}
export async function putSetting(
  club: Club,
  over: { on?: boolean; afterClose?: boolean; offerDays?: number } = {},
) {
  const { version, ...now } = (await season(club)).waitlist;
  return club.admin.put(`${seasonBase(club)}/waitlist-setting`, {
    expectedVersion: version,
    ...now,
    ...over,
  });
}
export async function setWaitlist(club: Club, over: Parameters<typeof putSetting>[1]) {
  const res = await putSetting(club, over);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}
export async function closeSignUps(club: Club) {
  const now = (await club.admin.get(seasonBase(club))).body as {
    registration: { version: number };
  };
  const res = await club.admin.post(`${seasonBase(club)}/registration/close`, {
    expectedVersion: now.registration.version,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

export function joinBody(
  club: Club,
  childId: string,
  divisionId: string,
  id: string = randomUUID(),
) {
  return {
    id,
    code: club.code,
    childId,
    grade: "3",
    divisionId,
    sharingWordingVersion: WORDING_WAITLIST,
  };
}
export const join = (actor: Actor, club: Club, childId: string, divisionId: string, id?: string) =>
  actor.post("/v1/registration-links/waitlist", joinBody(club, childId, divisionId, id));
/** Joins and asserts 201; returns the entry id. */
export async function joinOk(actor: Actor, club: Club, childId: string, divisionId: string) {
  const res = await join(actor, club, childId, divisionId);
  return parsed(res, 201, z.object({ entryId: z.string() })).entryId;
}

export const signUpBodyFor = (club: Club, childId: string, divisionId: string | null) =>
  registerBody(club.code, childId, { divisionId });
export const signUp = (actor: Actor, club: Club, childId: string, divisionId: string | null) =>
  register(actor, signUpBodyFor(club, childId, divisionId));
export async function signUpOk(
  actor: Actor,
  club: Club,
  childId: string,
  divisionId: string | null,
): Promise<string> {
  const res = await signUp(actor, club, childId, divisionId);
  return parsed(res, 201, z.object({ registrationId: z.string() })).registrationId;
}
export async function removeSignUp(club: Club, registrationId: string) {
  const url = registrationUrl(club.org.orgId, club.seasonId, registrationId);
  const { version } = (await club.admin.get(url)).body as { version: number };
  const res = await club.admin.post(`${url}/remove`, { expectedVersion: version });
  expect(res.status, JSON.stringify(res.body)).toBe(204);
}

/** A division with this many places, each taken by a new family. */
export async function fullDivision(w: World, club: Club, places = 1) {
  const divisionId = await placesDivision(club, places);
  const holders: { actor: Actor; childId: string; registrationId: string }[] = [];
  for (let i = 0; i < places; i++) {
    const h = await family(w, "holder", "Holly");
    holders.push({
      actor: h.actor,
      childId: h.child.id,
      registrationId: await signUpOk(h.actor, club, h.child.id, divisionId),
    });
  }
  return { divisionId, holders };
}

/** A new family already waiting for this division. */
export async function waiting(w: World, club: Club, divisionId: string, firstName = "Wren") {
  const f = await family(w, "waiting", firstName);
  const entryId = await joinOk(f.actor, club, f.child.id, divisionId);
  return { ...f, entryId };
}

const Row = z.object({
  id: z.string(),
  version: z.number().int(),
  child: z.object({ firstName: z.string(), lastName: z.string() }),
  grade: z.string(),
  ageOnAsOf: z.number().int(),
  outsideRange: z.boolean(),
  joinedAt: z.string(),
  joinedBy: z.unknown(),
  position: z.number().int().nullable(),
  offerUntil: z.string().nullable(),
  offerRanOut: z.boolean(),
});
export const Line = z.object({
  divisions: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      placeLimit: z.number().int().nullable(),
      held: z.number().int(),
      free: z.number().int().nullable(),
      rows: z.array(Row),
    }),
  ),
  can: z.object({ offer: z.boolean() }),
});

export async function line(club: Club, as: Actor = club.admin) {
  return parsed(await as.get(lineUrl(club)), 200, Line);
}
export async function lineRow(club: Club, entryId: string) {
  return (await line(club)).divisions.flatMap((d) => d.rows).find((r) => r.id === entryId);
}
async function expected(club: Club, entryId: string) {
  return (await lineRow(club, entryId))?.version ?? 1;
}

export async function offerBody(club: Club, entryIds: string[], overLimit = false) {
  const entries: { id: string; expectedVersion: number }[] = [];
  for (const id of entryIds) entries.push({ id, expectedVersion: await expected(club, id) });
  return { entries, overLimit };
}
export const postOffers = (club: Club, body: unknown, as: Actor = club.admin) =>
  as.post(`${lineUrl(club)}/offers`, body);
export async function offerOk(club: Club, entryIds: string[], overLimit = false) {
  const res = await postOffers(club, await offerBody(club, entryIds, overLimit));
  return parsed(res, 200, Line);
}
export const takeBack = async (club: Club, entryId: string) =>
  club.admin.post(`${lineUrl(club)}/${entryId}/take-back`, {
    expectedVersion: await expected(club, entryId),
  });
export const removeFromLine = async (club: Club, entryId: string) =>
  club.admin.delete(`${lineUrl(club)}/${entryId}`, {
    query: { expectedVersion: await expected(club, entryId) },
  });

const Offered = z.object({
  entryId: z.string(),
  seasonName: z.string(),
  orgName: z.string(),
  divisionName: z.string(),
  joinedAt: z.string(),
  joinedBy: z.object({ name: z.string(), isMe: z.boolean() }),
  position: z.number().int().nullable(),
  offerUntil: z.string().nullable(),
  code: z.string(),
});
const ChildPage = z.object({
  waitlist: z.array(Offered),
  items: z.array(
    z.object({
      id: z.string(),
      fee: z.object({ status: z.string(), payBy: z.string().nullish() }).nullable(),
    }),
  ),
});
export async function childPage(actor: Actor, childId: string) {
  return parsed(await actor.get(`/v1/children/${childId}/registrations`), 200, ChildPage);
}

const SignUpPage = z.object({
  state: z.string(),
  signUpsClosed: z.boolean(),
  waitlistOpen: z.boolean(),
  divisions: z.array(
    z.object({
      id: z.string(),
      places: z.object({
        left: z.number().int().nullable(),
        full: z.boolean(),
        waiting: z.number().int().nullable(),
      }),
    }),
  ),
  children: z.array(
    z.object({
      id: z.string(),
      waitlist: z
        .object({
          entryId: z.string(),
          divisionId: z.string(),
          divisionName: z.string(),
          position: z.number().int().nullable(),
          offerUntil: z.string().nullable(),
        })
        .nullable(),
    }),
  ),
});
export async function signUpPage(actor: Actor, club: Club) {
  const res = await actor.post("/v1/registration-links/lookup", { code: club.code });
  return parsed(res, 200, SignUpPage);
}

export async function offersOnHome(actor: Actor) {
  const res = await actor.get("/v1/family/needs-you");
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const { items } = res.body as { items: Record<string, unknown>[] };
  return items.filter((i) => i.kind === "place_offer");
}

/** Places held now, counted from the rows: active sign-ups plus offers still running. */
export async function held(w: World, divisionId: string): Promise<number> {
  const rows = await w.sql<{ n: number }>(
    `select ((select count(*) from app.season_registration r where r.division_id = $1::uuid and r.status = 'active')
      + (select count(*) from app.waitlist_entry e where e.division_id = $1::uuid and e.status = 'offered'
           and e.offer_last_day >= app.org_today(e.organization_id)))::int as n`,
    [divisionId],
  );
  return (rows[0] as { n: number }).n;
}
export async function entryStatus(w: World, entryId: string): Promise<string> {
  const rows = await w.sql<{ status: string }>(
    "select status::text as status from app.waitlist_entry where id = $1::uuid",
    [entryId],
  );
  return (rows[0] as { status: string }).status;
}
/** An offer whose last day was yesterday at the club: it has run out. */
export async function runOut(w: PaymentsWorld, entryId: string) {
  await w.sql(
    "update app.waitlist_entry set offer_last_day = app.org_today(organization_id) - 1 where id = $1::uuid",
    [entryId],
  );
}
