// areas: admin-mfa
/**
 * The MFA check (FR-007, US1-6, research S1/S3d). Tests-first: `routes/mfa.ts` and the 002 migrations do not exist yet.
 * "Fresh" means: a check passed through OUR api in THIS session within 7 days (data-model §5.1); a biometric unlock,
 * another session of the same adult, or a check done directly against gotrue never counts.
 */
import { MfaChallengeResponse, MfaStatus, MfaVerifyResponse } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  ageMfaCheck,
  awaitMidStep,
  createOrg,
  DAY_MS,
  enrollMfa,
  expectError,
  type MfaSetup,
  makeFirstAdmin,
  mustPassMfaCheck,
  newAuthenticator,
  parsed,
  passMfaCheck,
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

async function admin(tag: string, kind: "passkey" | "totp") {
  const actor = await w.signIn(`ver-${tag}`);
  const org = await createOrg(w);
  await makeFirstAdmin(w, actor, org.orgId);
  const mfa = await enrollMfa(actor, kind);
  return { actor, org, mfa };
}
const status = async (a: Actor) => parsed(await a.get("/v1/mfa"), 200, MfaStatus);
const orgsStatus = async (a: Actor) => (await a.get("/v1/admin/orgs")).status;

describe.each(["passkey", "totp"] as const)(
  "a check in a new sign-in session, %s factor [US1-6, FR-007]",
  (kind) => {
    it("is not fresh until the factor answers; the check then covers admin reads, and returns the session only", async () => {
      const { actor, org, mfa } = await admin(`new-${kind}`, kind);
      const phone2 = await w.secondSession(actor);
      // signed in (biometric unlock or e-mail code are not a check): not fresh, admin routes refused
      const before = await status(phone2);
      expect(before.factor).toEqual({ kind });
      expect(before.check).toEqual({ fresh: false, expiresAt: null });
      expect(before.adminOrgCount).toBe(1);
      expectError(await phone2.get("/v1/admin/orgs"), 403, "mfa_required");
      expectError(await phone2.get(`/v1/admin/orgs/${org.orgId}`), 403, "mfa_required");

      const ch = parsed(await phone2.post("/v1/mfa/challenge"), 200, MfaChallengeResponse);
      expect(ch.kind).toBe(kind);
      if (ch.kind === "passkey") {
        expect(ch.requestOptions.rpId ?? "links.example.invalid").toBe("links.example.invalid");
        expect(ch.requestOptions.challenge.length).toBeGreaterThan(10);
      }
      const res = await passMfaCheck(phone2, mfa);
      const out = parsed(res, 200, MfaVerifyResponse);
      expect(Object.keys(out)).toEqual(["session"]);
      expect(out.session.accessToken.length).toBeGreaterThan(20);

      const after = await status(phone2);
      expect(after.check.fresh).toBe(true);
      if (after.check.fresh)
        expect(
          Math.abs(Date.parse(after.check.expiresAt) - (Date.now() + 7 * DAY_MS)),
        ).toBeLessThan(120_000);
      expect(await orgsStatus(phone2)).toBe(200);
      expect((await phone2.get(`/v1/admin/orgs/${org.orgId}`)).status).toBe(200);
    });

    it("is per session: passing on one phone does not open the other", async () => {
      const { actor, mfa } = await admin(`per-${kind}`, kind);
      const phone2 = await w.secondSession(actor);
      await mustPassMfaCheck(phone2, mfa);
      // gotrue ends every OTHER aal1 session of the adult when a check passes (observed on the local stack), so the
      // second phone signs in after phone2's check rather than before it.
      const phone3 = await w.secondSession(actor);
      expect((await status(phone2)).check.fresh).toBe(true);
      expect((await status(phone3)).check.fresh).toBe(false);
      expectError(await phone3.get("/v1/admin/orgs"), 403, "mfa_required");
      // the enrolment session itself is untouched by the others
      expect((await status(actor)).check.fresh).toBe(true);
    });

    it("[FR-007] stops counting 7 days after the last check, and a re-check in the same session restores it", async () => {
      const { actor, mfa } = await admin(`exp-${kind}`, kind);
      const phone2 = await w.secondSession(actor);
      await mustPassMfaCheck(phone2, mfa);
      expect(await orgsStatus(phone2)).toBe(200);

      // boundary: 6 days 23 h 59 min ago is still fresh
      await ageMfaCheck(w, phone2, "6 days 23 hours 59 minutes");
      expect((await status(phone2)).check.fresh).toBe(true);
      expect(await orgsStatus(phone2)).toBe(200);

      // 7 days and one minute ago is not
      await ageMfaCheck(w, phone2, "7 days 1 minute");
      const stale = await status(phone2);
      expect(stale.check).toEqual({ fresh: false, expiresAt: null });
      expect(stale.factor).toEqual({ kind });
      expectError(await phone2.get("/v1/admin/orgs"), 403, "mfa_required");

      // "again once 7 days have passed": same session, no sign-out needed (S1 item 3)
      await mustPassMfaCheck(phone2, mfa);
      const fresh = await status(phone2);
      expect(fresh.check.fresh).toBe(true);
      if (fresh.check.fresh)
        expect(
          Math.abs(Date.parse(fresh.check.expiresAt) - (Date.now() + 7 * DAY_MS)),
        ).toBeLessThan(120_000);
      expect(await orgsStatus(phone2)).toBe(200);
    });
  },
);

