/**
 * Calendar days, not instants (ADR 0013, research R8). The picker speaks JS `Date`s; our values are
 * `YYYY-MM-DD` strings. Both directions go through UTC midnight, and the picker is told `timeZoneName="UTC"`,
 * so a phone in any zone shows, and hands back, the same calendar day.
 */

/** `YYYY-MM-DD` as a `Date` at 00:00 UTC. */
export function isoToUtcDate(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

/** The UTC calendar day of a `Date` as `YYYY-MM-DD`. */
export function utcDateToIso(date: Date): string {
  const y = String(date.getUTCFullYear()).padStart(4, "0");
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Today's calendar day on the phone's UTC clock, for where an unset field's calendar opens by default. */
export function todayIso(now: number = Date.now()): string {
  return utcDateToIso(new Date(now));
}
