import type {
  ChildWaitlistEntry,
  DivisionBasis,
  JoinWaitlistRequest,
  OfferPlacesRequest,
  SchoolGrade,
  SeasonWaitlist,
  SetWaitlistSettingRequest,
  WaitlistRow,
} from "@sm/contracts";
import { compareDivisions, isOutsideRange } from "@sm/domain";
import { ApiProblem } from "../../middleware/errors.js";
import type { Tx } from "../pool.js";
import { permissionsIn } from "./authz.js";

/**
 * Places and the waitlist (050, ADR 0032). Every write is an `app.*` command and every read of the line an `app.*`
 * function: nothing reads the entry table. The rules (who holds a place, the order of the line) are the database's.
 */

// ---------------------------------------------------------------------------------------------------------------
// Family side
// ---------------------------------------------------------------------------------------------------------------

export async function joinWaitlist(
  tx: Tx,
  input: JoinWaitlistRequest,
): Promise<{ entryId: string; replayed: boolean }> {
  const rows = await tx<{ entry_id: string; replayed: boolean }[]>`
    select entry_id, replayed from app.join_waitlist(
      ${input.id}::uuid, ${input.code}, ${input.childId}::uuid, ${input.grade}::app.school_grade,
      ${input.divisionId}::uuid, ${input.sharingWordingVersion})`;
  const r = rows[0] as { entry_id: string; replayed: boolean };
  return { entryId: r.entry_id, replayed: r.replayed === true };
}

/** The entry must be this child's (ended ones included: the command says `410 gone`); else 404. */
export async function requireChildsEntry(tx: Tx, childId: string, entryId: string): Promise<void> {
  const rows = await tx<{ one: number }[]>`
    select 1 as one from audit.entry
     where child_id = ${childId}::uuid and action = 'registration.waitlist_joined'
       and after ->> 'entryId' = ${entryId}`;
  if (rows.length === 0) throw ApiProblem.of("not_found");
}

export async function leaveWaitlist(tx: Tx, entryId: string): Promise<void> {
  await tx`select app.leave_waitlist(${entryId}::uuid)`;
}

export async function myWaitlist(tx: Tx, childId: string): Promise<ChildWaitlistEntry[]> {
  const rows = await tx<
    {
      entry_id: string;
      season_name: string;
      org_name: string;
      division_name: string;
      joined_at: Date;
      joined_by_name: string;
      joined_by_is_me: boolean;
      position: number | null;
      offer_last_day: string | null;
      code: string;
    }[]
  >`
    select entry_id, season_name, org_name, division_name, joined_at, joined_by_name, joined_by_is_me,
           "position", offer_last_day::text as offer_last_day, code
      from app.my_waitlist(${childId}::uuid)`;
  return rows.map((r) => ({
    entryId: r.entry_id,
    seasonName: r.season_name,
    orgName: r.org_name,
    divisionName: r.division_name,
    joinedAt: r.joined_at.toISOString(),
    joinedBy: { name: r.joined_by_name, isMe: r.joined_by_is_me },
    position: r.position,
    offerUntil: r.offer_last_day,
    code: r.code,
  }));
}

// ---------------------------------------------------------------------------------------------------------------
// Club side
// ---------------------------------------------------------------------------------------------------------------

export interface Places {
  placeLimit: number | null;
  held: number;
  waiting: number;
}

/** Per division; empty without `registrations.read`. */
export async function seasonPlaces(
  tx: Tx,
  orgId: string,
  seasonId: string,
): Promise<Map<string, Places>> {
  const rows = await tx<
    { division_id: string; place_limit: number | null; held: number; waiting: number }[]
  >`select division_id, place_limit, held, waiting from app.season_places(${orgId}::uuid, ${seasonId}::uuid)`;
  return new Map(
    rows.map((r) => [
      r.division_id,
      { placeLimit: r.place_limit, held: r.held, waiting: r.waiting },
    ]),
  );
}

interface LineRow {
  entry_id: string;
  version: number;
  division_id: string;
  child_first_name: string;
  child_last_name: string;
  grade: SchoolGrade;
  age_on_as_of: number;
  joined_at: Date;
  joined_by_name: string;
  offer_last_day: string | null;
  offer_ran_out: boolean;
  position: number | null;
}

interface LineDivision {
  id: string;
  name: string;
  basis: DivisionBasis;
  rangeFrom: number;
  rangeTo: number;
}