describe("refused verifies [FR-007, FR-008]", () => {
  it("a wrong code or a foreign passkey is 422 mfa_invalid and leaves the session unchecked", async () => {
    const pk = await admin("bad-pk", "passkey");
    const pkPhone = await w.secondSession(pk.actor);
    expectError(await wrongMfaAnswer(pkPhone), 422, "mfa_invalid");
    expect((await status(pkPhone)).check.fresh).toBe(false);

    const tp = await admin("bad-tp", "totp");
    const tpPhone = await w.secondSession(tp.actor);
    expectError(await wrongMfaAnswer(tpPhone), 422, "mfa_invalid");
    expect((await status(tpPhone)).check.fresh).toBe(false);
    expectError(await tpPhone.get("/v1/admin/orgs"), 403, "mfa_required");
  });

  it("an unknown challenge id or factor id is 422 mfa_invalid, not a crash", async () => {
    const { actor } = await admin("bad-ids", "totp");
    const phone = await w.secondSession(actor);
    const ch = parsed(await phone.post("/v1/mfa/challenge"), 200, MfaChallengeResponse);
    expectError(
      await phone.post("/v1/mfa/verify", {
        factorId: ch.factorId,
        challengeId: "00000000-0000-4000-8000-000000000000",
        code: "123456",
      }),
      422,
      "mfa_invalid",
    );
    expectError(
      await phone.post("/v1/mfa/verify", {
        factorId: "00000000-0000-4000-8000-000000000000",
        challengeId: ch.challengeId,
        code: "123456",
      }),
      422,
      "mfa_invalid",
    );
    expect((await status(phone)).check.fresh).toBe(false);
  });

  it("a challenge needs a factor (404 not_found without one) and an admin role (403 not_admin)", async () => {
    const org = await createOrg(w);
    const x = await w.signIn("ver-nofactor");
    await makeFirstAdmin(w, x, org.orgId);
    expectError(await x.post("/v1/mfa/challenge"), 404, "not_found");
    const olga = await w.signIn("ver-olga");
    expectError(await olga.post("/v1/mfa/challenge"), 403, "not_admin");
  });

  it("nobody can verify another adult's challenge: a non-admin is not_admin, another admin gets mfa_invalid and no check", async () => {
    const victim = await admin("steal-a", "totp");
    const thief = await admin("steal-b", "totp");
    const phone = await w.secondSession(victim.actor);
    const ch = parsed(await phone.post("/v1/mfa/challenge"), 200, MfaChallengeResponse);
    const stolen = {
      factorId: ch.factorId,
      challengeId: ch.challengeId,
      code: totpCode(victim.mfa.totpSecret as string),
    };
    const thiefPhone = await w.secondSession(thief.actor);
    expectError(await thiefPhone.post("/v1/mfa/verify", stolen), 422, "mfa_invalid");
    expect((await status(thiefPhone)).check.fresh).toBe(false);
    const olga = await w.signIn("ver-steal-olga");
    expectError(await olga.post("/v1/mfa/verify", stolen), 403, "not_admin");
    expect((await status(phone)).check.fresh).toBe(false);
  });
});

