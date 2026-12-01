import type { MeResponse } from "@sm/contracts";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import type { QueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { getAuth } from "./supabase";

/** What went wrong with a Supabase Auth call, in the terms the screens care about. */
export type AuthFailure = "network" | "rate_limited" | "bad_code" | "other";

type AuthErrorLike = { status?: number; code?: string; message?: string };

export function classifyAuthError(error: unknown): AuthFailure {
  if (isAuthRetryableFetchError(error)) return "network";
  const e = (error ?? {}) as AuthErrorLike;
  if (
    e.status === 429 ||
    e.code === "over_request_rate_limit" ||
    e.code === "over_email_send_rate_limit"
  )
    return "rate_limited";
  // Supabase answers a wrong and an expired code the same way (plan "Sign-in"): one message for both.
  if (e.code === "otp_expired" || e.code === "otp_invalid" || e.status === 403 || e.status === 400)
    return "bad_code";
  if (error instanceof TypeError) return "network";
  return "other";
}

let requestedEmail: string | null = null;

/** The address a sign-in was last requested for on this phone, in memory only (shown when a link asks for confirmation). */
export const lastRequestedEmail = (): string | null => requestedEmail;

/** Email screen and "Send a new code": `signInWithOtp`. Returns null on success. */
export async function requestCode(email: string): Promise<AuthFailure | null> {
  requestedEmail = email;
  try {
    const { error } = await getAuth().signInWithOtp({ email, options: { shouldCreateUser: true } });
    return error ? classifyAuthError(error) : null;
  } catch (error) {
    return classifyAuthError(error);
  }
}

/** Code screen: `verifyOtp({ email, token, type: "email" })`. Returns null on success. */
export async function verifyCode(email: string, token: string): Promise<AuthFailure | null> {
  try {
    const { error } = await getAuth().verifyOtp({ email, token, type: "email" });
    return error ? classifyAuthError(error) : null;
  } catch (error) {
    return classifyAuthError(error);
  }
}

/** Magic link: `verifyOtp({ token_hash, type: "email" })` (contracts/links.md). Returns null on success. */
export async function verifyLink(tokenHash: string): Promise<AuthFailure | null> {
  try {
    const { error } = await getAuth().verifyOtp({ token_hash: tokenHash, type: "email" });
    return error ? classifyAuthError(error) : null;
  } catch (error) {
    return classifyAuthError(error);
  }
}

/**
 * After a successful sign-in: no profile yet -> profile setup; otherwise `/`, where the entry route sends the
 * user on (first-sign-in prompts on this phone, else Kids). A failed `GET /v1/me` also goes to `/`, which shows
 * the offline banner with Retry.
 */
export async function routeAfterSignIn(
  queryClient: QueryClient,
): Promise<"/(onboarding)/profile" | "/"> {
  try {
    const me = await queryClient.fetchQuery<MeResponse>({
      queryKey: queryKeys.me,
      queryFn: api.me,
      staleTime: 0,
    });
    return me.profile ? "/" : "/(onboarding)/profile";
  } catch {
    return "/";
  }
}
