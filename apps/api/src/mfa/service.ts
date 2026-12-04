import type {
  MfaChallengeResponse,
  MfaEnrollResponse,
  MfaKind,
  MfaStatus,
  MfaVerifyRequest,
  MfaVerifyResponse,
} from "@sm/contracts";
import type { VerifiedClaims } from "../auth/verify-jwt.js";
import { asService } from "../db/as-service.js";
import { asUser } from "../db/as-user.js";
import {
  activeAuthFactor,
  enrollableFactor,
  getMfaStatus,
  lockState,
  recordCheck,
  recordEnrollment,
  releaseAttempt,
  reserveAttempt,
  settleAttempt,
  trustedAuthFactorIds,
} from "../db/queries/mfa.js";
import type { AppDeps } from "../deps.js";
import { ApiProblem } from "../middleware/errors.js";
import { GotrueError, gotrueMfaConfig } from "./gotrue-mfa.js";
import { GotrueMfaVerifier, type MfaVerifier } from "./verifier.js";

/** Who is calling: the verified claims, the request id and the raw bearer (gotrue is called on the caller's behalf). */
export interface MfaCaller {
  claims: VerifiedClaims;
  requestId: string;
  token: string;
}

function locked(retryAfterSeconds: number): ApiProblem {
  return new ApiProblem(429, "mfa_locked", {
    headers: { "Retry-After": String(retryAfterSeconds) },
  });
}

/**
 * contracts/api.md "MFA". The order everywhere: admin role (`403 not_admin`), lockout (`429`), then the work.
 * Nothing here logs a body, a code, a factor id or a token; upstream trouble is logged as status only.
 */
export function createMfaService(deps: AppDeps, verifier?: MfaVerifier) {
  const gotrue = verifier ?? new GotrueMfaVerifier(gotrueMfaConfig(deps.config));

  const asCaller = <T>(who: MfaCaller, fn: Parameters<typeof asUser<T>>[2]) =>
    asUser(deps.sql, { claims: who.claims, requestId: who.requestId }, fn);
  const svc = <T>(who: MfaCaller, fn: Parameters<typeof asService<T>>[2]) =>
    asService(deps.sql, who.requestId, fn);

  /** Upstream failure: logged by status, answered as a plain 500 (not counted against the adult). */
  async function upstream<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (err) {
      if (err instanceof GotrueError) deps.logger.warn({ upstream: "gotrue", status: err.status });
      throw err;
    }
  }

  async function requireAdmin(who: MfaCaller): Promise<void> {
    const s = await asCaller(who, getMfaStatus);
    if (s.adminOrgCount === 0 && s.adminLeagueCount === 0) throw ApiProblem.of("not_admin");
  }

  async function requireNotLocked(who: MfaCaller): Promise<void> {
    const l = await svc(who, (tx) => lockState(tx, who.claims.sub));
    if (l) throw locked(l.retryAfterSeconds);
  }

  /** The reserved attempt was wrong: counted now; `429` when it was the one that locked the adult. */
  async function refuse(who: MfaCaller, attemptId: string): Promise<never> {
    const l = await svc(who, (tx) => settleAttempt(tx, who.claims.sub, attemptId));
    if (l) throw locked(l.retryAfterSeconds);
    throw ApiProblem.of("mfa_invalid");
  }

  /** The reserved attempt was not a failure (right answer, or the provider failed): it stops counting. */
  async function release(who: MfaCaller, attemptId: string): Promise<void> {
    await svc(who, (tx) => releaseAttempt(tx, who.claims.sub, attemptId));
  }

  return {
    async status(who: MfaCaller): Promise<MfaStatus> {
      return asCaller(who, getMfaStatus);
    },

    async enroll(who: MfaCaller, kind: MfaKind): Promise<MfaEnrollResponse> {
      await requireAdmin(who);
      const adult = who.claims.sub;
      const { active, trusted } = await svc(who, async (tx) => ({
        active: await activeAuthFactor(tx, adult),
        trusted: await trustedAuthFactorIds(tx, adult),
      }));
      if (active) throw ApiProblem.of("mfa_already_enrolled");
      // Stale cleanup (research R7): gotrue would demand aal2 to add a factor next to an old one.
      const keep = new Set(trusted);
      for (const f of await deps.authAdmin.listFactors(adult))
        if (!keep.has(f.id)) await deps.authAdmin.deleteFactor(adult, f.id);
      return upstream(() => gotrue.enroll(who.token, kind)) as Promise<MfaEnrollResponse>;
    },

    async challenge(who: MfaCaller): Promise<MfaChallengeResponse> {
      await requireAdmin(who);
      await requireNotLocked(who);
      const active = await svc(who, (tx) => activeAuthFactor(tx, who.claims.sub));
      if (!active) throw ApiProblem.of("not_found");
      return upstream(() =>
        gotrue.challenge(who.token, active.authFactorId, active.kind),
      ) as Promise<MfaChallengeResponse>;
    },

    async verify(who: MfaCaller, body: MfaVerifyRequest): Promise<MfaVerifyResponse> {
      await requireAdmin(who);
      const adult = who.claims.sub;
      // Reserve one attempt under the adult's lock BEFORE asking gotrue, so parallel tries cannot all pass the limit
      // check before any of them is recorded (FR-008). The reservation counts as a failure until settled or released.
      const slot = await svc(who, (tx) => reserveAttempt(tx, adult, "mfa"));
      if ("locked" in slot) throw locked(slot.locked.retryAfterSeconds);
      const attemptId = slot.attemptId;
      const active = await svc(who, (tx) => activeAuthFactor(tx, adult)).catch(async (err) => {
        await release(who, attemptId);
        throw err;
      });
      // A check must answer for the adult's own factor; anything else is a wrong answer.
      if (active && active.authFactorId !== body.factorId) return refuse(who, attemptId);
      const kind: MfaKind = "code" in body ? "totp" : "passkey";
      if (
        !active &&
        !(await svc(who, (tx) =>
          enrollableFactor(tx, { adult, authFactorId: body.factorId, kind }),
        ))
      ) {
        // Not a factor this enrolment created (a leftover from before a reset, or not the adult's): never adopted,
        // and answered like any wrong answer without asking gotrue (so it also never signs the session up to aal2).
        return refuse(who, attemptId);
      }

      const answer = "code" in body ? { code: body.code } : { passkey: body.passkey };
      let session: Awaited<ReturnType<MfaVerifier["verify"]>>;
      try {
        session = await upstream(() =>
          gotrue.verify(who.token, body.factorId, body.challengeId, answer),
        );
      } catch (err) {
        await release(who, attemptId); // gotrue trouble is not the adult's wrong try
        throw err;
      }
      if (!session) return refuse(who, attemptId);
      await release(who, attemptId);

      if (active) {
        await svc(who, (tx) =>
          recordCheck(tx, {
            adult,
            session: who.claims.sessionId,
            authFactorId: active.authFactorId,
          }),
        );
        return { session };
      }
      await svc(who, (tx) =>
        recordEnrollment(tx, {
          adult,
          session: who.claims.sessionId,
          authFactorId: body.factorId,
          kind,
        }),
      );
      return { session };
    },
  };
}

export type MfaService = ReturnType<typeof createMfaService>;
