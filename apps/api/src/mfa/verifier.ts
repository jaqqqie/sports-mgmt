import type { MfaKind } from "@sm/contracts";
import { GotrueError, type GotrueMfaConfig, gotrueCall } from "./gotrue-mfa.js";

export interface MfaSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

export type EnrollStart =
  | {
      kind: "passkey";
      factorId: string;
      challengeId: string;
      creationOptions: Record<string, unknown>;
    }
  | {
      kind: "totp";
      factorId: string;
      challengeId: string;
      totp: { uri: string; secret: string };
    };

export type ChallengeStart =
  | {
      kind: "passkey";
      factorId: string;
      challengeId: string;
      requestOptions: Record<string, unknown>;
    }
  | { kind: "totp"; factorId: string; challengeId: string };

export type VerifyAnswer =
  | { passkey: { type: "create" | "request"; credential: unknown } }
  | { code: string };

/**
 * The seam between our API and the MFA provider (research R4): one implementation today (gotrue). `verify` returns
 * `null` when the provider REFUSES the answer (a counted failure); anything else that goes wrong throws.
 */
export interface MfaVerifier {
  enroll(token: string, kind: MfaKind): Promise<EnrollStart>;
  challenge(token: string, factorId: string, kind: MfaKind): Promise<ChallengeStart>;
  verify(
    token: string,
    factorId: string,
    challengeId: string,
    answer: VerifyAnswer,
  ): Promise<MfaSession | null>;
}

function str(v: unknown): string {
  if (typeof v !== "string" || v === "") throw new GotrueError(502);
  return v;
}
function obj(v: unknown): Record<string, unknown> {
  if (typeof v !== "object" || v === null) throw new GotrueError(502);
  return v as Record<string, unknown>;
}
function ok(res: { status: number }): void {
  if (res.status < 200 || res.status >= 300) throw new GotrueError(res.status);
}

export class GotrueMfaVerifier implements MfaVerifier {
  constructor(private readonly cfg: GotrueMfaConfig) {}

  private webauthnBase() {
    return { rp_id: this.cfg.rpId, rp_origins: this.cfg.rpOrigins };
  }

  async enroll(token: string, kind: MfaKind): Promise<EnrollStart> {
    const created = await gotrueCall(
      this.cfg,
      token,
      "/factors",
      kind === "passkey"
        ? { factor_type: "webauthn", friendly_name: "Face ID / fingerprint" }
        : { factor_type: "totp", friendly_name: "Authenticator app", issuer: this.cfg.totpIssuer },
    );
    ok(created);
    const factorId = str(created.body.id);
    const challenge = await gotrueCall(
      this.cfg,
      token,
      `/factors/${encodeURIComponent(factorId)}/challenge`,
      kind === "passkey" ? { webauthn: this.webauthnBase() } : {},
    );
    ok(challenge);
    const challengeId = str(challenge.body.id);
    if (kind === "totp") {
      const totp = obj(created.body.totp);
      return {
        kind: "totp",
        factorId,
        challengeId,
        totp: { uri: str(totp.uri), secret: str(totp.secret) },
      };
    }
    const options = obj(obj(obj(challenge.body.webauthn).credential_options).publicKey);
    return { kind: "passkey", factorId, challengeId, creationOptions: options };
  }

  async challenge(token: string, factorId: string, kind: MfaKind): Promise<ChallengeStart> {
    const res = await gotrueCall(
      this.cfg,
      token,
      `/factors/${encodeURIComponent(factorId)}/challenge`,
      kind === "passkey" ? { webauthn: this.webauthnBase() } : {},
    );
    ok(res);
    const challengeId = str(res.body.id);
    if (kind === "totp") return { kind: "totp", factorId, challengeId };
    const options = obj(obj(obj(res.body.webauthn).credential_options).publicKey);
    return { kind: "passkey", factorId, challengeId, requestOptions: options };
  }

  async verify(
    token: string,
    factorId: string,
    challengeId: string,
    answer: VerifyAnswer,
  ): Promise<MfaSession | null> {
    const res = await gotrueCall(
      this.cfg,
      token,
      `/factors/${encodeURIComponent(factorId)}/verify`,
      "code" in answer
        ? { challenge_id: challengeId, code: answer.code }
        : {
            challenge_id: challengeId,
            webauthn: {
              ...this.webauthnBase(),
              type: answer.passkey.type,
              credential_response: answer.passkey.credential,
            },
          },
    );
    // 4xx (except a rate limit) is gotrue refusing the answer; 5xx, 429 and network trouble are not the user's fault.
    if (res.status >= 400 && res.status < 500 && res.status !== 429) return null;
    // gotrue answers a passkey assertion/attestation that does not validate (a credential the user doesn't own,
    // a challenge it didn't issue, a bad signature) with a 500 `unexpected_failure` instead of a 4xx, and gives no
    // other way to tell it from a crash. For passkey answers that is treated as a refusal.
    if (res.status === 500 && "passkey" in answer && res.body.error_code === "unexpected_failure")
      return null;
    ok(res);
    const expiresIn = typeof res.body.expires_in === "number" ? res.body.expires_in : 3600;
    const expiresAt =
      typeof res.body.expires_at === "number"
        ? res.body.expires_at
        : Math.floor(Date.now() / 1000) + expiresIn;
    return {
      accessToken: str(res.body.access_token),
      refreshToken: str(res.body.refresh_token),
      expiresAt,
    };
  }
}
