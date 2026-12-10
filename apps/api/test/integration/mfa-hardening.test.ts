// areas: admin-mfa, admin
/**
 * Fixes from the security and principal reviews (F1, F2/3a, 3b, 3c, F4): sessions end with every reset, parallel wrong
 * tries cannot overshoot the limit, exactly one lockout notice per window, the lock lasts 15 minutes from the lockout,
 * and an enrolment adopts only a factor it created after the adult's last reset. See also pgTAP 063_mfa_hardening.
 */
import { MfaChallengeResponse, MfaEnrollResponse, MfaStatus } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  addCoAdminWithMfa,
  awaitMidStep,
  createOrg,
  enrollMfa,
  expectError,
  membershipIdOf,
  noticeKinds,
  orgAuditCount,
  parsed,
  refreshStatus,
  refreshTokenOf,
  setUpFirstAdmin,
  totpCode,
  wrongMfaAnswer,
} from "./_util.js";
import { createWorld } from "./setup.js";

// awaitMidStep() can wait up to 5.1 s when a test starts near the end of a 30-second TOTP step, which alone
// exceeds Vitest's 5 s default; the limit here covers that wait (seen as a flake in the 008b full runs).
vi.setConfig({ testTimeout: 15_000 });

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

async function pair(tag: string, kind: "passkey" | "totp" = "totp") {
  const org = await createOrg(w);
  const owner = await w.signIn(`hd-o-${tag}`);
  const target = await w.signIn(`hd-t-${tag}`);
  await setUpFirstAdmin(w, owner, org.orgId, "passkey");
  const t = await addCoAdminWithMfa(owner, org.orgId, target, kind);
  return { org, owner, target, mfa: t.mfa };
}
const status = async (a: Actor) => parsed(await a.get("/v1/mfa"), 200, MfaStatus);
const rows = async (adult: string) =>
  (
    await w.sql<{ settled: number; pending: number; lockouts: number }>(
      `select count(*) filter (where not pending)::int as settled, count(*) filter (where pending)::int as pending,
              count(*) filter (where caused_lockout)::int as lockouts
         from app.mfa_failure where adult_id = $1`,
      [adult],
    )
  )[0] as { settled: number; pending: number; lockouts: number };
const lockoutNotices = async (a: Actor) =>
  (await noticeKinds(a)).filter((k) => k.startsWith("admin_mfa_locked_out"));
const shiftFailures = (adult: string, interval: string) =>
  w.sql("update app.mfa_failure set failed_at = failed_at - $2::interval where adult_id = $1", [
    adult,
    interval,
  ]);

describe("F1: every reset ends the adult's sessions", () => {
  it("a co-admin reset: old access tokens are refused (401), old refresh tokens no longer refresh, the old session cannot enrol a factor of its own", async () => {
    const { org, owner, target } = await pair("f1-co");
    const phone = await w.secondSession(target);
    const refreshA = await refreshTokenOf(w, target.sessionId);
    const refreshB = await refreshTokenOf(w, phone.sessionId);
    const membership = await membershipIdOf(owner, org.orgId, target);

    expect(
      (await owner.post(`/v1/admin/orgs/${org.orgId}/admins/${membership}/reset-mfa`)).status,
    ).toBe(204);

    for (const a of [target, phone]) {
      expectError(await a.get("/v1/mfa"), 401, "unauthenticated");
      expectError(await a.get("/v1/admin/orgs"), 401, "unauthenticated");
      // the real exposure: a surviving session could enrol its own factor and be an admin again
      expect((await a.post("/v1/mfa/enroll", { kind: "totp" })).status).toBe(401);
    }
    expect(await refreshStatus(refreshA)).toBeGreaterThanOrEqual(400);
    expect(await refreshStatus(refreshB)).toBeGreaterThanOrEqual(400);
    expect(
      await w.sql("select 1 from auth.sessions where user_id = $1", [target.userId]),
    ).toHaveLength(0);
    // the resetter is untouched, and the adult signing in again is not blocked
    expect((await owner.get("/v1/mfa")).status).toBe(200);
    expect((await status(await w.secondSession(target))).factor).toBeNull();
  });
});

describe("F2 / 3a: parallel wrong tries cannot overshoot the limit", () => {
  it("12 parallel wrong verifies: exactly 5 are counted, 4 answer 422, 8 answer 429, one lockout", async () => {
    const { org, owner, target } = await pair("f2-par");
    const phone = await w.secondSession(target);
    const challenges = [];
    for (let i = 0; i < 12; i++)
      challenges.push(parsed(await phone.post("/v1/mfa/challenge"), 200, MfaChallengeResponse));
    const auditBefore = await orgAuditCount(w, org.orgId, "admin.mfa_locked_out");
    const results = await Promise.all(
      challenges.map((ch) =>
        phone.post("/v1/mfa/verify", {
          factorId: ch.factorId,
          challengeId: ch.challengeId,
          code: "000000",
        }),
      ),
    );
    const codes = results.map((r) => r.status);
    expect(codes.filter((c) => c === 422)).toHaveLength(4);
    expect(codes.filter((c) => c === 429)).toHaveLength(8);
    expect(codes.filter((c) => c !== 422 && c !== 429)).toEqual([]);
    expect(await rows(target.userId)).toEqual({ settled: 5, pending: 0, lockouts: 1 });
    expect((await status(phone)).lockedUntil).not.toBeNull();
    // 3b: exactly one audit entry and one notice each, not zero and not two
    expect(await orgAuditCount(w, org.orgId, "admin.mfa_locked_out")).toBe(auditBefore + 1);
    expect(await lockoutNotices(owner)).toEqual(["admin_mfa_locked_out:admin"]);
    expect(await lockoutNotices(target)).toEqual(["admin_mfa_locked_out:subject"]);
  });

  it("a right answer racing the wrong ones is not lost: three wrong in flight leave room for it", async () => {
    const { target, mfa } = await pair("f2-right");
    const phone = await w.secondSession(target);
    await awaitMidStep();
    const mk = async () => parsed(await phone.post("/v1/mfa/challenge"), 200, MfaChallengeResponse);
    const [c1, c2, c3, c4] = [await mk(), await mk(), await mk(), await mk()];
    const wrong = [c1, c2, c3].map((ch) =>
      phone.post("/v1/mfa/verify", {
        factorId: ch.factorId,
        challengeId: ch.challengeId,
        code: "000000",
      }),
    );
    const right = phone.post("/v1/mfa/verify", {
      factorId: c4.factorId,
      challengeId: c4.challengeId,
      code: totpCode(mfa.totpSecret as string),
    });
    const [rs, rr] = [await Promise.all(wrong), await right];
    expect(rs.map((r) => r.status)).toEqual([422, 422, 422]);
    expect(rr.status).toBe(200);
    expect(await rows(target.userId)).toEqual({ settled: 3, pending: 0, lockouts: 0 }); // the right one left no trace
    expect((await status(phone)).check.fresh).toBe(true);
  }, 40_000);
});

