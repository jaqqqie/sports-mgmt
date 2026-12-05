/**
 * 009 (specs/009-registration T012): helpers for the registration integration tests. Additive; `_util.ts` is the API lane's.
 *  * Every season here is dated relative to the org's today (America/Chicago, ADR 0013), so a test never meets a window that has "ended"
 * because the calendar moved (the spec's fixed Fall 2027 dates would).
 */
import { randomUUID } from "node:crypto";
import {
  ChildRegistrationsResponse,
  NoticesResponse,
  RegisterResponse,
  RegistrationDetail,
  RegistrationLinkPage,
  SeasonDetail,
  SeasonRegistrationsResponse,
} from "@sm/contracts";
import { expect } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  addDivision,
  createSeason,
  HCYFL_DIVISIONS,
  type MfaSetup,
  newAdminOrg,
  type Org,
  orgToday,
  parsed,
  seasonDetail,
  shiftIso,
} from "./_util.js";

export const WORDING = "registration.sharing.v1";
export const CODE_RE = /^[A-Za-z0-9_-]{22}$/;

export const windowUrl = (orgId: string, seasonId: string) =>
  `/v1/admin/orgs/${orgId}/seasons/${seasonId}/registration`;
export const registrationsUrl = (orgId: string, seasonId: string) =>
  `/v1/admin/orgs/${orgId}/seasons/${seasonId}/registrations`;
export const registrationUrl = (orgId: string, seasonId: string, id: string) =>
  `${registrationsUrl(orgId, seasonId)}/${id}`;

/** The code in a share link (`sportsmgmt://r#c=<22>` or `https://host/r#c=<22>`). */
export function codeOf(link: string): string {
  const m = /r#c=([A-Za-z0-9_-]{22})$/.exec(link);
  expect(m, `a registration link ends with r#c=<22 characters>: ${link}`).not.toBeNull();
  return (m as RegExpExecArray)[1] as string;
}

