import type { Session } from "@supabase/supabase-js";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { clearDrafts } from "@/features/chat/drafts";
import { getSecure, SECURE_KEYS, setSecure } from "./secure-storage";
import { getAuth } from "./supabase";

export type SessionState =
  | { status: "loading"; session: null }
  | { status: "signedOut"; session: null }
  | { status: "signedIn"; session: Session };

const SessionContext = createContext<SessionState>({ status: "loading", session: null });

/** Tracks the Supabase session. `loading` until storage has been read once. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: "loading", session: null });
  useEffect(() => {
    const auth = getAuth();
    let alive = true;
    const apply = (session: Session | null) => {
      if (!alive) return;
      setState(session ? { status: "signedIn", session } : { status: "signedOut", session: null });
    };
    void auth.getSession().then(({ data }) => apply(data.session));
    const { data } = auth.onAuthStateChange((_event, session) => apply(session));
    return () => {
      alive = false;
      data.subscription.unsubscribe();
    };
  }, []);
  const value = useMemo(() => state, [state]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export const useSession = (): SessionState => useContext(SessionContext);

export async function getAccessToken(): Promise<string | null> {
  const { data } = await getAuth().getSession();
  return data.session?.access_token ?? null;
}

/** One refresh attempt after a 401. Null when there is nothing to refresh or it failed. */
export async function refreshAccessToken(): Promise<string | null> {
  const { data, error } = await getAuth().refreshSession();
  return error ? null : (data.session?.access_token ?? null);
}

/** The signed-in adult's id (the auth user id) from the stored session, or null when signed out. */
export async function currentAdultId(): Promise<string | null> {
  const { data } = await getAuth().getSession();
  return data.session?.user.id ?? null;
}

export type SignOutScope = "local" | "global";

/**
 * Sign out (plan "Session lifetime"). `before` runs first and may fail without blocking a local
 * sign-out: this phone's push registration is removed (local) or all of them are (global).
 * A global sign-out that cannot reach the server throws, so the caller can say "No connection".
 */
export async function signOut(scope: SignOutScope, before?: () => Promise<void>): Promise<void> {
  if (before) {
    try {
      await before();
    } catch (error) {
      if (scope === "global") throw error;
    }
  }
  const { error } = await getAuth().signOut({ scope });
  if (error && scope === "global") throw error;
  clearDrafts();
}

/** Called by the API client after a 401 that a refresh did not fix: local sign-out, back to sign-in. */
export async function sessionExpired(): Promise<void> {
  await getAuth().signOut({ scope: "local" });
  clearDrafts();
}

/** FR-005: a session unused for more than this is ended on the phone. */
export const INACTIVITY_LIMIT_MS = 30 * 24 * 60 * 60 * 1000;

/** True when the last activity is more than 30 days ago, or the clock moved back past it. Never active = false. */
export function isInactiveTooLong(lastActiveAt: number | null, now: number): boolean {
  if (lastActiveAt === null) return false;
  return now - lastActiveAt > INACTIVITY_LIMIT_MS;
}

export async function touchLastActive(now: number = Date.now()): Promise<void> {
  await setSecure(SECURE_KEYS.lastActiveAt, String(now));
}

/**
 * At launch: sign out locally if the phone sat unused for over 30 days. Returns true when it did.
 * A phone with no `lastActiveAt` yet is stamped, not signed out. An existing stamp is left alone:
 * opening the app to the lock screen is not use (plan "Session lifetime"); `LockGate` stamps once the
 * app is unlocked or the lock is off.
 */
export async function enforceInactivityLimit(now: number = Date.now()): Promise<boolean> {
  const raw = await getSecure(SECURE_KEYS.lastActiveAt);
  const last = raw === null ? null : Number.parseInt(raw, 10);
  if (last !== null && Number.isFinite(last) && isInactiveTooLong(last, now)) {
    await getAuth().signOut({ scope: "local" });
    clearDrafts();
    return true;
  }
  if (raw === null) await touchLastActive(now);
  return false;
}
