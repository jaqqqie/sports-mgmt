/**
 * Times of day, not instants (ADR 0013 amendment, research R8). The picker speaks JS `Date`s; our values are `HH:MM` strings.
 * Both directions go through a fixed UTC day and the picker is told `timeZoneName="UTC"`, so a phone in any zone shows, and hands
 * back, the same wall-clock time.
 */

/** `HH:MM` as a `Date` at that time on 2000-01-01 UTC. */
export function timeToUtcDate(hhmm: string): Date {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(2000, 0, 1, h ?? 0, m ?? 0));
}

/** The UTC hours and minutes of a `Date` as `HH:MM`. */
export function utcDateToTime(date: Date): string {
  const h = String(date.getUTCHours()).padStart(2, "0");
  const m = String(date.getUTCMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}
