import type {
  ChildRegistration,
  ChildRegistrationFee,
  ChildTeamStaffGroup,
  DivisionBasis,
  LinkDivision,
  LinkFee,
  LinkWaitlist,
  RegisterDetails,
  RegistrationDetail,
  RegistrationDivision,
  RegistrationLinkPage,
  RegistrationRow,
  SchoolGrade,
  SeasonRegistrationsResponse,
  SignUpWaiver,
  Sport,
  WaiverSignatures,
} from "@sm/contracts";
import {
  compareDivisions,
  compareTeamNames,
  isOutsideRange,
  recommendDivisions,
  type SignupItem,
} from "@sm/domain";
import { ApiProblem } from "../../middleware/errors.js";
import type { Tx } from "../pool.js";
import { permissionsIn } from "./authz.js";
import { privateStatement, registrationDetails } from "./details.js";
import { rosterCounts } from "./rosterCounts.js";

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
  divisions: LinkDivision[] | null;
  /** 050: null unless open. */
  sign_ups_closed: boolean | null;
  waitlist_open: boolean | null;
  /** 013: null unless `state = 'open'` and the season has a fee. */
  fee_cents: number | null;
  card_payments: boolean | null;
  /** 047: null unless open. */
  questions_version: number | null;
  items: SignupItem[] | null;
  /** 049 */
  waivers: SignUpWaiver[] | null;
}

interface LinkChildRow {
  child_id: string;
  first_name: string;
  last_name: string;
  preferred_name: string | null;
  age_on_as_of: number;
  registration_id: string | null;
  division_name: string | null;
  guardians: { firstName: string; lastName: string; isMe: boolean }[];
  /** 050 */
  waitlist: LinkWaitlist | null;
}

/** 013: the season fee on an open link; null = no fee (the page then says fees are paid to the org outside the app). */
function linkFee(
  r: Pick<LinkRow, "fee_cents" | "card_payments">,
  cardsOffered: boolean,
): LinkFee | null {
  return r.fee_cents === null
    ? null
    : { amountCents: r.fee_cents, cardPayments: cardsOffered && r.card_payments === true };
}

/**
 * What the link shows, for any code and in every state (`invalid` included). Never a registration or a person; the only
 * counts are places left at five or fewer and the length of a full division's line (050, ADR 0032).
 * `cardsOffered`: the server has a payments gateway (`STRIPE_MODE` is not `off`); without one no card payment is advertised
 * even for an org whose stored Stripe state is active.
 */