/** A birth date that makes the child exactly `age` whole years old on `asOf`. */
export function dobForAge(asOf: string, age: number): string {
  const d = new Date(`${asOf}T00:00:00.000Z`);
  d.setUTCFullYear(d.getUTCFullYear() - age);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export interface RegWorld {
  org: Org;
  admin: Actor;
  mfa: MfaSetup;
  today: string;
  seasonId: string;
  seasonName: string;
  startDate: string;
  endDate: string;
  ageAsOf: string;
  /** division name -> id: "K-2nd" (0-2), "3rd-4th" (3-4), "5th", "6th" (HCYFL_DIVISIONS) */
  division: Record<string, string>;
}

/** A fresh org with one MFA-checked admin, a season "Fall 2027" (relative dates) with the four HCYFL grade divisions. Registration is NOT opened. */
export async function regWorld(
  w: World,
  tag: string,
  opts: { divisions?: boolean; seasonName?: string } = {},
): Promise<RegWorld> {
  const { org, admin, mfa } = await newAdminOrg(w, tag);
  const today = await orgToday(admin, org.orgId);
  const startDate = shiftIso(today, 60);
  const endDate = shiftIso(today, 150);
  const ageAsOf = shiftIso(today, 90);
  const seasonName = opts.seasonName ?? "Fall 2027";
  let page = await createSeason(admin, org.orgId, {
    name: seasonName,
    startDate,
    endDate,
    ageAsOf,
  });
  if (opts.divisions !== false)
    for (const d of HCYFL_DIVISIONS)
      page = await addDivision(admin, org.orgId, page.id, { ...d, basis: "grade" });
  const division: Record<string, string> = {};
  for (const d of page.divisions) division[d.name] = d.id;
  return {
    org,
    admin,
    mfa,
    today,
    seasonId: page.id,
    seasonName,
    startDate,
    endDate,
    ageAsOf,
    division,
  };
}

/** POST …/registration/open; asserts 200 and returns the season page and the link's code. */
export async function openRegistration(
  rw: { admin: Actor; org: { orgId: string }; seasonId: string },
  body: { expectedVersion?: number | null; closeDate?: string | null } = {},
): Promise<{ page: SeasonDetail; code: string; link: string }> {
  const page = parsed(
    await rw.admin.post(`${windowUrl(rw.org.orgId, rw.seasonId)}/open`, {
      expectedVersion: null,
      closeDate: null,
      ...body,
    }),
    200,
    SeasonDetail,
  );
  const link = (page.registration as { link: string | null }).link;
  expect(link, "an open registration has a link").not.toBeNull();
  return { page, code: codeOf(link as string), link: link as string };
}

/** A fresh org with registration open: the common start of most tests. */
export async function openWorld(w: World, tag: string, over: { closeDate?: string | null } = {}) {
  const rw = await regWorld(w, tag);
  const opened = await openRegistration(rw, over);
  return { ...rw, ...opened };
}

/** A signed-in guardian with one child (the child's age on `asOf` when given). */
export async function guardianWith(
  w: World,
  tag: string,
  child: { firstName?: string; lastName?: string; dateOfBirth?: string } = {},
) {
  const actor = await w.signIn(tag);
  const c = await w.createChild(actor, {
    firstName: child.firstName ?? "Leo",
    lastName: child.lastName ?? "Ortega",
    ...(child.dateOfBirth === undefined ? {} : { dateOfBirth: child.dateOfBirth }),
  });
  return { actor, child: c };
}

export const lookup = (actor: Actor, code: string) =>
  actor.post("/v1/registration-links/lookup", { code });
export async function lookupPage(actor: Actor, code: string) {
  return parsed(await lookup(actor, code), 200, RegistrationLinkPage);
}

export function registerBody(
  code: string,
  childId: string,
  over: Partial<{
    id: string;
    grade: string;
    divisionId: string | null;
    sharingWordingVersion: string;
  }> = {},
) {
  return {
    id: randomUUID(),
    code,
    childId,
    grade: "3",
    divisionId: null,
    sharingWordingVersion: WORDING,
    ...over,
  };
}
export const register = (actor: Actor, body: ReturnType<typeof registerBody>) =>
  actor.post("/v1/registrations", body);
/** Registers and asserts 201; returns the registration id. */
export async function registerOk(
  actor: Actor,
  code: string,
  childId: string,
  over: Parameters<typeof registerBody>[2] = {},
): Promise<string> {
  const res = await register(actor, registerBody(code, childId, over));
  return parsed(res, 201, RegisterResponse).registrationId;
}

export async function childRegistrations(actor: Actor, childId: string) {
  return parsed(
    await actor.get(`/v1/children/${childId}/registrations`),
    200,
    ChildRegistrationsResponse,
  ).items;
}
export async function regList(admin: Actor, orgId: string, seasonId: string) {
  return parsed(
    await admin.get(registrationsUrl(orgId, seasonId)),
    200,
    SeasonRegistrationsResponse,
  );
}
export async function regDetail(admin: Actor, orgId: string, seasonId: string, id: string) {
  return parsed(await admin.get(registrationUrl(orgId, seasonId, id)), 200, RegistrationDetail);
}
export async function seasonPage(rw: { admin: Actor; org: { orgId: string }; seasonId: string }) {
  return seasonDetail(rw.admin, rw.org.orgId, rw.seasonId);
}

/** The actor's notices of the registration kinds, newest first. */
export async function registrationNotices(actor: Actor) {
  // Follow every page: the race test leaves 100 notices for one guardian, more than one page holds.
  const items: NoticesResponse["items"] = [];
  let cursor: string | null = null;
  do {
    const query: Record<string, string | number> = { limit: 50 };
    if (cursor) query.cursor = cursor;
    const page = parsed(await actor.get("/v1/notices", { query }), 200, NoticesResponse);
    items.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return items.filter((i) => i.kind.startsWith("registration_"));
}

/** Audit entries of one action for a season (owner read, for counting only). */
export async function seasonAuditCount(
  w: World,
  seasonId: string,
  action: string,
): Promise<number> {
  const rows = await w.sql<{ n: number }>(
    "select count(*)::int as n from audit.entry where season_id = $1::uuid and action = $2",
    [seasonId, action],
  );
  return (rows[0] as { n: number }).n;
}
