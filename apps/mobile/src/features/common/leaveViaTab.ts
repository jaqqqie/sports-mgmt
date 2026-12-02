/**
 * "The Admin tab tap counts as leaving" (spec, Navigation and focus contract): tapping the Admin tab while a form
 * is open pops the stack to its root, and the discard guard must not ask first. The tab's `tabPress` listener
 * marks it; the guard's handler reads it.
 *
 * The mark is short-lived by design: react-navigation runs the pop synchronously after `tabPress`, so a mark
 * older than `LEAVE_WINDOW_MS` belongs to a tap that removed nothing (tapping Admin from another tab, or on its
 * root) and must not let a later, unrelated Back skip the dialog. `useDiscardGuard` also clears it when a guard
 * mounts or unmounts.
 */
const LEAVE_WINDOW_MS = 1000;

let markedAt: number | null = null;

export function markLeavingViaTab(): void {
  markedAt = Date.now();
}

export function isLeavingViaTab(): boolean {
  return markedAt !== null && Date.now() - markedAt <= LEAVE_WINDOW_MS;
}

export function clearLeavingViaTab(): void {
  markedAt = null;
}
