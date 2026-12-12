/**
 * 015 (specs/015-home-tabs T004): `GET /v1/family/events` of the fake API (contracts/api.md "GET /v1/family/events"), installed in
 * `createFakeApi` like the other areas, so failure injection (`api.fail`), `setOffline` and the request log work as for every route.
 *
 * World: `FakeWorld.family = { events, pageSize }`, the events of the caller's children's teams as the service would hold them.
 * Absent: `{ items: [], nextCursor: null }` (no children, or none on a team). The handler does what the server does and no more:
 *  - leaves out every event that has ended (`ended: true`: "events that haven't ended");
 *  - orders by start (`date`, `startTime`, then id), the order of `(starts_at, id)`;
 *  - pages by a keyset on that pair: the cursor is opaque, the next page starts strictly after the last row sent, so a page never
 *    repeats or loses an event (two events at one start included);
 *  - `limit` 1 to 100 (default 50), further capped by `pageSize` (a test's way to get several pages from a short list);
 *  - a bad cursor or limit answers 400 `validation_failed`.
 * Fixtures are in `schedules-support.ts` ("015 family world").
 */

import { fail, ok, type RouteTable } from "./engine";
import type { SchEvent } from "./schedules";

export interface FamilyChildRef {
  id: string;
  name: string;
}
/** One `FamilyEvent` of the contract: a `ScheduleEvent` plus the team, its org's today and the caller's children on the team. */
export interface FamilyEventRow extends SchEvent {
  team: { id: string; name: string };
  orgToday: string;
  children: FamilyChildRef[];
}
export interface FamilyWorld {
  events: FamilyEventRow[];
  /** 016: the items of `GET /v1/family/needs-you` in the service's order (`needs-you.ts`). Absent: none. */
  needsYou?: import("./needs-you").NeedsYouFakeItem[];
  /** Largest page this fake sends whatever `limit` asks (default: none). */
  pageSize?: number;
}

const enc = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const dec = (s: string) => atob(s.replace(/-/g, "+").replace(/_/g, "/"));
const keyOf = (e: SchEvent) => `${e.date}T${e.startTime}|${e.id}`;
const cursorFor = (e: SchEvent) => enc(`v1:${keyOf(e)}`);
const cursorKey = (c: string): string | null => {
  try {
    const raw = dec(c);
    return raw.startsWith("v1:") ? raw.slice(3) : null;
  } catch {
    return null;
  }
};

/** The nth Sunday of a month (UTC date arithmetic only). */
const nthSunday = (y: number, m: number, n: number): number => {
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return 1 + ((7 - first) % 7) + (n - 1) * 7;
};
/** America/Chicago's offset on a date (US rule: daylight time from the 2nd Sunday of March to the 1st Sunday of November). */
function chicagoOffset(date: string): string {
  const [y = 1970, m = 1, d = 1] = date.split("-").map(Number);
  const md = m * 100 + d;
  const dst = md >= 300 + nthSunday(y, 3, 2) && md < 1100 + nthSunday(y, 11, 1);
  return dst ? "-05:00" : "-06:00";
}
/** 017 (FR-008): the instants the service computes from the org's wall times (every org is America/Chicago, ADR 0013). */
const instant = (date: string, time: string): string =>
  new Date(`${date}T${time}:00${chicagoOffset(date)}`).toISOString();
const withInstants = (e: FamilyEventRow) => ({
  ...e,
  startsAt: instant(e.date, e.startTime),
  endsAt: instant(e.date, e.endTime),
});

export function installFamilyEvents(t: RouteTable): void {
  t.route("GET", "/v1/family/events", ({ world, query }) => {
    const limitText = query.get("limit");
    const limit = limitText === null ? 50 : Number(limitText);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) return fail(400, "validation_failed");
    const cursor = query.get("cursor");
    const after = cursor === null ? null : cursorKey(cursor);
    if (cursor !== null && after === null) return fail(400, "validation_failed");

    const size = Math.min(limit, world.family?.pageSize ?? limit);
    const live = (world.family?.events ?? [])
      .filter((e) => !e.ended)
      .sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : 0));
    const rest = after === null ? live : live.filter((e) => keyOf(e) > after);
    const page = rest.slice(0, size);
    const last = page.at(-1);
    return ok({
      items: page.map(withInstants),
      nextCursor: rest.length > size && last ? cursorFor(last) : null,
    });
  });
}
