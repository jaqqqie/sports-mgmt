// areas: admin, league
/**
 * [051 A2, A8, A9] Starting a league or a club over HTTP: one Create makes one, however often it is sent; three may wait
 * per person, also when two race; the name can be corrected until approval, and a declined one sent again.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  approvalOf,
  approve,
  decline,
  type Kind,
  limiterClock,
  postClub,
  postLeague,
  startClub,
  startLeague,
  tag,
  urlOf,
} from "./_approval-util.js";
import type { Actor } from "./_harness.js";
import { expectError } from "./_util.js";
import { createWorld, type PaymentsWorld } from "./setup.js";

let w: PaymentsWorld;
beforeAll(async () => {
  w = await createWorld(limiterClock());
});
afterAll(async () => {
  await w.close();
});

const KINDS: [Kind, typeof postClub, string][] = [
  ["league", postLeague, "app.league"],
  ["org", postClub, "app.organization"],
];
const rowsWithId = async (table: string, id: string) =>
  (await w.sql<{ name: string }>(`select name from ${table} where id = $1::uuid`, [id])).length;

describe.each(KINDS)("starting a %s", (kind, post, table) => {
  it("makes the person its admin at once, waiting for our check", async () => {
    const me = await w.signIn("starter");
    const id = randomUUID();
    const name = `New ${tag()}`;
    const res = await post(me, name, id);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ id });
    expect(await approvalOf(me, kind, id)).toMatchObject({ state: "waiting", reason: null });
    const page = await me.get(urlOf(kind, id));
    expect(page.body).toMatchObject({ name });
    const other = await w.signIn("other");
    expectError(await other.get(urlOf(kind, id)), 404, "not_found");
  });

  it("a repeat and a double tap make one", async () => {
    const me = await w.signIn("tapper");
    const id = randomUUID();
    const name = `Twice ${tag()}`;
    const both = await Promise.all([post(me, name, id), post(me, name, id)]);
    expect(both.map((r) => r.status).sort(), JSON.stringify(both.map((r) => r.body))).toEqual([
      200, 201,
    ]);
    const again = await post(me, name, id);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body).toMatchObject({ id });
    expect(await rowsWithId(table, id)).toBe(1);
  });

  it("an id used by another person is refused and changes nothing", async () => {
    const me = await w.signIn("first");
    const you = await w.signIn("second");
    const id = randomUUID();
    const name = `Mine ${tag()}`;
    expect((await post(me, name, id)).status).toBe(201);
    expectError(await post(you, "Yours", id), 422, "validation_failed");
    expect(await rowsWithId(table, id)).toBe(1);
    expectError(await you.get(urlOf(kind, id)), 404, "not_found");
    expect((await me.get(urlOf(kind, id))).body).toMatchObject({ name });
  });

  it("needs a name, a sign-in and a profile", async () => {
    const me = await w.signIn("careful");
    expectError(await post(me, "   ", randomUUID()), 422, "validation_failed");
    expectError(await post(me, "x".repeat(101), randomUUID()), 422, "validation_failed");
    const anon = await me.request(
      "POST",
      kind === "league" ? "/v1/admin/leagues" : "/v1/admin/orgs",
      {
        token: null,
        json: { id: randomUUID(), name: "Anonymous" },
      },
    );
    expect(anon.status).toBe(401);
    const noProfile = await w.signIn("no-profile", { profile: false });
    expectError(await post(noProfile, "Early", randomUUID()), 409, "profile_required");
  });
});

describe("three may wait per person", () => {
  it("the 4th is refused, a league or a club; a decision frees a place", async () => {
    const me = await w.signIn("keen");
    const league = await startLeague(me);
    await startClub(me);
    const id = randomUUID();
    const third = await postClub(me, `Third ${tag()}`, id);
    expect(third.status).toBe(201);
    expectError(await postClub(me, "Fourth"), 409, "waiting_limit");
    expectError(await postLeague(me, "Fourth"), 409, "waiting_limit");
    expect((await postClub(me, "Third", id)).status, "a retry at the limit").toBe(200);
    await approve(w, "league", league.id, league.name);
    await startClub(me);
  });

  it("two Creates racing for the last place: one is made", { timeout: 60_000 }, async () => {
    for (let i = 0; i < 4; i++) {
      const me = await w.signIn("racer");
      await startLeague(me);
      await startClub(me);
      const res = await Promise.all([
        postClub(me, `Race ${tag()}`),
        postLeague(me, `Race ${tag()}`),
      ]);
      expect(res.map((r) => r.status).sort(), JSON.stringify(res.map((r) => r.body))).toEqual([
        201, 409,
      ]);
      expectError(res.find((r) => r.status === 409) as (typeof res)[number], 409, "waiting_limit");
    }
  });
});

describe.each(KINDS)("correcting a %s", (kind, _post, table) => {
  const start = (me: Actor) => (kind === "league" ? startLeague(me) : startClub(me));
  const nameOf = async (id: string) =>
    (await w.sql<{ name: string }>(`select name from ${table} where id = $1::uuid`, [id]))[0]?.name;

  it("its admin renames it until approval, nobody else at any time", async () => {
    const me = await w.signIn("renamer");
    const other = await w.signIn("meddler");
    const made = await start(me);
    expectError(await other.patch(urlOf(kind, made.id), { name: "Theirs" }), 404, "not_found");
    const res = await me.patch(urlOf(kind, made.id), { name: "Corrected" });
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    expect(await nameOf(made.id)).toBe("Corrected");
    await approve(w, kind, made.id, "Corrected");
    expectError(await me.patch(urlOf(kind, made.id), { name: "Later" }), 409, "already_approved");
    expect(await nameOf(made.id)).toBe("Corrected");
  });

  it("a declined one shows why, and is corrected and sent again", async () => {
    const me = await w.signIn("resender");
    const other = await w.signIn("meddler");
    const made = await start(me);
    const sendAgain = (who: Actor, name: string) =>
      who.post(`${urlOf(kind, made.id)}/send-again`, { name });
    expectError(await sendAgain(me, "Too early"), 422, "validation_failed");
    await decline(w, kind, made.id, "Use the full name");
    expect(await approvalOf(me, kind, made.id)).toMatchObject({
      state: "declined",
      reason: "Use the full name",
    });
    expectError(await sendAgain(other, "Theirs"), 404, "not_found");
    const res = await sendAgain(me, "The Full Name");
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    expect(await approvalOf(me, kind, made.id)).toMatchObject({ state: "waiting", reason: null });
    expect(await nameOf(made.id)).toBe("The Full Name");
    await approve(w, kind, made.id, "The Full Name");
    expectError(await sendAgain(me, "Again"), 409, "already_approved");
  });
});