describe("authenticator codes: one 30-second step either side (research S3d) [Edge: clock skew]", () => {
  it("accepts the previous and the next step, refuses two steps away", async () => {
    const { actor, mfa } = await admin("skew", "totp");
    await awaitMidStep();
    const now = Date.now();
    const outcomes: Record<string, number> = {};
    for (const [name, at] of [
      ["previous", now - 30_000],
      ["next", now + 30_000],
      ["minus2", now - 60_000],
      ["plus2", now + 60_000],
    ] as const) {
      const phone = await w.secondSession(actor);
      outcomes[name] = (await passMfaCheck(phone, mfa, { atMs: at })).status;
    }
    expect(outcomes).toEqual({ previous: 200, next: 200, minus2: 422, plus2: 422 });
  });

  it("no replay protection in gotrue: the same current code passes twice (our lockout is the only guard)", async () => {
    const { actor, mfa } = await admin("replay", "totp");
    await awaitMidStep();
    const at = Date.now();
    for (let i = 0; i < 2; i++) {
      const phone = await w.secondSession(actor);
      expect((await passMfaCheck(phone, mfa, { atMs: at })).status).toBe(200);
    }
  });
});

describe("a passkey check [FR-007, FR-009]", () => {
  it("a phone with no stored passkey cannot answer (the new-phone case); the same factor still works elsewhere", async () => {
    const { actor, mfa } = await admin("newphone", "passkey");
    const phone2 = await w.secondSession(actor);
    const empty: Pick<MfaSetup, "kind" | "authenticator" | "totpSecret"> = {
      kind: "passkey",
      authenticator: newAuthenticator(),
    };
    await expect(passMfaCheck(phone2, empty)).rejects.toThrow(/credential|NotAllowed/i);
    expect((await status(phone2)).check.fresh).toBe(false);
    await mustPassMfaCheck(phone2, mfa);
    expect((await status(phone2)).check.fresh).toBe(true);
  });

  it("the signature counter moves forward on every check (the authenticator is the real thing gotrue verifies)", async () => {
    const { actor, mfa } = await admin("counter", "passkey");
    for (let i = 0; i < 3; i++) {
      const phone = await w.secondSession(actor);
      await mustPassMfaCheck(phone, mfa);
    }
    const state = JSON.parse((await mfa.authenticator.exportState()) as string) as {
      signCount: number;
    };
    expect(state.signCount).toBe(4); // 1 at creation + 3 checks
  });
});

describe("what the check leaves in the logs [FR-025]", () => {
  it("no log line holds the code, the credential, the challenge or the tokens", async () => {
    const { actor, mfa } = await admin("log", "totp");
    const phone = await w.secondSession(actor);
    const ch = parsed(await phone.post("/v1/mfa/challenge"), 200, MfaChallengeResponse);
    const code = totpCode(mfa.totpSecret as string);
    const res = await phone.post("/v1/mfa/verify", {
      factorId: ch.factorId,
      challengeId: ch.challengeId,
      code,
    });
    const out = parsed(res, 200, MfaVerifyResponse);
    const wrongCode = totpCode(mfa.totpSecret as string, Date.now() + 10 * 60_000);
    await phone.post("/v1/mfa/verify", {
      factorId: ch.factorId,
      challengeId: ch.challengeId,
      code: wrongCode,
    });
    const text = JSON.stringify(w.logs);
    for (const s of [
      ch.factorId,
      ch.challengeId,
      out.session.accessToken,
      out.session.refreshToken,
      phone.accessToken,
      mfa.totpSecret as string,
    ])
      expect(text, s.slice(0, 8)).not.toContain(s);
    expect(text).not.toContain(`"${code}"`);
    expect(text).not.toContain(`"${wrongCode}"`);
  });
});
