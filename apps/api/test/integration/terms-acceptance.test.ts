// areas: auth
/**
 * 058: POST /v1/me/terms-acceptance records that the caller agreed to a version of the terms (Principle VII):
 * one row per adult and version, known versions only, readable by that adult only.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import { expectError } from "./_util.js";
import { createWorld, readStackEnv } from "./setup.js";

const PATH = "/v1/me/terms-acceptance";
const VERSION = "account.terms.placeholder.v1";

let w: World;
let db: postgres.Sql;
beforeAll(async () => {
  w = await createWorld();
  db = postgres(readStackEnv().dbUrl, { max: 1, prepare: false, onnotice: () => {} });
});
afterAll(async () => {
  await db.end();
  await w.close();
});

const rowsOf = (actor: Actor) =>
  w.sql<{ terms_version: string; accepted_at: Date }>(
    "select terms_version, accepted_at from app.terms_acceptance where adult_id = $1",
    [actor.userId],
  );

/** The adult ids `actor` can read, as the database sees their request (there is no read route). */
async function readableBy(actor: Actor): Promise<string[]> {
  const claims = JSON.stringify({
    sub: actor.userId,
    role: "authenticated",
    session_id: actor.sessionId,
    aal: "aal1",
  });
  return db.begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${claims}, true)`;
    await tx`set local role authenticated`;
    const rows = await tx<{ adult_id: string }[]>`select adult_id from app.terms_acceptance`;
    return rows.map((r) => r.adult_id);
  });
}

describe("POST /v1/me/terms-acceptance", () => {
  it("answers 204 and writes one row with the version and the time", async () => {
    const a = await w.signIn("terms-a");
    const before = Date.now();
    const res = await a.post(PATH, { version: VERSION });
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    const rows = await rowsOf(a);
    expect(rows.map((r) => r.terms_version)).toEqual([VERSION]);
    const at = new Date(rows[0]?.accepted_at as Date).getTime();
    expect(Math.abs(at - before)).toBeLessThan(60_000);
  });

  it("can be repeated and still holds one row", async () => {
    const a = await w.signIn("terms-repeat");
    expect((await a.post(PATH, { version: VERSION })).status).toBe(204);
    expect((await a.post(PATH, { version: VERSION })).status).toBe(204);
    expect(await rowsOf(a)).toHaveLength(1);
  });

  it("refuses a version it does not know, or none, and writes nothing", async () => {
    const a = await w.signIn("terms-unknown");
    expectError(await a.post(PATH, { version: "account.terms.v99" }), 422, "validation_failed");
    expectError(await a.post(PATH, {}), 422, "validation_failed");
    expect(await rowsOf(a)).toHaveLength(0);
  });

  it("needs a profile", async () => {
    const a = await w.signIn("terms-noprofile", { profile: false });
    expectError(await a.post(PATH, { version: VERSION }), 409, "profile_required");
    expect(await rowsOf(a)).toHaveLength(0);
    const made = await a.post("/v1/me/profile", {
      firstName: "Terry",
      lastName: "Late",
      phone: "+15125550194",
      isAdult: true,
      ageAttestationVersion: "age18.v1",
    });
    expect(made.status).toBe(201);
    expect((await a.post(PATH, { version: VERSION })).status).toBe(204);
    expect(await rowsOf(a)).toHaveLength(1);
  });

  it("does not let another adult see the row", async () => {
    const a = await w.signIn("terms-owner");
    const b = await w.signIn("terms-other");
    expect((await a.post(PATH, { version: VERSION })).status).toBe(204);
    expect(await readableBy(a)).toEqual([a.userId]);
    expect(await readableBy(b)).toEqual([]);
  });
});
