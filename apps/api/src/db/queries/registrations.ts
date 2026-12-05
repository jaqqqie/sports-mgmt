import type {
  ChildRegistration,
  DivisionBasis,
  RegistrationDetail,
  RegistrationDivision,
  RegistrationLinkPage,
  RegistrationRow,
  SchoolGrade,
  SeasonRegistrationsResponse,
  Sport,
} from "@sm/contracts";
import { ageOn, compareDivisions, isOutsideRange, recommendDivisions } from "@sm/domain";
import { ApiProblem } from "../../middleware/errors.js";
import type { Tx } from "../pool.js";

/**
 * Registration (009, contracts/api.md; data-model §3). Every write is an `app.*` command, every read an `app.*` function
 * with its exact columns: the person-level facts (birth date, guardian contact) are read live, never copied.
 * The list reads a birth date only to decide "Outside range" and drops it before building rows.
 */

const changedBy = (name: string | null, isMe: boolean) => (name === null ? null : { name, isMe });

// ---------------------------------------------------------------------------------------------------------------
// Guardian side
// ---------------------------------------------------------------------------------------------------------------

interface LinkRow {
  state: "invalid" | "not_open" | "closed" | "open";
  org_name: string | null;
  season_name: string | null;
  sport: Sport | null;
  start_date: string | null;
  end_date: string | null;
  age_as_of: string | null;
  close_date: string | null;
  divisions: RegistrationDivision[] | null;
}

interface LinkChildRow {
  child_id: string;
  first_name: string;
  last_name: string;
  preferred_name: string | null;
  date_of_birth: string;
  registration_id: string | null;
  division_name: string | null;
  guardians: { firstName: string; lastName: string; isMe: boolean }[];
}

/** What the link shows, for any code and in every state (`invalid` included). Never a count, a registration or a person. */
export async function lookupRegistrationLink(tx: Tx, code: string): Promise<RegistrationLinkPage> {
  const rows = await tx<LinkRow[]>`
    select state, org_name, season_name, sport::text as sport, start_date::text, end_date::text,
           age_as_of::text, close_date::text, divisions
      from app.registration_link(${code})`;
  const r = rows[0];
  if (!r || r.state === "invalid") return { state: "invalid" };
  const orgName = r.org_name ?? "";
  const seasonName = r.season_name ?? "";
  if (r.state === "closed") return { state: "closed", orgName, seasonName };
  if (r.state === "not_open") return { state: "not_open", orgName, seasonName };
  const ageAsOf = r.age_as_of as string;
  const kids = await tx<LinkChildRow[]>`
    select child_id, first_name, last_name, preferred_name, date_of_birth::text as date_of_birth,
           registration_id, division_name, guardians
      from app.registration_link_children(${code})`;
  return {
    state: "open",
    orgName,
    season: {
      name: seasonName,
      sport: r.sport as Sport,
      startDate: r.start_date as string,
      endDate: r.end_date as string,
      ageAsOf,
    },
    closeDate: r.close_date,
    divisions: [...(r.divisions ?? [])].sort(compareDivisions),
    children: kids.map((k) => ({
      id: k.child_id,
      firstName: k.first_name,
      lastName: k.last_name,
      preferredName: k.preferred_name,
      ageOnAsOf: ageOn(k.date_of_birth, ageAsOf),
      registration: k.registration_id === null ? null : { divisionName: k.division_name },
      guardians: k.guardians,
    })),
  };
}

export interface RegisterInput {
  id: string;
  code: string;
  childId: string;
  grade: SchoolGrade;
  divisionId: string | null;
  sharingWordingVersion: string;
}

/** `replayed` is true when the id already existed for this adult, child and season: nothing was written (ADR 0014). */
export async function registerChild(
  tx: Tx,
  input: RegisterInput,
): Promise<{ registrationId: string; replayed: boolean }> {
  const rows = await tx<{ registration_id: string; replayed: boolean }[]>`
    select registration_id, replayed from app.register_child(
      ${input.id}::uuid, ${input.code}, ${input.childId}::uuid, ${input.grade}::app.school_grade,
      ${input.divisionId}::uuid, ${input.sharingWordingVersion})`;
  const r = rows[0] as { registration_id: string; replayed: boolean };
  return { registrationId: r.registration_id, replayed: r.replayed === true };
}