export async function lookupRegistrationLink(
  tx: Tx,
  code: string,
  cardsOffered: boolean,
): Promise<RegistrationLinkPage> {
  const rows = await tx<LinkRow[]>`
    select state, org_name, season_name, sport::text as sport, start_date::text, end_date::text,
           age_as_of::text, close_date::text, divisions, fee_cents, card_payments,
           questions_version, items::text[] as items, waivers, sign_ups_closed, waitlist_open
      from app.registration_link(${code})`;
  const r = rows[0];
  if (!r || r.state === "invalid") return { state: "invalid" };
  const orgName = r.org_name ?? "";
  const seasonName = r.season_name ?? "";
  if (r.state === "closed") return { state: "closed", orgName, seasonName };
  if (r.state === "not_open") return { state: "not_open", orgName, seasonName };
  const ageAsOf = r.age_as_of as string;
  const kids = await tx<LinkChildRow[]>`
    select child_id, first_name, last_name, preferred_name,
           app.age_on(date_of_birth, ${ageAsOf}::date)::int as age_on_as_of,
           registration_id, division_name, guardians, waitlist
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
    fee: linkFee(r, cardsOffered),
    questions: { version: r.questions_version ?? 0, items: r.items ?? [] },
    waivers: r.waivers ?? [],
    divisions: [...(r.divisions ?? [])].sort(compareDivisions),
    signUpsClosed: r.sign_ups_closed === true,
    waitlistOpen: r.waitlist_open === true,
    children: kids.map((k) => ({
      id: k.child_id,
      firstName: k.first_name,
      lastName: k.last_name,
      preferredName: k.preferred_name,
      ageOnAsOf: k.age_on_as_of,
      registration: k.registration_id === null ? null : { divisionName: k.division_name },
      guardians: k.guardians,
      waitlist: k.waitlist,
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
  /** 047: what wording version 3 shares; undefined with an earlier one. */
  details?: RegisterDetails | undefined;
  /** 049: undefined when the season asks for none. */
  signatures?: WaiverSignatures | undefined;
}

/** `replayed` is true when the id already existed for this adult, child and season: nothing was written (ADR 0014). */
export async function registerChild(
  tx: Tx,
  input: RegisterInput,
): Promise<{ registrationId: string; replayed: boolean }> {
  if (input.details !== undefined || input.signatures !== undefined) await privateStatement(tx);
  const rows = await tx<{ registration_id: string; replayed: boolean }[]>`
    select registration_id, replayed from app.register_child(
      ${input.id}::uuid, ${input.code}, ${input.childId}::uuid, ${input.grade}::app.school_grade,
      ${input.divisionId}::uuid, ${input.sharingWordingVersion},
      ${input.details === undefined ? null : JSON.stringify(input.details)}::text::jsonb,
      ${input.signatures === undefined ? null : JSON.stringify(input.signatures)}::text::jsonb)`;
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
  team_name: string | null;
  team_staff: TeamStaffEntry[] | null;
  // 013 (data-model §3.4): the nine fee columns
  fee_status: "none" | "unpaid" | "paid" | "refunded";
  fee_cents: number | null;
  paid_via: "card" | "org" | null;
  card_paid_cents: number | null;
  paid_on: string | null;
  refunded_cents: number | null;
  refunded_on: string | null;
  can_pay: boolean;
  first_card_paid_cents: number | null;
  /** 050 */
  pay_by: string | null;
}

/**
 * 013: the child page's fee, from the nine columns (contracts/api.md §2.1). `paid.amountCents` is the FIRST card payment's amount
 * (H2) and null when paid to the org; never the mark's note, method or admin.
 */
function childFee(r: MyRegistrationRow, cardsOffered: boolean): ChildRegistrationFee | null {
  if (r.fee_status === "none") return null;
  return {
    status: r.fee_status,
    amountCents: r.fee_cents,
    paid:
      r.paid_via === null || r.paid_on === null
        ? null
        : {
            via: r.paid_via,
            amountCents: r.paid_via === "card" ? r.first_card_paid_cents : null,
            on: r.paid_on,
          },
    refunded:
      r.refunded_cents === null || r.refunded_on === null
        ? null
        : {
            amountCents: r.refunded_cents,
            cardAmountCents: r.card_paid_cents ?? 0,
            on: r.refunded_on,
          },
    can: { pay: cardsOffered && r.can_pay },
    payBy: r.pay_by,
  };
}

interface TeamStaffEntry {
  firstName: string;
  lastName: string;
  roleLabel: string;
  rolePluralLabel: string;
  isHead: boolean | null;
}

/**
 * The database sends the staff in display order (role sort order, head first, then names); each role's label starts a
 * group in that order and the groups keep it (contracts/api.md `ChildTeam`). Titles come from role data only.
 */
function toChildTeam(
  name: string | null,
  staff: TeamStaffEntry[] | null,
): ChildRegistration["team"] {
  if (name === null) return null;
  const groups: ChildTeamStaffGroup[] = [];
  for (const p of staff ?? []) {
    let g = groups.find((x) => x.label === p.roleLabel);
    if (!g) {
      g = { label: p.roleLabel, pluralLabel: p.rolePluralLabel, people: [] };
      groups.push(g);
    }
    g.people.push({ firstName: p.firstName, lastName: p.lastName, isHead: p.isHead === true }); // null: a role without positions
  }
  return { name, staffGroups: groups };
}

export async function listChildRegistrations(
  tx: Tx,
  childId: string,
  cardsOffered: boolean,
): Promise<ChildRegistration[]> {
  await requireMyChild(tx, childId);
  const rows = await tx<MyRegistrationRow[]>`
    select registration_id, season_name, season_start_date::text as season_start_date, org_name, division_name,
           registered_by_name, registered_by_is_me, registered_at, org_today::text as org_today,
           team_name, team_staff,
           fee_status, fee_cents, paid_via, card_paid_cents, paid_on::text as paid_on, refunded_cents,
           refunded_on::text as refunded_on, can_pay, first_card_paid_cents, pay_by::text as pay_by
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
    team: toChildTeam(r.team_name, r.team_staff),
    fee: childFee(r, cardsOffered),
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

export async function seasonFacts(tx: Tx, orgId: string, seasonId: string): Promise<SeasonFacts> {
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

export async function seasonDivisions(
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
  age_on_as_of: number;
  grade: SchoolGrade;
  division_id: string | null;
  registered_at: Date;
  guardian_names: string[];
  team_id: string | null;
  team_name: string | null;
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
    select rr.registration_id, rr.child_first_name, rr.child_last_name,
           app.age_on(rr.date_of_birth, ${season.age_as_of}::date)::int as age_on_as_of, rr.grade::text as grade,
           rr.division_id, rr.registered_at, rr.guardian_names, sr.team_id, t.name as team_name
      from app.season_registration_rows(${orgId}::uuid, ${seasonId}::uuid) rr
      join app.season_registration sr on sr.id = rr.registration_id
      left join app.team t on t.id = sr.team_id`;
  const counts = await rosterCounts(tx, orgId, seasonId);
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
      outsideRange: isOutsideRange(division, r.grade, r.age_on_as_of),
      team: r.team_id === null ? null : { id: r.team_id, name: r.team_name as string },
    };
    if (division === null) needsDivision.push(row);
    else byDivision.set(division.id, [...(byDivision.get(division.id) ?? []), row]);
  }
  return {
    season: { id: season.id, name: season.name, ageAsOf: season.age_as_of },
    orgName: season.org_name,
    needsDivision,
    divisions: divisions.map((division) => ({
      division,
      rows: byDivision.get(division.id) ?? [],
      noTeamCount: counts?.divisionNoTeam.get(division.id) ?? 0,
    })),
    total: counts?.seasonTotal ?? 0,
    noTeamTotal: counts?.seasonNoTeam ?? 0,
  };
}

interface OneRow {
  registration_id: string;
  season_id: string;
  child_first_name: string;
  child_last_name: string;
  date_of_birth: string;
  age_on_as_of: number;
  grade: SchoolGrade;
  division_id: string | null;
  registered_by_name: string;
  registered_by_is_me: boolean;
  registered_at: Date;
  team_id: string | null;
  team_name: string | null;
  version: number;
  updated_at: Date;
  updated_by_name: string | null;
  updated_by_is_me: boolean;
}

interface GuardianRow {
  adult_id: string;
  first_name: string;
  last_name: string;
  phone_e164: string;
  email: string | null;
  is_registrant: boolean;
}

async function oneRow(tx: Tx, orgId: string, registrationId: string): Promise<OneRow | null> {
  const rows = await tx<OneRow[]>`
    select r.registration_id, r.season_id, r.child_first_name, r.child_last_name, r.date_of_birth::text as date_of_birth,
           app.age_on(r.date_of_birth, s.age_as_of)::int as age_on_as_of,
           r.grade::text as grade, r.division_id, r.registered_by_name, r.registered_by_is_me, r.registered_at, r.version,
           r.updated_at, r.updated_by_name, r.updated_by_is_me, sr.team_id, t.name as team_name
      from app.registration_for_org(${orgId}::uuid, ${registrationId}::uuid) r
      join app.season s on s.id = r.season_id
      join app.season_registration sr on sr.id = r.registration_id
      left join app.team t on t.id = sr.team_id`;
  return rows[0] ?? null;
}

/** What the caller may do to a registration in this org; the commands check again. */
export interface RegistrationPowers {
  manage: boolean;
  rosters: boolean;
  hideAddress: boolean;
  details: boolean;
}
export async function registrationPowers(tx: Tx, orgId: string): Promise<RegistrationPowers> {
  const held = await permissionsIn(tx, orgId);
  return {
    manage: held.includes("registrations.manage"),
    rosters: held.includes("rosters.manage"),
    hideAddress: held.includes("guardian_restrictions.manage"),
    details: held.includes("registration_details.read"),
  };
}

/** 047: the registration in the path is of that season, active or ended, else `410 gone`. */
export async function requireRegistrationInSeason(
  tx: Tx,
  orgId: string,
  seasonId: string,
  registrationId: string,
): Promise<void> {
  const rows = await tx<{ one: number }[]>`
    select 1 as one from app.season_registration
     where id = ${registrationId}::uuid and season_id = ${seasonId}::uuid and organization_id = ${orgId}::uuid`;
  if (rows.length === 0) throw ApiProblem.of("gone");
}

/**
 * One active registration of this season (FR-012): else `410 gone`. `may.manage` (registrations.manage) and
 * `may.rosters` (rosters.manage) fold into `can`. 047: `details` is null unless the database gives them.
 */
export async function getRegistrationDetail(
  tx: Tx,
  orgId: string,
  seasonId: string,
  registrationId: string,
  may: RegistrationPowers,
): Promise<RegistrationDetail> {
  const r = await oneRow(tx, orgId, registrationId);
  if (!r || r.season_id !== seasonId) throw ApiProblem.of("gone");
  const season = await seasonFacts(tx, orgId, seasonId);
  const divisions = await seasonDivisions(tx, orgId, seasonId);
  const guardians = await tx<GuardianRow[]>`
    select adult_id, first_name, last_name, phone_e164, email, is_registrant
      from app.registration_guardians_for_org(${orgId}::uuid, ${registrationId}::uuid)`;
  const details = await registrationDetails(tx, orgId, registrationId);
  const age = r.age_on_as_of;
  const division = divisions.find((d) => d.id === r.division_id) ?? null;
  const teamChoices =
    division === null ? [] : await teamChoicesOf(tx, orgId, seasonId, division.id);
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
      id: g.adult_id,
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
    team: r.team_id === null ? null : { id: r.team_id, name: r.team_name as string },
    teamChoices,
    can: {
      place: may.manage && !season.archived,
      remove: may.manage,
      setTeam: may.rosters && !season.archived && division !== null,
      openPrivate: details !== null,
      // Only where the page can also show it and lift it.
      hideAddress: may.hideAddress && details !== null,
      seeWaivers: may.details,
    },
    details,
  };
}

/** The division's active teams, natural order, with their player counts (from `season_roster_counts` only). */
async function teamChoicesOf(
  tx: Tx,
  orgId: string,
  seasonId: string,
  divisionId: string,
): Promise<{ id: string; name: string; playerCount: number }[]> {
  const teams = await tx<{ id: string; name: string }[]>`
    select t.id, t.name from app.team t
     where t.season_id = ${seasonId}::uuid and t.organization_id = ${orgId}::uuid
       and t.division_id = ${divisionId}::uuid and t.archived_at is null`;
  const counts = await rosterCounts(tx, orgId, seasonId);
  return teams
    .sort(compareTeamNames)
    .map((t) => ({ id: t.id, name: t.name, playerCount: counts?.team.get(t.id) ?? 0 }));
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
  overLimit: boolean,
): Promise<void> {
  await tx`select app.place_registration(${orgId}::uuid, ${registrationId}::uuid, ${expectedVersion}::int,
                                         ${divisionId}::uuid, ${overLimit}::boolean)`;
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

export async function setRegistrationTeam(
  tx: Tx,
  orgId: string,
  seasonId: string,
  registrationId: string,
  expectedVersion: number,
  teamId: string | null,
): Promise<number> {
  const r = await oneRow(tx, orgId, registrationId);
  if (r && r.season_id !== seasonId) throw ApiProblem.of("gone");
  const rows = await tx<{ version: number }[]>`
    select app.set_registration_team(${orgId}::uuid, ${registrationId}::uuid, ${expectedVersion}::int,
                                     ${teamId}::uuid) as version`;
  return (rows[0] as { version: number }).version;
}
