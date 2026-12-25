import { isAuthRetryableFetchError, type Session } from "@supabase/supabase-js";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { clearEmergency } from "@/emergency/store";
import { clearDrafts } from "@/features/chat/drafts";
import { clearAccountDraft } from "@/onboarding/accountDraft";
import { clearAlertsChoice } from "@/onboarding/alertsChoice";
import { clearTermsAccepted } from "@/onboarding/termsAccepted";
import { AUTH_STORAGE_KEY, authStorage, getSecure, SECURE_KEYS, setSecure } from "./secure-storage";
import { getAuth } from "./supabase";

export type SessionState =
  | { status: "loading"; session: null }
  | { status: "signedOut"; session: null }
  | { status: "signedIn"; session: Session }
  /** 048: a stored sign-in that can't be renewed for lack of connection. Not an ended session. */
  | { status: "offline"; session: null; adultId: string };

/** 048: how long to wait for a renewal before saying the phone is offline (auth-js itself takes about 25 s). */
const OFFLINE_AFTER_MS = 3000;
/** auth-js renews a token this long before it expires. */
const EXPIRY_MARGIN_MS = 90 * 1000;

const SessionContext = createContext<SessionState>({ status: "loading", session: null });
const RetryContext = createContext<() => Promise<void>>(async () => {});

/** What the library has stored, read directly: it answers at once, with or without signal. */
async function storedSignIn(): Promise<{ adultId: string; expired: boolean } | null> {
  try {
    const raw = await authStorage.getItem(AUTH_STORAGE_KEY);
    const stored = raw === null ? null : (JSON.parse(raw) as Partial<Session> | null);
    const adultId = stored?.user?.id;
    if (!adultId || !stored.refresh_token) return null;
    const expired = (stored.expires_at ?? 0) * 1000 - Date.now() < EXPIRY_MARGIN_MS;
    return { adultId, expired };
  } catch {
    return null;
  }
}

/** The saved emergency details never outlive the sign-in (048). A phone that can't clear them still signs out. */
const dropEmergencyCopy = () => clearEmergency().catch(() => {});

/** Tracks the Supabase session. `loading` until storage has been read once. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: "loading", session: null });
  const retry = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    const auth = getAuth();
    let alive = true;
    /** An event has said where things stand: a slower `getSession` answer is older news. */
    let heard = false;
    const signedIn = (session: Session) => {
      if (alive) setState({ status: "signedIn", session });
    };
    const signedOut = () => {
      if (!alive) return;
      setState({ status: "signedOut", session: null });
      void dropEmergencyCopy();
      clearAccountDraft();
      clearAlertsChoice();
      clearTermsAccepted();
    };
    const offline = (adultId: string) => {
      if (!alive) return;
      setState((now) =>
        now.status === "loading" || now.status === "offline"
          ? { status: "offline", session: null, adultId }
          : now,
      );
    };
    const load = async () => {
      const { data, error } = await auth.getSession();
      if (data.session) return signedIn(data.session);
      const stored = error && isAuthRetryableFetchError(error) ? await storedSignIn() : null;
      if (heard) return;
      if (stored) offline(stored.adultId);
      else signedOut();
    };
    retry.current = () => load().catch(() => {});
    void retry.current();
    const slow = setTimeout(() => {
      void storedSignIn().then((stored) => {
        if (stored?.expired && !heard) offline(stored.adultId);
      });
    }, OFFLINE_AFTER_MS);
    const { data } = auth.onAuthStateChange((event, session) => {
      // With no session, only `SIGNED_OUT` says it ended: `INITIAL_SESSION` is also empty when there is just no connection.
      if (!session && event !== "SIGNED_OUT") return;
      heard = true;
      if (session) signedIn(session);
      else signedOut();
    });
    return () => {
      alive = false;
      clearTimeout(slow);
      data.subscription.unsubscribe();
    };
  }, []);
  const retrySession = useCallback(() => retry.current(), []);
  return (
    <RetryContext.Provider value={retrySession}>
      <SessionContext.Provider value={state}>{children}</SessionContext.Provider>
    </RetryContext.Provider>
  );
}

export const useSession = (): SessionState => useContext(SessionContext);

/** 048: try the stored sign-in again (the offline page's Retry). */
export const useRetrySession = (): (() => Promise<void>) => useContext(RetryContext);

export async function getAccessToken(): Promise<string | null> {
  const { data } = await getAuth().getSession();
  return data.session?.access_token ?? null;
}

/**
 * One refresh attempt after a 401. Null when there is nothing to refresh or the session ended; throws the library's error
 * when it failed only for lack of connection, which says nothing about the session.
 */
export async function refreshAccessToken(): Promise<string | null> {
  const { data, error } = await getAuth().refreshSession();
  if (error && isAuthRetryableFetchError(error)) throw error;
  return error ? null : (data.session?.access_token ?? null);
}

/** The signed-in adult's id (the auth user id) from the stored session, or null when signed out. */
export async function currentAdultId(): Promise<string | null> {
  const stored = await storedSignIn();
  if (stored) return stored.adultId;
  const { data } = await getAuth().getSession();
  return data.session?.user.id ?? null;
}

/** The signed-in address from the session, or null when signed out or not known (057: whose alerts choice applies). */
export async function currentEmail(): Promise<string | null> {
  try {
    const { data } = await getAuth().getSession();
    return data.session?.user.email ?? null;
  } catch {
    return null;
  }
}

export type SignOutScope = "local" | "global";

/**
 * Sign out (plan "Session lifetime"). `before` runs first and may fail without blocking a local
 * sign-out: this phone's push registration is removed (local) or all of them are (global).
 * A global sign-out that cannot reach the server throws, so the caller can say "No connection".
 */
export async function signOut(scope: SignOutScope, before?: () => Promise<void>): Promise<void> {
  // First and last: the key goes before anything waits for the network, and nothing saved in the meantime stays. A global
  // sign-out can fail and leave the coach signed in, at a field without signal perhaps: it clears only once it worked.
  if (scope === "local") await dropEmergencyCopy();
  if (before) {
    try {
      await before();
    } catch (error) {
      if (scope === "global") throw error;
    }
  }
  const { error } = await getAuth().signOut({ scope });
  if (error && scope === "global") throw error;
  await dropEmergencyCopy();
  clearDrafts();
  clearAccountDraft();
  clearAlertsChoice();
  clearTermsAccepted();
}

/** Called by the API client after a 401 that a refresh did not fix: local sign-out, back to sign-in. */
export async function sessionExpired(): Promise<void> {
  await signOut("local");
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
    await signOut("local");
    return true;
  }
  if (raw === null) await touchLastActive(now);
  return false;
}