/** A child that is not mine (or not active) is the same 404 as `GET /v1/children/{childId}`. */
export async function requireMyChild(tx: Tx, childId: string): Promise<void> {
  const rows = await tx<{ one: number }[]>`
    select 1 as one from app.child c
     where c.id = ${childId}::uuid and c.id in (select authz.my_active_child_ids())`;
  if (rows.length === 0) throw ApiProblem.of("not_found");
}

interface MyRegistrationRow {
  registration_id: string;
  season_name: string;
  season_start_date: string;
  org_name: string;
  division_name: string | null;
  registered_by_name: string;
  registered_by_is_me: boolean;
  registered_at: Date;
  org_today: string;
}

export async function listChildRegistrations(
  tx: Tx,
  childId: string,
): Promise<ChildRegistration[]> {
  await requireMyChild(tx, childId);
  const rows = await tx<MyRegistrationRow[]>`
    select registration_id, season_name, season_start_date::text as season_start_date, org_name, division_name,
           registered_by_name, registered_by_is_me, registered_at, org_today::text as org_today
      from app.my_child_registrations(${childId}::uuid)`;
  return rows.map((r) => ({
    id: r.registration_id,
    seasonName: r.season_name,
    orgName: r.org_name,
    division: r.division_name === null ? null : { name: r.division_name },
    registeredBy: { name: r.registered_by_name, isMe: r.registered_by_is_me },
    registeredAt: r.registered_at.toISOString(),
    seasonStartDate: r.season_start_date,
    can: { withdraw: r.org_today < r.season_start_date },
  }));
}

/** The registration must be this child's (any status: an ended one is `410 gone` from the command); else 404. */
export async function requireChildsRegistration(
  tx: Tx,
  childId: string,
  registrationId: string,
): Promise<void> {
  const rows = await tx<{ one: number }[]>`
    select 1 as one from app.season_registration
     where id = ${registrationId}::uuid and child_id = ${childId}::uuid`;
  if (rows.length === 0) throw ApiProblem.of("not_found");
}

export async function withdrawRegistration(tx: Tx, registrationId: string): Promise<void> {
  await tx`select app.withdraw_registration(${registrationId}::uuid)`;
}

// ---------------------------------------------------------------------------------------------------------------
// Admin side: window commands
// ---------------------------------------------------------------------------------------------------------------

export async function openRegistration(
  tx: Tx,
  orgId: string,
  seasonId: string,
  expectedVersion: number | null,
  closeDate: string | null,
  code: string,
): Promise<void> {
  await tx`select app.open_registration(${orgId}::uuid, ${seasonId}::uuid, ${expectedVersion}::int,
                                         ${closeDate}::date, ${code})`;
}

export async function closeRegistration(
  tx: Tx,
  orgId: string,
  seasonId: string,
  expectedVersion: number | null,
): Promise<void> {
  await tx`select app.close_registration(${orgId}::uuid, ${seasonId}::uuid, ${expectedVersion}::int)`;
}

export async function setRegistrationCloseDate(
  tx: Tx,
  orgId: string,
  seasonId: string,
  expectedVersion: number,
  closeDate: string | null,
): Promise<void> {
  await tx`select app.set_registration_close_date(${orgId}::uuid, ${seasonId}::uuid, ${expectedVersion}::int,
                                                  ${closeDate}::date)`;
}

// ---------------------------------------------------------------------------------------------------------------
// Admin side: the list, one registration, place/move, remove
// ---------------------------------------------------------------------------------------------------------------

interface SeasonFacts {
  id: string;
  name: string;
  age_as_of: string;
  archived: boolean;
  org_name: string;
}

