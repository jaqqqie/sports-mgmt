/** Supabase Auth stand-in (`FakeAuth` in ../_helpers.d.ts) with the slice of `supabase.auth` the app calls. */
import { AuthApiError, AuthRetryableFetchError, type Session } from "@supabase/supabase-js";
import type { FakeAuth } from "../_helpers";
import { onCleanup } from "./cleanup";
import { harness } from "./harness";

type Listener = (event: string, session: Session | null) => void;

export interface FakeAuthImpl extends FakeAuth {
  /** The `supabase.auth` surface. */
  readonly client: Record<string, unknown>;
  markAccountDeleted(): void;
  /** 002: `setSession` calls . */
  readonly sessionsSet: ReadonlyArray<{ accessToken: string; refreshToken: string }>;
  /** 002: `"stop"` / `"start"` for each stop/startAutoRefresh call, in order. */
  readonly refreshEvents: ReadonlyArray<"stop" | "start">;
  /** Wires the email of the signed-in account (for the fake session's user). */
  setEmail(email: string): void;
}

/**
 * Error shapes follow supabase-js: failures come back as `{ error }`, never thrown.
 * Supabase answers a wrong and an expired code the same way; the fake gives them distinct `code`s
 * ("otp_invalid" vs "otp_expired") so the Code screen can be tested for both messages.
 */
export function createFakeAuth(): FakeAuthImpl {
  const listeners = new Set<Listener>();
  const otpRequests: Array<{ email: string }> = [];
  const verifications: Array<{ email: string; token: string }> = [];
  const signOuts: Array<"local" | "global"> = [];
  const sessionsSet: Array<{ accessToken: string; refreshToken: string }> = [];
  const refreshEvents: Array<"stop" | "start"> = [];
  let nextVerify: "invalid" | "expired" | "rate_limited" | null = null;
  let nextSend: "rate_limited" | "network" | null = null;
  let deleted = false;
  let email = "alice.rivera@example.test";

  const session = (): Session =>
    ({
      access_token: "fake-access-token",
      refresh_token: "fake-refresh-token",
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: "bearer",
      user: { id: impl.adultId, email },
    }) as unknown as Session;

  const emit = (event: string, s: Session | null) => {
    for (const l of [...listeners]) l(event, s);
  };

  const noConnection = () => ({
    data: { session: null, user: null },
    error: new AuthRetryableFetchError("Network request failed", 0),
  });
  const ended = () => ({
    data: { session: null, user: null },
    error: new AuthApiError("Invalid Refresh Token", 400, "refresh_token_not_found"),
  });
  const later = <T>(value: T): Promise<T> =>
    new Promise((resolve) => {
      if (impl.renewalDelayMs === 0) return resolve(value);
      const timer = setTimeout(() => resolve(value), impl.renewalDelayMs);
      onCleanup(() => clearTimeout(timer));
    });

  const impl: FakeAuthImpl = {
    signedIn: true,
    renewal: "ok",
    renewalDelayMs: 25_000,
    reconnect() {
      impl.renewal = "ok";
      emit("TOKEN_REFRESHED", session());
    },
    endSession() {
      impl.signedIn = false;
      impl.renewal = "ended";
      emit("SIGNED_OUT", null);
    },
    adultId: "00000000-0000-4000-8000-0000000000a1",
    otpRequests,
    verifications,
    signOuts,
    sessionsSet,
    refreshEvents,
    get accountDeleted() {
      return deleted;
    },
    failNextVerify(kind) {
      nextVerify = kind;
    },
    failNextSend(kind) {
      nextSend = kind;
    },
    markAccountDeleted() {
      deleted = true;
    },
    setEmail(next) {
      email = next;
    },
    client: {
      async signInWithOtp({ email: to }: { email: string }) {
        otpRequests.push({ email: to });
        const failure = nextSend;
        nextSend = null;
        if (failure === "rate_limited") {
          return {
            data: { user: null, session: null },
            error: new AuthApiError("Email rate limit exceeded", 429, "over_email_send_rate_limit"),
          };
        }
        if (failure === "network") {
          return {
            data: { user: null, session: null },
            error: new AuthRetryableFetchError("Network request failed", 0),
          };
        }
        return { data: { user: null, session: null }, error: null };
      },
      async verifyOtp(params: { email?: string; token?: string; token_hash?: string }) {
        if (params.token_hash === undefined) {
          verifications.push({ email: params.email ?? "", token: params.token ?? "" });
        }
        const failure = nextVerify;
        nextVerify = null;
        if (failure) {
          const error =
            failure === "rate_limited"
              ? new AuthApiError("Too many requests", 429, "over_request_rate_limit")
              : failure === "expired"
                ? new AuthApiError("Email link is invalid or has expired", 403, "otp_expired")
                : new AuthApiError("Token has expired or is invalid", 403, "otp_invalid");
          return { data: { user: null, session: null }, error };
        }
        if (params.email) email = params.email;
        impl.signedIn = true;
        const s = session();
        emit("SIGNED_IN", s);
        return { data: { user: s.user, session: s }, error: null };
      },
      async signOut({ scope }: { scope?: "local" | "global" | "others" } = {}) {
        signOuts.push(scope === "global" ? "global" : "local");
        impl.signedIn = false;
        emit("SIGNED_OUT", null);
        return { error: null };
      },
      async getSession() {
        if (impl.renewal === "no_connection") return later(noConnection());
        if (impl.renewal === "ended") return ended();
        return { data: { session: impl.signedIn ? session() : null }, error: null };
      },
      async refreshSession() {
        if (impl.renewal === "no_connection") return later(noConnection());
        if (impl.renewal === "ended") return ended();
        const s = impl.signedIn ? session() : null;
        return { data: { session: s, user: s?.user ?? null }, error: null };
      },
      onAuthStateChange(listener: Listener) {
        listeners.add(listener);
        // auth-js tells a new listener where it stands; with no connection that is "no session", once it has given up.
        if (impl.renewal === "no_connection")
          void later(null).then(() => listeners.has(listener) && listener("INITIAL_SESSION", null));
        return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } };
      },
      async setSession(tokens: { access_token: string; refresh_token: string }) {
        sessionsSet.push({ accessToken: tokens.access_token, refreshToken: tokens.refresh_token });
        const s = session();
        return { data: { user: s.user, session: s }, error: null };
      },
      async startAutoRefresh() {
        refreshEvents.push("start");
      },
      async stopAutoRefresh() {
        refreshEvents.push("stop");
      },
    },
  };
  return impl;
}

export function getFakeAuth(): Record<string, unknown> {
  if (!harness.auth) harness.auth = createFakeAuth();
  return harness.auth.client;
}
