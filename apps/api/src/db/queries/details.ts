import type {
  ChildDetails,
  HideAddressRequest,
  PrivateDetails,
  RegistrationDetails,
  SaveChildDetailsRequest,
  SeasonQuestions,
  SetSeasonQuestionsRequest,
} from "@sm/contracts";
import { ApiProblem } from "../../middleware/errors.js";
import type { Tx } from "../pool.js";
import { toChange } from "./clubs.js";

/**
 * A season's questions, a child's details and hidden addresses (047, ADR 0029). The database decides what each caller may
 * see; nothing here filters. Values go in as bound parameters and are never logged.
 */

/**
 * Before a statement that carries health notes or addresses: the database logs a statement of 10 s or more with its values
 * (auto_explain), so one waiting on a lock is stopped before that.
 */
export async function privateStatement(tx: Tx): Promise<void> {
  await tx`select set_config('statement_timeout', '8s', true)`;
}

export async function seasonQuestions(
  tx: Tx,
  orgId: string,
  seasonId: string,
): Promise<SeasonQuestions> {
  const rows = await tx<SeasonQuestions[]>`
    select s.name as "seasonName", s.sport::text as sport, q.version, q.items::text[] as items
      from app.season_questions_for_org(${orgId}::uuid, ${seasonId}::uuid) q
      join app.season s on s.id = ${seasonId}::uuid`;
  const r = rows[0];
  if (!r) throw ApiProblem.of("gone");
  return { seasonName: r.seasonName, sport: r.sport, version: r.version, items: r.items };
}

export async function setSeasonQuestions(
  tx: Tx,
  orgId: string,
  seasonId: string,
  body: SetSeasonQuestionsRequest,
): Promise<void> {
  await tx`select app.set_season_questions(${orgId}::uuid, ${seasonId}::uuid, ${body.expectedVersion}::int,
                                           ${body.items}::text[])`;
}

/** Who last changed them, for the 409. Nobody is named to a caller who can't read the club's activity. */
export async function lastQuestionsChange(tx: Tx, orgId: string, seasonId: string) {
  const rows = await tx<{ name: string | null; is_me: boolean; at: Date }[]>`
    select e.actor_display_name as name, coalesce(e.actor_adult_id = authz.current_adult_id(), false) as is_me,
           e.occurred_at as at
      from audit.entry e
     where e.action = 'season.questions_changed' and e.season_id = ${seasonId}::uuid
       and e.organization_ids @> array[${orgId}::uuid]
     order by e.id desc limit 1`;
  return toChange(rows[0]);
}

/** A child that is not mine (or not active) is the same 404 as `GET /v1/children/{childId}`. */
export async function childDetails(tx: Tx, childId: string): Promise<ChildDetails> {
  const rows = await tx<{ d: ChildDetails | null }[]>`
    select app.my_child_details(${childId}::uuid) as d`;
  const d = rows[0]?.d;
  if (!d) throw ApiProblem.of("not_found");
  return d;
}

export async function saveChildDetails(
  tx: Tx,
  childId: string,
  items: SaveChildDetailsRequest["items"],
): Promise<void> {
  await privateStatement(tx);
  await tx`select app.save_child_details(${childId}::uuid, ${JSON.stringify(items)}::text::jsonb)`;
}

/** Null: nothing shared, not allowed, or 30 days past the season's end. */
export async function registrationDetails(
  tx: Tx,
  orgId: string,
  registrationId: string,
): Promise<RegistrationDetails | null> {
  const rows = await tx<{ d: RegistrationDetails | null }[]>`
    select app.registration_details_for_org(${orgId}::uuid, ${registrationId}::uuid) as d`;
  return rows[0]?.d ?? null;
}

/** Writes one activity entry, then returns the private items. */
export async function openPrivateDetails(
  tx: Tx,
  orgId: string,
  registrationId: string,
): Promise<PrivateDetails> {
  const rows = await tx<{ d: PrivateDetails }[]>`
    select app.open_private_details(${orgId}::uuid, ${registrationId}::uuid) as d`;
  return (rows[0] as { d: PrivateDetails }).d;
}

export async function hideAddress(
  tx: Tx,
  ids: { orgId: string; registrationId: string; guardianId: string },
  body: HideAddressRequest,
): Promise<void> {
  await tx`select app.hide_address(${ids.orgId}::uuid, ${ids.registrationId}::uuid, ${ids.guardianId}::uuid,
                                   ${body.orderDate}::date, ${body.holdsOrder}, ${body.school})`;
}

export async function showAddress(
  tx: Tx,
  ids: { orgId: string; registrationId: string; guardianId: string },
): Promise<void> {
  await tx`select app.show_address(${ids.orgId}::uuid, ${ids.registrationId}::uuid, ${ids.guardianId}::uuid)`;
}
