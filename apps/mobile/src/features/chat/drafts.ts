/**
 * Unsent composer text, kept in memory per adult and room (plan "Shared interfaces"; spec "Leaving controls"): across tabs and
 * screens, not across an app kill, and cleared on sign-out (`clearDrafts`, called by `auth/session.ts`). Keyed `adultId:teamId`, so
 * a second adult on this phone never sees another's draft.
 */
const drafts = new Map<string, string>();

const keyOf = (adultId: string, teamId: string) => `${adultId}:${teamId}`;

export function getDraft(adultId: string, teamId: string): string {
  return drafts.get(keyOf(adultId, teamId)) ?? "";
}

export function setDraft(adultId: string, teamId: string, text: string): void {
  if (text === "") drafts.delete(keyOf(adultId, teamId));
  else drafts.set(keyOf(adultId, teamId), text);
}

export function clearDrafts(): void {
  drafts.clear();
}
