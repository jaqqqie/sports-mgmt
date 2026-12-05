import {
  deleteSecure,
  ensureFreshInstall,
  getSecure,
  SECURE_KEYS,
  setSecure,
} from "./secure-storage";

/**
 * An invite token (or, for `registration`, a season's registration code, 009) kept across the sign-in detour (contracts/links.md "App behaviour on an incoming
 * link", 2): the link is opened while signed out, the user fetches the email code (the app may be
 * killed meanwhile), and after sign-in and profile setup the accept screen opens for it.
 * Stored in SecureStore (key `pendingInvite`) as `{ token, savedAt }`; expires after one hour; cleared
 * once the accept screen has loaded.
 */
export const PENDING_INVITE_TTL_MS = 60 * 60 * 1000;

export type InviteKind = "guardian" | "admin" | "registration";
type Stored = { kind?: InviteKind; token: string; savedAt: number };
export type PendingInvite = { kind: InviteKind; token: string };

export async function savePendingInvite(
  token: string,
  now: number = Date.now(),
  kind: InviteKind = "guardian",
): Promise<void> {
  // A link that opens a freshly installed app arrives before the first-launch keychain wipe has finished:
  // wait for it, or the wipe deletes the token just saved (found by the e2e run, T035).
  await ensureFreshInstall();
  const value: Stored = { kind, token, savedAt: now };
  await setSecure(SECURE_KEYS.pendingInvite, JSON.stringify(value));
}

/**
 * The saved invite (kind and token), or null when none, malformed, or older than an hour (an expired one is
 * deleted). A value without `kind`, written by a 001 build, is a guardian invite.
 */
export async function loadPendingInviteEntry(
  now: number = Date.now(),
): Promise<PendingInvite | null> {
  await ensureFreshInstall();
  const raw = await getSecure(SECURE_KEYS.pendingInvite);
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<Stored>;
    if (
      typeof parsed.token === "string" &&
      typeof parsed.savedAt === "number" &&
      now >= parsed.savedAt &&
      now - parsed.savedAt <= PENDING_INVITE_TTL_MS
    ) {
      const kind: InviteKind =
        parsed.kind === "admin" || parsed.kind === "registration" ? parsed.kind : "guardian";
      return { kind, token: parsed.token };
    }
  } catch {
    // fall through: treat as absent
  }
  await deleteSecure(SECURE_KEYS.pendingInvite);
  return null;
}

/** The saved guardian-invite token, or null (an admin invite is not returned here). */
export async function loadPendingInvite(now: number = Date.now()): Promise<string | null> {
  const entry = await loadPendingInviteEntry(now);
  return entry?.kind === "guardian" ? entry.token : null;
}

export async function clearPendingInvite(): Promise<void> {
  await deleteSecure(SECURE_KEYS.pendingInvite);
}

/** The route that shows the admin invitation for `token` (links.md: `/admin-invite/accept?t=`). */
export function acceptAdminInviteHref(token: string): {
  pathname: "/admin-invite/accept";
  params: { t: string };
} {
  return { pathname: "/admin-invite/accept", params: { t: token } };
}

/** The route that shows the invitation for `token` (links.md: `/invite/accept?t=`). */
export function acceptInviteHref(token: string): {
  pathname: "/invite/accept";
  params: { t: string };
} {
  return { pathname: "/invite/accept", params: { t: token } };
}

/** The route that shows a season's registration link page for `code` (links: `/r#c=` becomes `/kids/sign-up?c=`). */
export function signUpHref(code: string): {
  pathname: "/(tabs)/kids/sign-up";
  params: { c: string };
} {
  return { pathname: "/(tabs)/kids/sign-up", params: { c: code } };
}
