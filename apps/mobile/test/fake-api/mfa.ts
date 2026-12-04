/**
 * /v1/mfa* handlers for the fake API (contracts/api.md "MFA", 002). State is `world.mfa`: tests seed the
 * status the gate reads, the code the fake accepts,. Wrong tries
 * are counted like the service does (5 wrong -> locked for 15 minutes).
 */
import type { MfaKind, MfaStatus } from "@sm/contracts";
import type { FakeWorld } from "../_helpers";
import { fail, ok, type RouteTable } from "./engine";

export interface MfaWorld {
  status: MfaStatus;
  /** The authenticator code the fake accepts. */
  validCode: string;
  /** Make every passkey verify fail (a credential the server doesn't know). */
  rejectPasskey: boolean;
  /** Wrong tries so far. */
  failures: number;
}

export const FAKE_TOTP_SECRET = "JBSWY3DPEHPK3PXP";
export const FAKE_TOTP_URI = `otpauth://totp/Sports%20Mgmt:alice?secret=${FAKE_TOTP_SECRET}&issuer=Sports%20Mgmt`;

const HOUR_MS = 60 * 60 * 1000;

export function mfaStatus(
  opts: { factor?: MfaKind | null; fresh?: boolean; lockedUntil?: string | null } = {},
): MfaStatus {
  const factor = opts.factor ?? null;
  return {
    adminOrgCount: 1,
    adminLeagueCount: 0,
    factor: factor ? { kind: factor } : null,
    check: opts.fresh
      ? { fresh: true, expiresAt: new Date(Date.now() + 7 * 24 * HOUR_MS).toISOString() }
      : { fresh: false, expiresAt: null },
    lockedUntil: opts.lockedUntil ?? null,
  };
}

export const emptyMfaWorld = (): MfaWorld => ({
  status: mfaStatus(),
  validCode: "123456",
  rejectPasskey: false,
  failures: 0,
});

const mfaWorld = (world: FakeWorld): MfaWorld => {
  world.mfa ??= emptyMfaWorld();
  return world.mfa;
};

const isLocked = (w: MfaWorld) =>
  w.status.lockedUntil !== null && Date.parse(w.status.lockedUntil) > Date.now();

const PASSKEY_CREATION = {
  rp: { id: "links.example.invalid", name: "Sports Mgmt" },
  user: { id: "dXNlcg", name: "alice", displayName: "Alice Rivera" },
  challenge: "Y2hhbGxlbmdl",
  pubKeyCredParams: [{ type: "public-key", alg: -7 }],
};
const PASSKEY_REQUEST = {
  challenge: "Y2hhbGxlbmdl",
  rpId: "links.example.invalid",
  allowCredentials: [{ id: "Y3JlZA", type: "public-key" }],
};

export function installMfa(t: RouteTable): void {
  t.route("GET", "/v1/mfa", ({ world }) => ok(mfaWorld(world).status));

  t.route("POST", "/v1/mfa/enroll", ({ world, body }) => {
    const w = mfaWorld(world);
    if (w.status.factor) return fail(409, "mfa_already_enrolled");
    const kind = (body as { kind?: MfaKind } | undefined)?.kind;
    if (kind === "passkey") {
      return ok({
        kind,
        factorId: "factor-1",
        challengeId: "challenge-1",
        creationOptions: PASSKEY_CREATION,
      });
    }
    if (kind === "totp") {
      return ok({
        kind,
        factorId: "factor-1",
        challengeId: "challenge-1",
        totp: { uri: FAKE_TOTP_URI, secret: FAKE_TOTP_SECRET },
      });
    }
    return fail(400, "bad_request");
  });

  t.route("POST", "/v1/mfa/challenge", ({ world }) => {
    const w = mfaWorld(world);
    if (!w.status.factor) return fail(404, "not_found");
    if (isLocked(w)) return fail(429, "mfa_locked");
    if (w.status.factor.kind === "passkey") {
      return ok({
        kind: "passkey",
        factorId: "factor-1",
        challengeId: "challenge-2",
        requestOptions: PASSKEY_REQUEST,
      });
    }
    return ok({ kind: "totp", factorId: "factor-1", challengeId: "challenge-2" });
  });

  t.route("POST", "/v1/mfa/verify", ({ world, body }) => {
    const w = mfaWorld(world);
    if (isLocked(w)) return fail(429, "mfa_locked");
    const b = body as { code?: string; passkey?: { type: string } } | undefined;
    const good = b?.code !== undefined ? b.code === w.validCode : !w.rejectPasskey;
    if (!good) {
      w.failures += 1;
      if (w.failures >= 5) {
        w.status = {
          ...w.status,
          lockedUntil: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        };
        return fail(429, "mfa_locked");
      }
      return fail(422, "mfa_invalid");
    }
    w.failures = 0;
    const kind: MfaKind = b?.code !== undefined ? "totp" : "passkey";
    w.status = mfaStatus({
      factor: w.status.factor ? w.status.factor.kind : kind,
      fresh: true,
    });
    return ok({
      session: {
        accessToken: "fake-aal2-access",
        refreshToken: "fake-aal2-refresh",
        expiresAt: 1767225600,
      },
    });
  });
}
