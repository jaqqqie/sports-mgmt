// areas: auth
/**
 * T037 /v1/me (FR-006, FR-012, FR-029, US1-1, US1-7, SI-9). Tests-first: `./setup.js` (T028) and the routes do not exist yet.
 * Personas are real sessions on the local stack; see _harness.d.ts.
 */
import { ApiErrorSchema, MeResponse, ProfileResponse } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import { expectError, parsed } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

const profile = (phone: string) => ({
  firstName: "Mina",
  lastName: "Okafor",
  phone,
  isAdult: true,
  ageAttestationVersion: "age18.v1",
});

describe("GET /v1/me [US1-1]", () => {
  it("[FR-001] 401 unauthenticated without a token, with garbage, and with an empty bearer", async () => {
    const a = await w.signIn("me-a", { profile: false });
    expectError(await a.get("/v1/me", { token: null }), 401, "unauthenticated");
    expectError(await a.get("/v1/me", { token: "garbage" }), 401, "unauthenticated");
    expectError(await a.get("/v1/me", { token: "" }), 401, "unauthenticated");
  });

  it("[US1-1] a new user is signed in with profile null and their own email", async () => {
    const a = await w.signIn("me-b", { profile: false });
    const me = parsed(await a.get("/v1/me"), 200, MeResponse);
    expect(me.authUserId).toBe(a.userId);
    expect(me.email).toBe(a.email);
    expect(me.profile).toBeNull();
  });

  it("[contracts] every response carries an X-Request-Id uuid", async () => {
    const a = await w.signIn("me-c", { profile: false });
    const res = await a.get("/v1/me");
    expect(res.headers.get("x-request-id")).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });
});

describe("profile gate [contracts: every route except me and me/profile]", () => {
  it("[FR-006] 409 profile_required on other routes when there is no profile", async () => {
    const a = await w.signIn("me-gate", { profile: false });
    expectError(await a.get("/v1/children"), 409, "profile_required");
    expectError(
      await a.post("/v1/children", { firstName: "X", lastName: "Y", dateOfBirth: "2018-01-01" }),
      409,
      "profile_required",
    );
    expectError(await a.get("/v1/notices"), 409, "profile_required");
    expectError(await a.post("/v1/invites/lookup", { token: "t" }), 409, "profile_required");
    expectError(await a.patch("/v1/me", { firstName: "Z" }), 409, "profile_required");
  });
});

describe("POST /v1/me/profile [FR-006, US1-1]", () => {
  it("creates the profile (201) and GET /v1/me then returns it", async () => {
    const a = await w.signIn("me-create", { profile: false });
    const created = parsed(
      await a.post("/v1/me/profile", profile("+14155550142")),
      201,
      ProfileResponse,
    );
    expect(created.profile).toMatchObject({
      firstName: "Mina",
      lastName: "Okafor",
      phone: "+14155550142",
    });
    expect(Date.now() - Date.parse(created.profile.ageConfirmedAt)).toBeLessThan(60_000);
    const me = parsed(await a.get("/v1/me"), 200, MeResponse);
    expect(me.profile?.phone).toBe("+14155550142");
  });

  it("[FR-006] a second profile is 409 profile_exists", async () => {
    const a = await w.signIn("me-twice", { profile: false });
    parsed(await a.post("/v1/me/profile", profile("+14155550143")), 201, ProfileResponse);
    expectError(await a.post("/v1/me/profile", profile("+14155550143")), 409, "profile_exists");
  });

  it("[FR-006, US1-7] isAdult other than the literal true is 422 and creates nothing", async () => {
    const a = await w.signIn("me-minor", { profile: false });
    const res = await a.post("/v1/me/profile", { ...profile("+14155550144"), isAdult: false });
    expectError(res, 422, "validation_failed");
    expect((await a.get("/v1/me")).body).toMatchObject({ profile: null });
    const rows = await w.sql("select count(*)::int as n from app.adult where id = $1", [a.userId]);
    expect(rows[0]?.n).toBe(0);
  });

  it("[FR-006] a missing or malformed phone, blank name or wrong attestation version is 422 with fields", async () => {
    const a = await w.signIn("me-bad", { profile: false });
    for (const body of [
      { ...profile("12345") },
      { ...profile("+14155550145"), firstName: "   " },
      { ...profile("+14155550145"), ageAttestationVersion: "age21.v9" },
      { firstName: "A", lastName: "B", isAdult: true, ageAttestationVersion: "age18.v1" },
    ]) {
      const res = await a.post("/v1/me/profile", body);
      expectError(res, 422, "validation_failed");
      expect(ApiErrorSchema.parse(res.body).error.fields).toBeTruthy();
    }
  });

  it("[FR-026, Principle IV] profile creation writes one audit entry, the phone only in the sensitive side", async () => {
    const a = await w.signIn("me-audit", { profile: false });
    const res = await a.post("/v1/me/profile", profile("+14155550146"));
    expect(res.status).toBe(201);
    const rows = await w.sql<{ id: string; request_id: string | null; entry_text: string }>(
      "select id::text, request_id::text, row_to_json(e)::text as entry_text from audit.entry e where action = 'adult.profile_created' and actor_adult_id = $1",
      [a.userId],
    );
    expect(rows.length).toBe(1);
    expect(rows[0]?.request_id).toBe(res.headers.get("x-request-id"));
    expect(rows[0]?.entry_text).not.toContain("+14155550146");
    const sens = await w.sql(
      "select count(*)::int as n from audit.entry_sensitive where entry_id = $1 and after::text like '%+14155550146%'",
      [rows[0]?.id],
    );
    expect(sens[0]?.n).toBe(1);
  });
});

