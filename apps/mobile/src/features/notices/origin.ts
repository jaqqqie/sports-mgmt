/**
 * Where a page in another tab was opened from, kept in memory only. Opening a notice in Activity, or a Needs you item on Home (016),
 * pushes into the Family tab; Back should then return to where it was opened (that stack and its scroll are kept), not to Family.
 * The key is the child id, or a registration link code for the sign-up page (a 22-character code never equals a uuid).
 * `consumeOrigin` reads and clears the mark, so a later visit to the same page behaves normally.
 */
export type Origin = "activity" | "home";

const marks = new Map<string, Origin>();

export function markOpenedFrom(key: string, origin: Origin): void {
  marks.set(key, origin);
}

export function markOpenedFromActivity(key: string): void {
  markOpenedFrom(key, "activity");
}

/** Reads the mark without clearing it (a sheet that must hand its origin to the sheet that replaces it). */
export function peekOrigin(key: string): Origin | null {
  return marks.get(key) ?? null;
}

export function consumeOrigin(key: string): Origin | null {
  const origin = marks.get(key) ?? null;
  marks.delete(key);
  return origin;
}
