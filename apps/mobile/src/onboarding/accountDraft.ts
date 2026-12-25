/**
 * 055: the name and phone typed on create account, kept in memory only until profile setup saves them (never on disk, in a
 * route or in a log). Held with the address they were typed for: profile setup asks with the signed-in address, so a sign-in
 * with another address starts empty. Forgotten when the profile is saved, when the session ends (`auth/session.tsx`) and when a
 * code is asked for from the sign-in screen.
 */
export type AccountDraft = { firstName: string; lastName: string; phone: string };

let draft: (AccountDraft & { email: string }) | null = null;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function setAccountDraft(email: string, values: AccountDraft): void {
  draft = { email, ...values };
}

/** The draft typed for `email`, or null when there is none or it was typed for another address. */
export function accountDraftFor(email: string | null): AccountDraft | null {
  if (!draft || !email || !same(draft.email, email)) return null;
  return { firstName: draft.firstName, lastName: draft.lastName, phone: draft.phone };
}

export function clearAccountDraft(): void {
  draft = null;
}