describe("PATCH /v1/me [FR-012]", () => {
  it("updates name and phone, returns the profile, and audits it", async () => {
    const a = await w.signIn("me-patch");
    const res = await a.patch("/v1/me", { lastName: "Newname", phone: "+14155550147" });
    const out = parsed(res, 200, ProfileResponse);
    expect(out.profile).toMatchObject({
      firstName: a.firstName,
      lastName: "Newname",
      phone: "+14155550147",
    });
    const n = await w.sql(
      "select count(*)::int as n from audit.entry where action = 'adult.profile_updated' and actor_adult_id = $1",
      [a.userId],
    );
    expect(n[0]?.n).toBe(1);
  });

  it("is 422 for an empty patch or an invalid phone, and 401 without a token", async () => {
    const a = await w.signIn("me-patch2");
    expectError(await a.patch("/v1/me", {}), 422, "validation_failed");
    expectError(await a.patch("/v1/me", { phone: "nope" }), 422, "validation_failed");
    expectError(
      await a.patch("/v1/me", { firstName: "X" }, { token: null }),
      401,
      "unauthenticated",
    );
  });
});

describe("POST /v1/me/age-declined [US1-7, FR-006, SI-9]", () => {
  it("deletes the sign-in account at once, writes a system audit entry with nothing identifying, and 401s afterwards", async () => {
    const a = await w.signIn("me-under18", { profile: false });
    const before = await w.sql<{ n: number }>(
      "select count(*)::int as n from audit.entry where action = 'account.age_declined'",
    );
    const res = await a.post("/v1/me/age-declined");
    expect(res.status).toBe(204);
    const user = await w.sql("select count(*)::int as n from auth.users where id = $1", [a.userId]);
    expect(user[0]?.n).toBe(0);
    expect(w.deletedAuthUserIds).toContain(a.userId);
    const adult = await w.sql("select count(*)::int as n from app.adult where id = $1", [a.userId]);
    expect(adult[0]?.n).toBe(0);
    const after = await w.sql<{ n: number }>(
      "select count(*)::int as n from audit.entry where action = 'account.age_declined'",
    );
    expect((after[0]?.n ?? 0) - (before[0]?.n ?? 0)).toBe(1);
    const latest = await w.sql<{ t: string; kind: string }>(
      "select row_to_json(e)::text as t, actor_kind as kind from audit.entry e where action = 'account.age_declined' order by id desc limit 1",
    );
    expect(latest[0]?.kind).toBe("system");
    expect(latest[0]?.t).not.toContain(a.userId);
    expect(latest[0]?.t).not.toContain(a.email);
    expectError(await a.get("/v1/me"), 401, "unauthenticated");
  });

  it("[SI-9] a failed account delete writes no audit entry; the retry deletes and writes exactly one; a further retry writes none", async () => {
    const a = await w.signIn("me-under18-retry", { profile: false });
    const count = async (): Promise<number> =>
      (
        await w.sql<{ n: number }>(
          "select count(*)::int as n from audit.entry where action = 'account.age_declined'",
        )
      )[0]?.n ?? 0;
    const before = await count();
    w.failNextAuthDelete();
    expect((await a.post("/v1/me/age-declined")).status).toBe(500);
    expect(await count()).toBe(before);
    const user = await w.sql("select count(*)::int as n from auth.users where id = $1", [a.userId]);
    expect(user[0]?.n).toBe(1);
    expect((await a.post("/v1/me/age-declined")).status).toBe(204);
    expect(await count()).toBe(before + 1);
    expectError(await a.post("/v1/me/age-declined"), 401, "unauthenticated");
    expect(await count()).toBe(before + 1);
  });

  it("[contracts] is 409 profile_exists for a user who already has a profile, and nothing is deleted", async () => {
    const a = await w.signIn("me-adult");
    expectError(await a.post("/v1/me/age-declined"), 409, "profile_exists");
    const user = await w.sql("select count(*)::int as n from auth.users where id = $1", [a.userId]);
    expect(user[0]?.n).toBe(1);
  });

  it("is 401 without a token", async () => {
    const a = await w.signIn("me-anon", { profile: false });
    expectError(
      await a.post("/v1/me/age-declined", undefined, { token: null }),
      401,
      "unauthenticated",
    );
  });
});

describe("logs hold no personal data [FR-029]", () => {
  it("after driving the routes above with names, phones and emails, no captured log line contains them", async () => {
    const a = await w.signIn("me-log", {
      profile: { firstName: "Zelda", lastName: "Quillfeather", phone: "+14155550190" },
    });
    await a.patch("/v1/me", { lastName: "Quillfeather2", phone: "+14155550191" });
    await a.get("/v1/me");
    await w.createChild(a, {
      firstName: "Bartholomew",
      lastName: "Quillfeather",
      dateOfBirth: "2017-03-04",
    });
    const text = JSON.stringify(w.logs);
    for (const secret of [
      "Zelda",
      "Quillfeather",
      "Bartholomew",
      "+14155550190",
      "+14155550191",
      "2017-03-04",
      a.email,
      a.accessToken,
      a.pushToken,
    ]) {
      expect(text).not.toContain(secret);
    }
    const allowed = new Set([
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
    ]);
    for (const line of w.logs)
      for (const key of Object.keys(line)) expect(allowed.has(key), `log field ${key}`).toBe(true);
    expect(w.logs.some((l) => l.route === "/v1/me")).toBe(true);
  });
});
