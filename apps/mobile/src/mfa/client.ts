import {
  MfaChallengeResponse,
  MfaEnrollResponse,
  MfaStatus,
  type MfaVerifyRequest,
  MfaVerifyResponse,
} from "@sm/contracts";
import { request } from "@/api/client";
import { getAuth } from "@/auth/supabase";
import { passkeyClient } from "@/mfa/passkey/impl";

/**
 * The app's side of `/v1/mfa/*` (contracts/api.md "MFA"). The app never calls gotrue's `/factors` itself: our API
 * does it with the caller's own token and hands back the upgraded (aal2) session, which this module gives to the
 * Supabase client. Passkey material, codes and setup keys are never logged (FR-025).
 */
export const mfaApi = {
  status: () => request<MfaStatus>("GET", "/v1/mfa", { response: MfaStatus }),
  enroll: (kind: "passkey" | "totp") =>
    request<MfaEnrollResponse>("POST", "/v1/mfa/enroll", {
      body: { kind },
      response: MfaEnrollResponse,
    }),
  challenge: () =>
    request<MfaChallengeResponse>("POST", "/v1/mfa/challenge", { response: MfaChallengeResponse }),
};

/**
 * `POST /v1/mfa/verify`, then hand the returned session to supabase-js. Auto refresh is paused around it so a
 * refresh can't race the token rotation the verify causes (research R14).
 */
export async function verify(body: MfaVerifyRequest): Promise<MfaVerifyResponse> {
  const auth = getAuth();
  await auth.stopAutoRefresh();
  try {
    const res = await request<MfaVerifyResponse>("POST", "/v1/mfa/verify", {
      body,
      response: MfaVerifyResponse,
    });
    const { error } = await auth.setSession({
      access_token: res.session.accessToken,
      refresh_token: res.session.refreshToken,
    });
    if (error) throw new Error("Could not store the upgraded session");
    return res;
  } finally {
    await auth.startAutoRefresh();
  }
}

/** Passkey setup: enrol, create the passkey (the OS prompt), verify. */
export async function enrolPasskey(): Promise<void> {
  const enrol = await mfaApi.enroll("passkey");
  if (enrol.kind !== "passkey") throw new Error("Unexpected enrol answer");
  const credential = await passkeyClient.create(enrol.creationOptions);
  await verify({
    factorId: enrol.factorId,
    challengeId: enrol.challengeId,
    passkey: { type: "create", credential },
  });
}

/** What the authenticator-app screen needs to show, and what confirming needs to send. */
export type TotpEnrolment = { factorId: string; challengeId: string; uri: string; secret: string };

export async function beginTotp(): Promise<TotpEnrolment> {
  const enrol = await mfaApi.enroll("totp");
  if (enrol.kind !== "totp") throw new Error("Unexpected enrol answer");
  return {
    factorId: enrol.factorId,
    challengeId: enrol.challengeId,
    uri: enrol.totp.uri,
    secret: enrol.totp.secret,
  };
}

/** Confirm the authenticator setup with a current 6-digit code. */
export async function confirmTotp(enrolment: TotpEnrolment, code: string): Promise<void> {
  await verify({ factorId: enrolment.factorId, challengeId: enrolment.challengeId, code });
}

/** MFA check with the passkey: challenge, the OS prompt, verify. */
export async function checkWithPasskey(): Promise<void> {
  const challenge = await mfaApi.challenge();
  if (challenge.kind !== "passkey") throw new Error("Unexpected challenge");
  const credential = await passkeyClient.get(challenge.requestOptions);
  await verify({
    factorId: challenge.factorId,
    challengeId: challenge.challengeId,
    passkey: { type: "request", credential },
  });
}

/** MFA check with an authenticator code: a fresh challenge per try, then verify. */
export async function checkWithCode(code: string): Promise<void> {
  const challenge = await mfaApi.challenge();
  await verify({ factorId: challenge.factorId, challengeId: challenge.challengeId, code });
}
