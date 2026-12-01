import type { Config } from "../config.js";

/**
 * gotrue's user-facing MFA endpoints (research R4, spike S1), called with the caller's own bearer token and the
 * publishable key. Nothing here logs: bodies hold codes, credentials and secrets. Upstream errors carry only a status.
 */
export class GotrueError extends Error {
  readonly status: number;
  constructor(status: number) {
    super("gotrue request failed");
    this.name = "GotrueError";
    this.status = status;
  }
}

export interface GotrueMfaConfig {
  supabaseUrl: string;
  publishableKey: string;
  rpId: string;
  rpOrigins: string[];
  totpIssuer: string;
}

export function gotrueMfaConfig(config: Config): GotrueMfaConfig {
  return {
    supabaseUrl: config.supabaseUrl,
    publishableKey: config.supabasePublishableKey,
    rpId: config.webauthnRpId,
    rpOrigins: config.webauthnRpOrigins,
    totpIssuer: config.mfaTotpIssuer,
  };
}

const TIMEOUT_MS = 10_000;

export interface GotrueResponse {
  status: number;
  body: Record<string, unknown>;
}

/** One call. A network failure or timeout is a `GotrueError(0)`; the caller decides what a status means. */
export async function gotrueCall(
  cfg: GotrueMfaConfig,
  token: string,
  path: string,
  body: Record<string, unknown>,
): Promise<GotrueResponse> {
  let res: Response;
  try {
    res = await fetch(`${cfg.supabaseUrl}/auth/v1${path}`, {
      method: "POST",
      headers: {
        apikey: cfg.publishableKey,
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new GotrueError(0);
  }
  let parsed: unknown = {};
  try {
    parsed = await res.json();
  } catch {
    parsed = {};
  }
  const out =
    typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  return { status: res.status, body: out };
}