const lineRows = (tx: Tx, orgId: string, seasonId: string) => tx<LineRow[]>`
  select entry_id, version, division_id, child_first_name, child_last_name, grade::text as grade, age_on_as_of,
         joined_at, joined_by_name, offer_last_day::text as offer_last_day, offer_ran_out, "position"
    from app.season_waitlist_rows(${orgId}::uuid, ${seasonId}::uuid)`;

/** The season's line by division, only those with someone in them. */
export async function seasonWaitlist(
  tx: Tx,
  orgId: string,
  seasonId: string,
): Promise<SeasonWaitlist> {
  const rows = await lineRows(tx, orgId, seasonId);
  const places = await seasonPlaces(tx, orgId, seasonId);
  const divisions = await tx<LineDivision[]>`
    select d.id, d.name, d.basis::text as basis, d.range_from::int as "rangeFrom", d.range_to::int as "rangeTo"
      from app.division d
     where d.season_id = ${seasonId}::uuid and d.organization_id = ${orgId}::uuid`;
  const over = await tx<{ over: boolean }[]>`
    select (s.archived_at is not null or app.org_today(s.organization_id) > s.end_date) as over
      from app.season s where s.id = ${seasonId}::uuid and s.organization_id = ${orgId}::uuid`;
  const mayOffer =
    over[0]?.over === false && (await permissionsIn(tx, orgId)).includes("registrations.manage");
  return {
    divisions: [...divisions].sort(compareDivisions).flatMap((d) => {
      const mine = rows.filter((r) => r.division_id === d.id);
      if (mine.length === 0) return [];
      const p = places.get(d.id);
      const limit = p?.placeLimit ?? null;
      const held = p?.held ?? 0;
      return [
        {
          id: d.id,
          name: d.name,
          placeLimit: limit,
          held,
          free: limit === null ? null : Math.max(0, limit - held),
          rows: mine.map(
            (r): WaitlistRow => ({
              id: r.entry_id,
              version: r.version,
              child: { firstName: r.child_first_name, lastName: r.child_last_name },
              grade: r.grade,
              ageOnAsOf: r.age_on_as_of,
              outsideRange: isOutsideRange(d, r.grade, r.age_on_as_of),
              joinedAt: r.joined_at.toISOString(),
              joinedBy: r.joined_by_name,
              position: r.position,
              offerUntil: r.offer_last_day,
              offerRanOut: r.offer_ran_out,
            }),
          ),
        },
      ];
    }),
    can: { offer: mayOffer },
  };
}

/** The entry in the path is live and of this season, else `410 gone`. */
export async function requireEntryInSeason(
  tx: Tx,
  orgId: string,
  seasonId: string,
  entryId: string,
): Promise<void> {
  const rows = await lineRows(tx, orgId, seasonId);
  if (!rows.some((r) => r.entry_id === entryId)) throw ApiProblem.of("gone");
}

export async function offerPlaces(
  tx: Tx,
  orgId: string,
  seasonId: string,
  input: OfferPlacesRequest,
): Promise<void> {
  const entries = input.entries.map((e) => ({ id: e.id, version: e.expectedVersion }));
  await tx`select app.offer_places(${orgId}::uuid, ${seasonId}::uuid, ${JSON.stringify(entries)}::text::jsonb,
                                   ${input.overLimit}::boolean)`;
}

export async function takeBackOffer(
  tx: Tx,
  orgId: string,
  entryId: string,
  expectedVersion: number,
): Promise<void> {
  await tx`select app.take_back_offer(${orgId}::uuid, ${entryId}::uuid, ${expectedVersion}::int)`;
}

export async function removeFromWaitlist(
  tx: Tx,
  orgId: string,
  entryId: string,
  expectedVersion: number,
): Promise<void> {
  await tx`select app.remove_from_waitlist(${orgId}::uuid, ${entryId}::uuid, ${expectedVersion}::int)`;
}

export async function setSeasonWaitlist(
  tx: Tx,
  orgId: string,
  seasonId: string,
  input: SetWaitlistSettingRequest,
): Promise<void> {
  await tx`select app.set_season_waitlist(${orgId}::uuid, ${seasonId}::uuid, ${input.expectedVersion}::int,
                                          ${input.on}::boolean, ${input.afterClose}::boolean, ${input.offerDays}::int)`;
}