async function seasonFacts(tx: Tx, orgId: string, seasonId: string): Promise<SeasonFacts> {
  const rows = await tx<SeasonFacts[]>`
    select s.id, s.name, s.age_as_of::text as age_as_of, (s.archived_at is not null) as archived,
           o.name as org_name
      from app.season s join app.organization o on o.id = s.organization_id
     where s.id = ${seasonId}::uuid and s.organization_id = ${orgId}::uuid`;
  const s = rows[0];
  if (!s) throw ApiProblem.of("gone");
  return s;
}

interface DivisionRow {
  id: string;
  name: string;
  basis: DivisionBasis;
  range_from: number;
  range_to: number;
  weight_limit_lb: number | null;
}

async function seasonDivisions(
  tx: Tx,
  orgId: string,
  seasonId: string,
): Promise<RegistrationDivision[]> {
  const rows = await tx<DivisionRow[]>`
    select d.id, d.name, d.basis::text as basis, d.range_from::int, d.range_to::int, d.weight_limit_lb::int
      from app.division d
     where d.season_id = ${seasonId}::uuid and d.organization_id = ${orgId}::uuid`;
  return rows
    .map((d) => ({
      id: d.id,
      name: d.name,
      basis: d.basis,
      rangeFrom: d.range_from,
      rangeTo: d.range_to,
      weightLimitLb: d.weight_limit_lb,
    }))
    .sort(compareDivisions);
}

interface ListRow {
  registration_id: string;
  child_first_name: string;
  child_last_name: string;
  date_of_birth: string;
  grade: SchoolGrade;
  division_id: string | null;
  registered_at: Date;
  guardian_names: string[];
}

/** The season's active registrations by division (data-model §3.5); the birth date never leaves this function. */
export async function listSeasonRegistrations(
  tx: Tx,
  orgId: string,
  seasonId: string,
): Promise<SeasonRegistrationsResponse> {
  const season = await seasonFacts(tx, orgId, seasonId);
  const divisions = await seasonDivisions(tx, orgId, seasonId);
  const rows = await tx<ListRow[]>`
    select registration_id, child_first_name, child_last_name, date_of_birth::text as date_of_birth, grade::text as grade,
           division_id, registered_at, guardian_names
      from app.season_registration_rows(${orgId}::uuid, ${seasonId}::uuid)`;
  const byDivision = new Map<string, RegistrationRow[]>();
  const needsDivision: RegistrationRow[] = [];
  for (const r of rows) {
    const division = divisions.find((d) => d.id === r.division_id) ?? null;
    const row: RegistrationRow = {
      id: r.registration_id,
      child: { firstName: r.child_first_name, lastName: r.child_last_name },
      grade: r.grade,
      guardianNames: r.guardian_names,
      registeredAt: r.registered_at.toISOString(),
      outsideRange: isOutsideRange(division, r.grade, ageOn(r.date_of_birth, season.age_as_of)),
    };
    if (division === null) needsDivision.push(row);
    else byDivision.set(division.id, [...(byDivision.get(division.id) ?? []), row]);
  }
  return {
    season: { id: season.id, name: season.name, ageAsOf: season.age_as_of },
    orgName: season.org_name,
    needsDivision,
    divisions: divisions.map((division) => ({ division, rows: byDivision.get(division.id) ?? [] })),
    total: rows.length,
  };
}

interface OneRow {
  registration_id: string;
  season_id: string;
  child_first_name: string;
  child_last_name: string;
  date_of_birth: string;
  grade: SchoolGrade;
  division_id: string | null;
  registered_by_name: string;
  registered_by_is_me: boolean;
  registered_at: Date;
  version: number;
  updated_at: Date;
  updated_by_name: string | null;
  updated_by_is_me: boolean;
}

interface GuardianRow {
  first_name: string;
  last_name: string;
  phone_e164: string;
  email: string | null;
  is_registrant: boolean;
}

