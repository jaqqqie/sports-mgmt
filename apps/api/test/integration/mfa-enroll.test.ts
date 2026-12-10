// areas: admin-mfa, admin
/**
 * MFA enrolment through the API (FR-009, FR-011, FR-025, US1-4, US1-4b, US1-5). Real local gotrue, the software
 * authenticator from @sm/test-authenticator. Tests-first: `routes/mfa.ts`, `src/mfa/*` and the 002 migrations do not
 * exist yet. Every scenario makes its own actors (unique e-mails) and org.
 */
import { MfaEnrollResponse, MfaStatus, MfaVerifyResponse } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import {
  addCoAdmin,
  createOrg,
  DAY_MS,
  enrollMfa,
  expectError,
  gotrueFactorCount,
  makeFirstAdmin,
  membershipIdOf,
  newAuthenticator,
  parsed,
  setUpFirstAdmin,
  totpCode,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

/** An org with `actor` as operator-invited first admin (accepted, no second step yet). */
async function adminWithoutMfa(tag: string) {
  const actor = await w.signIn(`enr-${tag}`);
  const org = await createOrg(w);
  await makeFirstAdmin(w, actor, org.orgId);
  return { actor, org };
}

describe("GET /v1/mfa [US1-3, US1-9]", () => {
  it("an admin without a factor: org count 1, no factor, check not fresh, no lock", async () => {
    const { actor } = await adminWithoutMfa("st1");
    const s = parsed(await actor.get("/v1/mfa"), 200, MfaStatus);
    expect(s).toEqual({
      adminOrgCount: 1,
      adminLeagueCount: 0,
      factor: null,
      check: { fresh: false, expiresAt: null },
      lockedUntil: null,
    });
  });

  it("an adult with no admin role gets adminOrgCount 0 (the Admin tab stays hidden)", async () => {
    const olga = await w.signIn("enr-st2");
    const s = parsed(await olga.get("/v1/mfa"), 200, MfaStatus);
    expect(s.adminOrgCount).toBe(0);
    expect(s.factor).toBeNull();
    const me = await olga.get<{ admin: { orgCount: number } }>("/v1/me");
    expect(me.body.admin).toEqual({ orgCount: 0, leagueCount: 0, receivesUpdates: false });
  });

  it("needs a token and a profile", async () => {
    const a = await w.signIn("enr-st3", { profile: false });
    expectError(await a.get("/v1/mfa", { token: null }), 401, "unauthenticated");
    expectError(await a.get("/v1/mfa"), 409, "profile_required");
  });
});

describe("passkey enrolment [FR-009, US1-4]", () => {
  it("enroll returns gotrue's creation options for our relying party; verify returns the codes once and a session", async () => {
    const { actor } = await adminWithoutMfa("pk1");
    const enrolled = parsed(
      await actor.post("/v1/mfa/enroll", { kind: "passkey" }),
      200,
      MfaEnrollResponse,
    );
    expect(enrolled.kind).toBe("passkey");
    if (enrolled.kind !== "passkey") throw new Error("unreachable");
    expect(enrolled.creationOptions.rp.id).toBe("links.example.invalid");
    expect(enrolled.factorId).toMatch(/^[0-9a-f-]{36}$/);

    const authenticator = newAuthenticator();
    const credential = await authenticator.create(enrolled.creationOptions as never);
    const res = await actor.post("/v1/mfa/verify", {
      factorId: enrolled.factorId,
      challengeId: enrolled.challengeId,
      passkey: { type: "create", credential },
    });
    const out = parsed(res, 200, MfaVerifyResponse);
    expect(out.session.accessToken.split(".")).toHaveLength(3);
    expect(out.session.refreshToken.length).toBeGreaterThan(8);
    expect(out.session.expiresAt).toBeGreaterThan(Date.now() / 1000);

    // enrolment returns the session only (nothing else is issued at setup)
    expect(Object.keys(out)).toEqual(["session"]);

    // The check of this session is recorded (US1-6 does not repeat at once): fresh for 7 days.
    const status = parsed(await actor.get("/v1/mfa"), 200, MfaStatus);
    expect(status.factor).toEqual({ kind: "passkey" });
    expect(status.check.fresh).toBe(true);
    expect(Object.keys(status).sort()).toEqual([
      "adminLeagueCount",
      "adminOrgCount",
      "check",
      "factor",
      "lockedUntil",
    ]);
    if (status.check.fresh)
      expect(Math.abs(Date.parse(status.check.expiresAt) - (Date.now() + 7 * DAY_MS))).toBeLessThan(
        120_000,
      );
  });

  it("records our factor and nothing readable of the gotrue credential", async () => {
    const { actor } = await adminWithoutMfa("pk2");
    const mfa = await enrollMfa(actor, "passkey");
    const factors = await w.sql<{ kind: string; status: string; auth_factor_id: string }>(
      "select kind::text, status::text, auth_factor_id from app.mfa_factor where adult_id = $1",
      [actor.userId],
    );
    expect(factors).toEqual([{ kind: "passkey", status: "active", auth_factor_id: mfa.factorId }]);
  });

  it("[FR-021] the audit entry for setting up MFA holds no key material", async () => {
    const { actor, org } = await adminWithoutMfa("pk3");
    const mfa = await enrollMfa(actor, "passkey");
    const rows = await w.sql<{ t: string }>(
      `select (to_jsonb(e) || coalesce(to_jsonb(s), '{}'::jsonb))::text as t
         from audit.entry e left join audit.entry_sensitive s on s.entry_id = e.id
        where e.action = 'admin.mfa_enrolled' and e.subject_adult_id = $1`,
      [actor.userId],
    );
    expect(rows).toHaveLength(1);
    const text = rows[0]?.t as string;
    expect(text).toContain(org.orgId);
    for (const secret of [mfa.factorId, mfa.session.accessToken, mfa.session.refreshToken])
      expect(text).not.toContain(secret);
  });

  it("verify with a credential from a different key is refused and enrols nothing", async () => {
    const { actor } = await adminWithoutMfa("pk4");
    const enrolled = parsed(
      await actor.post("/v1/mfa/enroll", { kind: "passkey" }),
      200,
      MfaEnrollResponse,
    );
    if (enrolled.kind !== "passkey") throw new Error("unreachable");
    const credential = await newAuthenticator().create({
      ...(enrolled.creationOptions as object),
      challenge: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", // not the one gotrue issued
    } as never);
    expectError(
      await actor.post("/v1/mfa/verify", {
        factorId: enrolled.factorId,
        challengeId: enrolled.challengeId,
        passkey: { type: "create", credential },
      }),
      422,
      "mfa_invalid",
    );
    expect(
      (await w.sql("select 1 from app.mfa_factor where adult_id = $1", [actor.userId])).length,
    ).toBe(0);
    expect(parsed(await actor.get("/v1/mfa"), 200, MfaStatus).factor).toBeNull();
  });
});

describe("authenticator-app enrolment [FR-009, US1-4b]", () => {
  it("enroll returns the setup key once, a six-digit code confirms it", async () => {
    const { actor } = await adminWithoutMfa("tp1");
    const enrolled = parsed(
      await actor.post("/v1/mfa/enroll", { kind: "totp" }),
      200,
      MfaEnrollResponse,
    );
    if (enrolled.kind !== "totp") throw new Error("unreachable");
    expect(enrolled.totp.uri).toMatch(/^otpauth:\/\/totp\//);
    expect(decodeURIComponent(enrolled.totp.uri)).toContain("Sports app"); // MFA_TOTP_ISSUER
    expect(enrolled.totp.secret).toMatch(/^[A-Z2-7]{16,}$/);
    expect(enrolled.totp.uri).toContain(enrolled.totp.secret);

    const res = await actor.post("/v1/mfa/verify", {
      factorId: enrolled.factorId,
      challengeId: enrolled.challengeId,
      code: totpCode(enrolled.totp.secret),
    });
    const out = parsed(res, 200, MfaVerifyResponse);
    expect(Object.keys(out)).toEqual(["session"]);
    const s = parsed(await actor.get("/v1/mfa"), 200, MfaStatus);
    expect(s.factor).toEqual({ kind: "totp" });
    expect(s.check.fresh).toBe(true);
  });

  it("a wrong code is refused (422 mfa_invalid), enrols nothing", async () => {
    const { actor } = await adminWithoutMfa("tp2");
    const enrolled = parsed(
      await actor.post("/v1/mfa/enroll", { kind: "totp" }),
      200,
      MfaEnrollResponse,
    );
    if (enrolled.kind !== "totp") throw new Error("unreachable");
    const wrong = totpCode(enrolled.totp.secret, Date.now() + 10 * 60_000);
    const res = await actor.post("/v1/mfa/verify", {
      factorId: enrolled.factorId,
      challengeId: enrolled.challengeId,
      code: wrong,
    });
    expectError(res, 422, "mfa_invalid");
    expect(parsed(await actor.get("/v1/mfa"), 200, MfaStatus).factor).toBeNull();
  });

  it("switching from an abandoned passkey attempt to the authenticator fallback works (US1-4b)", async () => {
    const { actor } = await adminWithoutMfa("tp3");
    parsed(await actor.post("/v1/mfa/enroll", { kind: "passkey" }), 200, MfaEnrollResponse);
    await enrollMfa(actor, "totp");
    expect(await gotrueFactorCount(w, actor.userId)).toBe(1);
  });
});

describe("refusals [contracts/api.md errors]", () => {
  it("409 mfa_already_enrolled while an active factor exists, and nothing changes", async () => {
    const { actor } = await adminWithoutMfa("re1");
    const mfa = await enrollMfa(actor, "passkey");
    expectError(await actor.post("/v1/mfa/enroll", { kind: "totp" }), 409, "mfa_already_enrolled");
    expectError(
      await actor.post("/v1/mfa/enroll", { kind: "passkey" }),
      409,
      "mfa_already_enrolled",
    );
    expect(parsed(await actor.get("/v1/mfa"), 200, MfaStatus).factor).toEqual({ kind: "passkey" });
    expect(await gotrueFactorCount(w, actor.userId)).toBe(1);
    const row = await w.sql<{ auth_factor_id: string }>(
      "select auth_factor_id from app.mfa_factor where adult_id = $1 and status = 'active'",
      [actor.userId],
    );
    expect(row[0]?.auth_factor_id).toBe(mfa.factorId);
  });

  it("403 not_admin on every MFA call except GET /v1/mfa for an adult with no admin role", async () => {
    const olga = await w.signIn("enr-na");
    const fake = "00000000-0000-4000-8000-000000000000";
    expectError(await olga.post("/v1/mfa/enroll", { kind: "passkey" }), 403, "not_admin");
    expectError(await olga.post("/v1/mfa/enroll", { kind: "totp" }), 403, "not_admin");
    expectError(await olga.post("/v1/mfa/challenge"), 403, "not_admin");
    expectError(
      await olga.post("/v1/mfa/verify", { factorId: fake, challengeId: fake, code: "123456" }),
      403,
      "not_admin",
    );
    expect((await olga.get("/v1/mfa")).status).toBe(200);
    expect(await gotrueFactorCount(w, olga.userId)).toBe(0);
  });

  it("there is no recovery-code route any more [FR-010, removed 2026-12-01]: both old paths are 404", async () => {
    const { actor } = await adminWithoutMfa("gone");
    expect((await actor.post("/v1/mfa/recovery", { code: "AAAA-BBBB-CCCC-DDDD" })).status).toBe(
      404,
    );
    expect((await actor.post("/v1/mfa/recovery-codes")).status).toBe(404);
  });

  it("a removed admin gets not_admin again (the role is checked on every call)", async () => {
    const org = await createOrg(w);
    const a = await w.signIn("enr-rm-a");
    const b = await w.signIn("enr-rm-b");
    await setUpFirstAdmin(w, a, org.orgId);
    await addCoAdmin(a, org.orgId, b);
    const membership = await membershipIdOf(a, org.orgId, b);
    expect((await a.post(`/v1/admin/orgs/${org.orgId}/admins/${membership}/remove`)).status).toBe(
      204,
    );
    expectError(await b.post("/v1/mfa/enroll", { kind: "passkey" }), 403, "not_admin");
  });

  it("validates the body (422 validation_failed) and needs a token", async () => {
    const { actor } = await adminWithoutMfa("re2");
    expectError(await actor.post("/v1/mfa/enroll", { kind: "sms" }), 422, "validation_failed");
    expectError(await actor.post("/v1/mfa/enroll", {}), 422, "validation_failed");
    expectError(
      await actor.post("/v1/mfa/enroll", { kind: "totp" }, { token: null }),
      401,
      "unauthenticated",
    );
    const none = await w.signIn("enr-re2b", { profile: false });
    expectError(await none.post("/v1/mfa/enroll", { kind: "totp" }), 409, "profile_required");
  });

  it("verify takes exactly one of passkey or code, and a six-digit code", async () => {
    const { actor } = await adminWithoutMfa("re3");
    const enrolled = parsed(
      await actor.post("/v1/mfa/enroll", { kind: "totp" }),
      200,
      MfaEnrollResponse,
    );
    const base = { factorId: enrolled.factorId, challengeId: enrolled.challengeId };
    expectError(await actor.post("/v1/mfa/verify", base), 422, "validation_failed");
    expectError(
      await actor.post("/v1/mfa/verify", { ...base, code: "12345" }),
      422,
      "validation_failed",
    );
    expectError(
      await actor.post("/v1/mfa/verify", { ...base, code: "12a456" }),
      422,
      "validation_failed",
    );
    expectError(
      await actor.post("/v1/mfa/verify", {
        ...base,
        code: "123456",
        passkey: { type: "request", credential: {} },
      }),
      422,
      "validation_failed",
    );
    expect(parsed(await actor.get("/v1/mfa"), 200, MfaStatus).factor).toBeNull();
  });

  it("enrolment is limited to 10 per hour per adult: the 11th is 429 rate_limited", async () => {
    const { actor } = await adminWithoutMfa("re4");
    for (let i = 0; i < 10; i++)
      parsed(await actor.post("/v1/mfa/enroll", { kind: "totp" }), 200, MfaEnrollResponse);
    const res = await actor.post("/v1/mfa/enroll", { kind: "totp" });
    expectError(res, 429, "rate_limited");
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);
  });
});

describe("stale gotrue factors never block a new enrolment [research R7]", () => {
  it("an abandoned, unverified enrolment is deleted when the next one starts", async () => {
    const { actor } = await adminWithoutMfa("st1");
    const first = parsed(
      await actor.post("/v1/mfa/enroll", { kind: "passkey" }),
      200,
      MfaEnrollResponse,
    );
    expect(await gotrueFactorCount(w, actor.userId)).toBe(1);
    const mfa = await enrollMfa(actor, "passkey");
    expect(mfa.factorId).not.toBe(first.factorId);
    expect(await gotrueFactorCount(w, actor.userId)).toBe(1);
    const ids = await w.sql<{ id: string }>("select id from auth.mfa_factors where user_id = $1", [
      actor.userId,
    ]);
    expect(ids.map((r) => r.id)).toEqual([mfa.factorId]);
  });

  it("a verified factor whose delete failed at a co-admin reset is cleaned up at the next enrolment", async () => {
    const org = await createOrg(w);
    const a = await w.signIn("enr-stale-a");
    let b = await w.signIn("enr-stale-b");
    await setUpFirstAdmin(w, a, org.orgId);
    await addCoAdmin(a, org.orgId, b);
    const old = await enrollMfa(b, "passkey");
    const membership = await membershipIdOf(a, org.orgId, b);

    w.failNextFactorDelete();
    expect(
      (await a.post(`/v1/admin/orgs/${org.orgId}/admins/${membership}/reset-mfa`)).status,
    ).toBe(204);
    // our record says removed, gotrue still holds the old verified factor (untrusted)
    b = await w.secondSession(b); // the reset ended every session of b (F1): sign in again
    expect(parsed(await b.get("/v1/mfa"), 200, MfaStatus).factor).toBeNull();
    expect(await gotrueFactorCount(w, b.userId)).toBe(1);

    const fresh = await enrollMfa(b, "passkey");
    expect(fresh.factorId).not.toBe(old.factorId);
    const ids = await w.sql<{ id: string }>("select id from auth.mfa_factors where user_id = $1", [
      b.userId,
    ]);
    expect(ids.map((r) => r.id)).toEqual([fresh.factorId]);
    expect(w.deletedFactorIds).toContain(old.factorId);
    expect(parsed(await b.get("/v1/mfa"), 200, MfaStatus).check.fresh).toBe(true);
  });
});

describe("what the enrolment leaves in the logs [FR-025]", () => {
  it("no captured log line holds the setup key, URI, codes, factor or challenge ids, credentials or tokens", async () => {
    const { actor } = await adminWithoutMfa("lg1");
    const enrolledTotp = parsed(
      await actor.post("/v1/mfa/enroll", { kind: "totp" }),
      200,
      MfaEnrollResponse,
    );
    if (enrolledTotp.kind !== "totp") throw new Error("unreachable");
    const secret = enrolledTotp.totp.secret;
    const wrong = await actor.post("/v1/mfa/verify", {
      factorId: enrolledTotp.factorId,
      challengeId: enrolledTotp.challengeId,
      code: totpCode(secret, Date.now() + 10 * 60_000),
    });
    expect(wrong.status).toBe(422);
    const mfa = await enrollMfa(actor, "passkey");
    const text = JSON.stringify(w.logs);
    for (const s of [
      secret,
      enrolledTotp.totp.uri,
      enrolledTotp.factorId,
      enrolledTotp.challengeId,
      mfa.factorId,
      mfa.session.accessToken,
      mfa.session.refreshToken,
      actor.accessToken,
    ])
      expect(text, s.slice(0, 8)).not.toContain(s);
    expect(w.logs.some((l) => l.route === "/v1/mfa/verify")).toBe(true);
    for (const line of w.logs.filter((l) => String(l.route).startsWith("/v1/mfa")))
      for (const key of Object.keys(line))
        expect(
          [
            "requestId",
            "method",
            "route",
            "status",
            "durationMs",
            "adultId",
            "error",
            "level",
            "time",
            "msg",
            "pid",
            "hostname",
            "v",
            "name",
            "upstream",
          ].includes(key),
          `log field ${key}`,
        ).toBe(true);
  });
});