describe("3c: the lock lasts 15 minutes from the lockout [FR-008]", () => {
  it("four failures 14 minutes ago and the 5th now: locked for about 15 minutes, still locked after the first four age out, free 15 minutes after the 5th", async () => {
    const { target } = await pair("f3c");
    const phone = await w.secondSession(target);
    for (let i = 1; i <= 4; i++) expectError(await wrongMfaAnswer(phone), 422, "mfa_invalid");
    await shiftFailures(target.userId, "14 minutes");
    const fifth = await wrongMfaAnswer(phone);
    expectError(fifth, 429, "mfa_locked");
    const retry = Number(fifth.headers.get("Retry-After"));
    expect(retry).toBeGreaterThan(14 * 60); // measured from the 5th failure, not from the first (that would be ~60)
    expect(retry).toBeLessThanOrEqual(15 * 60);

    await shiftFailures(target.userId, "10 minutes"); // the first four are now outside the count window
    const still = await phone.post("/v1/mfa/challenge");
    expectError(still, 429, "mfa_locked");
    expect(Number(still.headers.get("Retry-After"))).toBeLessThanOrEqual(5 * 60);
    expect(Number(still.headers.get("Retry-After"))).toBeGreaterThan(4 * 60);

    await shiftFailures(target.userId, "6 minutes");
    expect((await status(phone)).lockedUntil).toBeNull();
    expect((await phone.post("/v1/mfa/challenge")).status).toBe(200);
  });
});

describe("F4: an enrolment adopts only a factor it created after the last reset", () => {
  it("a verified factor whose gotrue delete failed at a reset is never adopted by a later verify, even with a valid code and challenge", async () => {
    const { org, owner, target, mfa } = await pair("f4-stale");
    const phone = await w.secondSession(target);
    await awaitMidStep();
    const ch = parsed(await phone.post("/v1/mfa/challenge"), 200, MfaChallengeResponse);
    const membership = await membershipIdOf(owner, org.orgId, target);
    w.failNextFactorDelete();
    expect(
      (await owner.post(`/v1/admin/orgs/${org.orgId}/admins/${membership}/reset-mfa`)).status,
    ).toBe(204);

    const again = await w.secondSession(target);
    const res = await again.post("/v1/mfa/verify", {
      factorId: ch.factorId,
      challengeId: ch.challengeId,
      code: totpCode(mfa.totpSecret as string),
    });
    expectError(res, 422, "mfa_invalid");
    const s = await status(again);
    expect(s.factor).toBeNull();
    expect(s.check.fresh).toBe(false);
    expectError(await again.get("/v1/admin/orgs"), 403, "mfa_required");
    expect(
      await w.sql("select 1 from app.mfa_factor where adult_id = $1 and status = 'active'", [
        target.userId,
      ]),
    ).toHaveLength(0);
  }, 40_000);

  it("an enrolment created before the adult's last reset (unverified leftover) is refused; a fresh enrolment still works", async () => {
    const { org, owner, target } = await pair("f4-unver");
    const membership = await membershipIdOf(owner, org.orgId, target);
    expect(
      (await owner.post(`/v1/admin/orgs/${org.orgId}/admins/${membership}/reset-mfa`)).status,
    ).toBe(204);
    const again = await w.secondSession(target);
    await awaitMidStep();
    const enrolled = parsed(
      await again.post("/v1/mfa/enroll", { kind: "totp" }),
      200,
      MfaEnrollResponse,
    );
    if (enrolled.kind !== "totp") throw new Error("unreachable");
    // make the factor look as if it had been created before the reset (a leftover), not after it
    await w.sql(
      "update auth.mfa_factors set created_at = (select max(removed_at) from app.mfa_factor where adult_id = $1) - interval '1 minute' where user_id = $1",
      [target.userId],
    );
    const res = await again.post("/v1/mfa/verify", {
      factorId: enrolled.factorId,
      challengeId: enrolled.challengeId,
      code: totpCode(enrolled.totp.secret),
    });
    expectError(res, 422, "mfa_invalid");
    expect((await status(again)).factor).toBeNull();

    await enrollMfa(again, "totp"); // starting over cleans the leftover and works
    expect((await status(again)).check.fresh).toBe(true);
  }, 40_000);
});
