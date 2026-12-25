/**
 * 058: the tick on create account, kept in memory only until profile setup saves it (never on disk, in a route or in a log).
 * Held with the address it was made for, like `accountDraft`. Forgotten when it is saved, when the session ends
 * (`auth/session.tsx`) and when a code is asked for from the sign-in screen.
 */
let accepted: { email: string; version: string } | null = null;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function setTermsAccepted(email: string, version: string): void {
  accepted = { email, version };
}

/** The version ticked for `email`, or null when there is none or it was ticked for another address. */
export function termsAcceptedFor(email: string | null): string | null {
  if (!accepted || !email || !same(accepted.email, email)) return null;
  return accepted.version;
}

export function clearTermsAccepted(): void {
  accepted = null;
}
