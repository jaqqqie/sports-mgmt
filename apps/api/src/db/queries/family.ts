import type { FamilyEventsResponse } from "@sm/contracts";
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
           to_char(f.starts_at at time zone 'UTC', ${MICROS_FORMAT}::text) as at_key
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
    })),
    nextCursor:
      rows.length > q.limit && last ? encodeCursor({ t: last.at_key, id: last.id }) : null,
  };
}
