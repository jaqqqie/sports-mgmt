import type { FamilyEventsResponse, NeedsYouResponse } from "@sm/contracts";
import type { Tx } from "../pool.js";
import { decodeCursor, encodeCursor, MICROS_FORMAT } from "./cursor.js";
import { type EventRow, toEvent } from "./schedules.js";

/**
 * 015 (FR-007, research R4): the caller's family events, one call to `app.my_family_events`. The function returns
 * `limit + 1` rows; the extra one only says there is another page, and the cursor is the last row kept.
 */
interface FamilyRow extends EventRow {
  team_name: string;
  org_today: string;
  children: { id: string; name: string }[];
  at_key: string;
  starts_at_iso: string;
  ends_at_iso: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function familyEvents(
  tx: Tx,
  q: { cursor?: string | undefined; limit: number },
): Promise<FamilyEventsResponse> {
  const after = decodeCursor(q.cursor, UUID);
  const rows = await tx<FamilyRow[]>`
    select f.id, f.version::int as version, f.team_id, f.kind::text as kind,
           f.event_date::text as event_date, to_char(f.start_time, 'HH24:MI') as start_time,
           to_char(f.end_time, 'HH24:MI') as end_time, to_char(f.arrive_time, 'HH24:MI') as arrive_time,
           f.location, f.opponent, f.home_away::text as home_away, f.notes,
           f.cancel_reason::text as cancel_reason, f.cancel_reason_text, f.changed_was, f.ended,
           f.team_name, f.org_today::text as org_today, f.children,
           to_char(f.starts_at at time zone 'UTC', ${MICROS_FORMAT}::text) as at_key,
           to_char(f.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as starts_at_iso,
           -- 017 plan D8: the end instant from the start and the wall-clock length (end > start is a table constraint)
           to_char((f.starts_at + (f.end_time - f.start_time)) at time zone 'UTC',
                   'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as ends_at_iso
      from app.my_family_events(${after?.t ?? null}::text::timestamptz, ${after?.id ?? null}::uuid,
                                ${q.limit}::int) f
     order by f.starts_at, f.id`;
  const kept = rows.slice(0, q.limit);
  const last = kept[kept.length - 1];
  return {
    items: kept.map((r) => ({
      ...toEvent(r),
      team: { id: r.team_id, name: r.team_name },
      orgToday: r.org_today,
      children: r.children,
      startsAt: r.starts_at_iso,
      endsAt: r.ends_at_iso,
    })),
    nextCursor:
      rows.length > q.limit && last ? encodeCursor({ t: last.at_key, id: last.id }) : null,
  };
}

/**
 * 016 (FR-002, contracts/api.md `GET /v1/family/needs-you`): 050's running place offers first, then the open sign-ups of the orgs my children play with, in the function's order (025: no
 * acceptances wait for confirmation any more). No table read under RLS.
 */
export async function needsYou(tx: Tx): Promise<NeedsYouResponse> {
  const signUps = await tx<
    {
      season_id: string;
      season_name: string;
      org_name: string;
      close_date: string | null;
      code: string;
      children: { id: string; name: string }[];
    }[]
  >`
    select u.season_id, u.season_name, u.org_name, u.close_date::text as close_date, u.code, u.children
      from app.my_open_sign_ups() u
     order by u.close_date nulls last, u.season_name, u.season_id`;
  const offers = await tx<
    {
      entry_id: string;
      child_id: string;
      child_name: string;
      season_id: string;
      season_name: string;
      org_name: string;
      division_name: string;
      offer_last_day: string;
      code: string;
    }[]
  >`
    select o.entry_id, o.child_id, o.child_name, o.season_id, o.season_name, o.org_name, o.division_name,
           o.offer_last_day::text as offer_last_day, o.code
      from app.my_place_offers() o
     order by o.offer_last_day, o.child_name, o.entry_id`;
  return {
    items: [
      ...offers.map((r) => ({
        kind: "place_offer" as const,
        entryId: r.entry_id,
        child: { id: r.child_id, name: r.child_name },
        seasonId: r.season_id,
        seasonName: r.season_name,
        orgName: r.org_name,
        divisionName: r.division_name,
        offerUntil: r.offer_last_day,
        code: r.code,
      })),
      ...signUps.map((r) => ({
        kind: "season_sign_up" as const,
        seasonId: r.season_id,
        seasonName: r.season_name,
        orgName: r.org_name,
        closeDate: r.close_date,
        code: r.code,
        children: r.children,
      })),
    ],
  };
}
