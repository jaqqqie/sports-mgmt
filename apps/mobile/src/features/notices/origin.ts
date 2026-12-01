/**
 * Where a child screen was opened from, kept in memory only. Opening a notice in Activity pushes into
 * the Kids tab; Back should then return to Activity (its stack and scroll are kept), not to Kids.
 * `consumeOrigin` reads and clears the mark, so a later visit to the same child behaves normally.
 */
const fromActivity = new Set<string>();

export function markOpenedFromActivity(childId: string): void {
  fromActivity.add(childId);
}

export function consumeOrigin(childId: string): "activity" | null {
  return fromActivity.delete(childId) ? "activity" : null;
}
