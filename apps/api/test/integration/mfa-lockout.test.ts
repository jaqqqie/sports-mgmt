// areas: admin-mfa
/**
 * MFA lockout (FR-008, US3-5, research R8): 5 wrong tries in 15 minutes refuse further tries for 15 minutes, per adult
 * (so across sessions and phones), counting passkey and authenticator-app tries; the co-admins are told once.
 * Tests-first: routes and 002 migrations do not exist yet.
 */
import { MfaStatus } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  addCoAdminWithMfa,
  createOrg,
  expectError,
  noticeKinds,
  orgAuditCount,
  parsed,
  passMfaCheck,
  setUpFirstAdmin,
  totpCode,
  wrongMfaAnswer,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

const FIFTEEN_MIN_S = 15 * 60;

/** Org with `owner` (first admin) and `target` (co-admin) who both have a factor of `kind`. */
async function pair(tag: string, kind: "passkey" | "totp") {
  const org = await createOrg(w);
  const owner = await w.signIn(`lock-o-${tag}`);
  const target = await w.signIn(`lock-t-${tag}`);
  await setUpFirstAdmin(w, owner, org.orgId, kind);
  const t = await addCoAdminWithMfa(owner, org.orgId, target, kind);
  return { org, owner, target, mfa: t.mfa };
}
const status = async (a: Actor) => parsed(await a.get("/v1/mfa"), 200, MfaStatus);
const failures = async (adultId: string) =>
  (
    (
      await w.sql<{ n: number }>(
        "select count(*)::int as n from app.mfa_failure where adult_id = $1",
        [adultId],
      )
    )[0] as { n: number }
  ).n;

describe.each(["totp", "passkey"] as const)(
  "five wrong tries lock the adult out, %s factor [FR-008, US3-5]",
  (kind) => {
    it("tries 1-4 are 422 mfa_invalid; the 5th is 429 mfa_locked with Retry-After about 15 minutes", async () => {
      const { target } = await pair(`five-${kind}`, kind);
      const phone = await w.secondSession(target);
      for (let i = 1; i <= 4; i++) expectError(await wrongMfaAnswer(phone), 422, "mfa_invalid");
      expect((await status(phone)).lockedUntil).toBeNull();
      const fifth = await wrongMfaAnswer(phone);
      expectError(fifth, 429, "mfa_locked");
      const retry = Number(fifth.headers.get("Retry-After"));
      expect(retry).toBeGreaterThan(FIFTEEN_MIN_S - 60);
      expect(retry).toBeLessThanOrEqual(FIFTEEN_MIN_S);
      const s = await status(phone);
      expect(s.lockedUntil).not.toBeNull();
      expect(
        Math.abs(Date.parse(s.lockedUntil as string) - (Date.now() + FIFTEEN_MIN_S * 1000)),
      ).toBeLessThan(60_000);
    });
  },
);

describe("while locked [FR-008]", () => {
  it("a new challenge is refused (429 mfa_locked), nothing is checked and no further failure is counted", async () => {
    const { target } = await pair("while", "totp");
    const phone = await w.secondSession(target);
    for (let i = 1; i <= 5; i++) await wrongMfaAnswer(phone);
    const before = await failures(target.userId);
    expectError(await phone.post("/v1/mfa/challenge"), 429, "mfa_locked");
    expect((await status(phone)).check.fresh).toBe(false);
    expect(await failures(target.userId)).toBe(before); // locked attempts are not new failures
  });

  it("verify with a valid, already-issued challenge is refused with Retry-After, not verified", async () => {
    const { target, mfa } = await pair("while2", "totp");
    const phone = await w.secondSession(target);
    const ch = (await phone.post<{ factorId: string; challengeId: string }>("/v1/mfa/challenge"))
      .body;
    // four wrong tries on other challenges, then the fifth locks
    for (let i = 1; i <= 5; i++) await wrongMfaAnswer(phone);
    const res = await phone.post("/v1/mfa/verify", {
      factorId: ch.factorId,
      challengeId: ch.challengeId,
      code: totpCode(mfa.totpSecret as string),
    });
    expectError(res, 429, "mfa_locked");
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect((await status(phone)).check.fresh).toBe(false);
  });

  it("holds on the target's other phones and sessions: the limit is per adult", async () => {
    const { target } = await pair("sessions", "totp");
    const phoneA = await w.secondSession(target);
    const phoneB = await w.secondSession(target);
    for (let i = 1; i <= 3; i++) await wrongMfaAnswer(phoneA);
    for (let i = 4; i <= 5; i++) await wrongMfaAnswer(phoneB); // the fifth, from another phone, locks
    expect((await status(phoneA)).lockedUntil).not.toBeNull();
    expectError(await phoneA.post("/v1/mfa/challenge"), 429, "mfa_locked");
    expectError(await phoneB.post("/v1/mfa/challenge"), 429, "mfa_locked");
  });

  it("is per adult: the co-admin keeps checking in while the other is locked", async () => {
    const { owner, target } = await pair("peer", "totp");
    const phone = await w.secondSession(target);
    for (let i = 1; i <= 5; i++) await wrongMfaAnswer(phone);
    const ownerPhone = await w.secondSession(owner);
    expectError(await wrongMfaAnswer(ownerPhone), 422, "mfa_invalid");
    expect((await status(ownerPhone)).lockedUntil).toBeNull();
  });

  it("admin routes stay refused for the locked adult's unchecked sessions (lockout never grants access)", async () => {
    const { target } = await pair("routes", "totp");
    const phone = await w.secondSession(target);
    for (let i = 1; i <= 5; i++) await wrongMfaAnswer(phone);
    expectError(await phone.get("/v1/admin/orgs"), 403, "mfa_required");
  });
});

