/**
 * 057: the answer to the alerts switch on create account, kept in memory only until first sign-in reaches the notifications
 * question (never on disk, in a route or in a log). It is a preference, not consent: `false` means "don't ask me now", so the
 * question is skipped and nothing is recorded; `true` or no answer shows the question, where a yes or a no is recorded with
 * the wording shown (Principle VII, ADR 0009). Held with the address it was typed for, like `accountDraft`. Forgotten when it
 * is used, when the session ends (`auth/session.tsx`) and when a code is asked for from the sign-in screen.
 */
let choice: { email: string; wanted: boolean } | null = null;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function setAlertsChoice(email: string, wanted: boolean): void {
  choice = { email, wanted };
}

/** The choice typed for `email`, or null when there is none or it was typed for another address. */
export function alertsChoiceFor(email: string | null): boolean | null {
  if (!choice || !email || !same(choice.email, email)) return null;
  return choice.wanted;
}

export function clearAlertsChoice(): void {
  choice = null;
}