async function oneRow(tx: Tx, orgId: string, registrationId: string): Promise<OneRow | null> {
  const rows = await tx<OneRow[]>`
    select registration_id, season_id, child_first_name, child_last_name, date_of_birth::text as date_of_birth,
           grade::text as grade, division_id, registered_by_name, registered_by_is_me, registered_at, version,
           updated_at, updated_by_name, updated_by_is_me
      from app.registration_for_org(${orgId}::uuid, ${registrationId}::uuid)`;
  return rows[0] ?? null;
}

/** One active registration of this season (FR-012): else `410 gone`. `mayManage` folds into `can`. */
export async function getRegistrationDetail(
  tx: Tx,
  orgId: string,
  seasonId: string,
  registrationId: string,
  mayManage: boolean,
): Promise<RegistrationDetail> {
  const r = await oneRow(tx, orgId, registrationId);
  if (!r || r.season_id !== seasonId) throw ApiProblem.of("gone");
  const season = await seasonFacts(tx, orgId, seasonId);
  const divisions = await seasonDivisions(tx, orgId, seasonId);
  const guardians = await tx<GuardianRow[]>`
    select first_name, last_name, phone_e164, email, is_registrant
      from app.registration_guardians_for_org(${orgId}::uuid, ${registrationId}::uuid)`;
  const age = ageOn(r.date_of_birth, season.age_as_of);
  const division = divisions.find((d) => d.id === r.division_id) ?? null;
  return {
    id: r.registration_id,
    version: r.version,
    season: {
      id: season.id,
      name: season.name,
      ageAsOf: season.age_as_of,
      archived: season.archived,
    },
    orgName: season.org_name,
    child: {
      firstName: r.child_first_name,
      lastName: r.child_last_name,
      dateOfBirth: r.date_of_birth,
      ageOnAsOf: age,
    },
    grade: r.grade,
    division,
    outsideRange: isOutsideRange(division, r.grade, age),
    recommended: recommendDivisions(divisions, r.grade, age).map((d) => ({
      id: d.id,
      name: d.name,
    })),
    guardians: guardians.map((g) => ({
      firstName: g.first_name,
      lastName: g.last_name,
      phone: g.phone_e164,
      email: g.email,
      isRegistrant: g.is_registrant,
    })),
    registeredBy: { name: r.registered_by_name, isMe: r.registered_by_is_me },
    registeredAt: r.registered_at.toISOString(),
    divisions: divisions.map((d) => ({ id: d.id, name: d.name })),
    updatedAt: r.updated_at.toISOString(),
    updatedBy: changedBy(r.updated_by_name, r.updated_by_is_me),
    can: { place: mayManage && !season.archived, remove: mayManage },
  };
}

/** Who last changed an active registration and when (the 409 body's source); null once it has ended. */
export async function lastChangeToRegistration(
  tx: Tx,
  orgId: string,
  registrationId: string,
): Promise<{ changedBy: { name: string; isMe: boolean } | null; changedAt: string } | null> {
  const r = await oneRow(tx, orgId, registrationId);
  return r
    ? {
        changedBy: changedBy(r.updated_by_name, r.updated_by_is_me),
        changedAt: r.updated_at.toISOString(),
      }
    : null;
}

export async function placeRegistration(
  tx: Tx,
  orgId: string,
  registrationId: string,
  expectedVersion: number,
  divisionId: string,
): Promise<void> {
  await tx`select app.place_registration(${orgId}::uuid, ${registrationId}::uuid, ${expectedVersion}::int,
                                         ${divisionId}::uuid)`;
}

export async function removeRegistration(
  tx: Tx,
  orgId: string,
  seasonId: string,
  registrationId: string,
  expectedVersion: number,
): Promise<void> {
  const r = await oneRow(tx, orgId, registrationId);
  if (!r || r.season_id !== seasonId) throw ApiProblem.of("gone");
  await tx`select app.remove_registration(${orgId}::uuid, ${registrationId}::uuid, ${expectedVersion}::int)`;
}