describe("the 15-minute windows [FR-008]", () => {
  it("failures older than 15 minutes do not count: four old ones plus one new one is just 422", async () => {
    const { target } = await pair("old", "totp");
    const phone = await w.secondSession(target);
    for (let i = 1; i <= 4; i++) expectError(await wrongMfaAnswer(phone), 422, "mfa_invalid");
    await w.sql(
      "update app.mfa_failure set failed_at = failed_at - interval '16 minutes' where adult_id = $1",
      [target.userId],
    );
    expectError(await wrongMfaAnswer(phone), 422, "mfa_invalid");
    expect((await status(phone)).lockedUntil).toBeNull();
  });

  it("the lock lifts 15 minutes after the 5th failure and the right answer then passes", async () => {
    const { target, mfa } = await pair("lift", "totp");
    const phone = await w.secondSession(target);
    for (let i = 1; i <= 5; i++) await wrongMfaAnswer(phone);
    expectError(await phone.post("/v1/mfa/challenge"), 429, "mfa_locked");
    await w.sql(
      "update app.mfa_failure set failed_at = failed_at - interval '16 minutes' where adult_id = $1",
      [target.userId],
    );
    expect((await status(phone)).lockedUntil).toBeNull();
    const res = await passMfaCheck(phone, mfa);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await status(phone)).check.fresh).toBe(true);
  });
});

describe("co-admins are told once [FR-008, FR-019, US3-5]", () => {
  it("the 5th failure writes one admin.mfa_locked_out entry; the co-admin and the adult get one notice each, further tries add none", async () => {
    const { org, owner, target } = await pair("notice", "totp");
    const auditBefore = await orgAuditCount(w, org.orgId, "admin.mfa_locked_out");
    const ownerBefore = (await noticeKinds(owner)).filter((k) =>
      k.startsWith("admin_mfa_locked_out"),
    ).length;
    const phone = await w.secondSession(target);
    for (let i = 1; i <= 5; i++) await wrongMfaAnswer(phone);
    for (let i = 1; i <= 3; i++) await phone.post("/v1/mfa/challenge"); // refused while locked

    expect(await orgAuditCount(w, org.orgId, "admin.mfa_locked_out")).toBe(auditBefore + 1);
    const ownerKinds = (await noticeKinds(owner)).filter((k) =>
      k.startsWith("admin_mfa_locked_out"),
    );
    expect(ownerKinds).toHaveLength(ownerBefore + 1);
    expect(ownerKinds[0]).toBe("admin_mfa_locked_out:admin");
    const targetKinds = (await noticeKinds(target)).filter((k) =>
      k.startsWith("admin_mfa_locked_out"),
    );
    expect(targetKinds).toEqual(["admin_mfa_locked_out:subject"]);
    // the lockout entry holds no code or contents of the attempts
    const entry = await w.sql<{ t: string }>(
      "select to_jsonb(e)::text as t from audit.entry e where action = 'admin.mfa_locked_out' and subject_adult_id = $1",
      [target.userId],
    );
    expect(entry).toHaveLength(1);
    expect(entry[0]?.t).not.toMatch(/ZZZZ|000000/);
  });

  it("four failures notify nobody", async () => {
    const { org, owner, target } = await pair("quiet", "totp");
    const auditBefore = await orgAuditCount(w, org.orgId, "admin.mfa_locked_out");
    const phone = await w.secondSession(target);
    for (let i = 1; i <= 4; i++) await wrongMfaAnswer(phone);
    expect(await orgAuditCount(w, org.orgId, "admin.mfa_locked_out")).toBe(auditBefore);
    expect((await noticeKinds(owner)).filter((k) => k.startsWith("admin_mfa_locked_out"))).toEqual(
      [],
    );
  });
});

describe("failures survive a rolled-back request [FR-008]", () => {
  it("the failure row commits even though the request answers with an error (records on every wrong try)", async () => {
    const { target } = await pair("commit", "totp");
    const phone = await w.secondSession(target);
    const before = await failures(target.userId);
    expectError(await wrongMfaAnswer(phone), 422, "mfa_invalid");
    expect(await failures(target.userId)).toBe(before + 1);
    // wrong tries from a non-checked session of someone else do not touch this adult
    const owner = await w.signIn("lock-commit-other");
    expect(await failures(owner.userId)).toBe(0);
  });
});
