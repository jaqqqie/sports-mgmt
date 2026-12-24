// areas: league, admin
/**
 * [051 A4, A5, A9] A league adds its clubs: who runs each, the invite for "someone else", what the league sees, the
 * limit of 50, and a club added while the league is being approved.
 */
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addClub,
  approvalOf,
  approve,
  giveClubAdmin,
  leagueUrl,
  limiterClock,
  membersOf,
  orgUrl,
  postClubInvite,
  postLeagueClub,
  startClub,
  startLeague,
  storedApproval,
  tag,
} from "./_approval-util.js";
import type { ApiResponse } from "./_harness.js";
import { expectError, tokenFromAdminInviteUrl } from "./_util.js";
import { createWorld, type PaymentsWorld, readStackEnv } from "./setup.js";

let w: PaymentsWorld;
beforeAll(async () => {
  w = await createWorld(limiterClock());
});
afterAll(async () => {
  await w.close();
});

const scene = async () => {
  const owner = await w.signIn("league-owner");
  return { owner, league: await startLeague(owner) };
};

describe("adding a club", () => {
  it("'I do' makes the league admin its admin; 'someone else' gives no role", async () => {
    const { owner, league } = await scene();
    const own = await addClub(owner, league.id, true);
    const theirs = await addClub(owner, league.id, false);
    expect((await owner.get(orgUrl(own.id))).status).toBe(200);
    expectError(await owner.get(orgUrl(theirs.id)), 404, "not_found");
    const members = await membersOf(owner, league.id);
    expect(members.find((m) => m.id === own.id)?.admin).toBeNull();
    expect(members.find((m) => m.id === theirs.id)).toMatchObject({
      name: theirs.name,
      admin: { state: "none" },
    });
    expect((await approvalOf(owner, "org", own.id))?.state).toBe("with_league");
  });

  it("a double tap makes one; the id can't be taken by another league", async () => {
    const a = await scene();
    const b = await scene();
    const id = randomUUID();
    const add = () => postLeagueClub(a.owner, a.league.id, "Once", false, id);
    const both = await Promise.all([add(), add()]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 201]);
    expect((await add()).status).toBe(200);
    expect((await membersOf(a.owner, a.league.id)).filter((m) => m.id === id)).toHaveLength(1);
    expectError(
      await postLeagueClub(b.owner, b.league.id, "Taken", true, id),
      422,
      "validation_failed",
    );
    expect(await membersOf(b.owner, b.league.id)).toEqual([]);
    expectError(await b.owner.get(orgUrl(id)), 404, "not_found");
  });

  it("is refused to another league's admin and to a parent", async () => {
    const a = await scene();
    const b = await scene();
    const parent = await w.signIn("parent");
    const club = await addClub(a.owner, a.league.id, false);
    for (const who of [b.owner, parent]) {
      expectError(await postLeagueClub(who, a.league.id, "Intruder", true), 404, "not_found");
      expectError(await postClubInvite(who, a.league.id, club.id, who.email), 404, "not_found");
      expectError(await who.patch(leagueUrl(a.league.id), { name: "Stolen" }), 404, "not_found");
      expectError(await who.patch(orgUrl(club.id), { name: "Stolen" }), 404, "not_found");
      expectError(
        await who.post(`${leagueUrl(a.league.id)}/send-again`, { name: "Stolen" }),
        404,
        "not_found",
      );
      expectError(
        await who.post(`${orgUrl(club.id)}/send-again`, { name: "Stolen" }),
        404,
        "not_found",
      );
    }
    // through their own league they can't reach it either
    expectError(
      await postClubInvite(b.owner, b.league.id, club.id, b.owner.email),
      404,
      "not_found",
    );
    expect((await membersOf(a.owner, a.league.id)).map((m) => m.name)).toEqual([club.name]);
  });
});

describe("inviting a club's admin", () => {
  it("shows the link once, replaces an earlier one, and ends once the club has had an admin", async () => {
    const { owner, league } = await scene();
    const club = await addClub(owner, league.id, false);
    const first = await w.signIn("first-pick");
    const second = await w.signIn("second-pick");

    const id = randomUUID();
    const sent = await postClubInvite(owner, league.id, club.id, first.email, id, "Fern First");
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    const firstToken = tokenFromAdminInviteUrl((sent.body as { inviteUrl: string }).inviteUrl);
    const replay = await postClubInvite(owner, league.id, club.id, first.email, id, "Fern First");
    expect(replay.status, JSON.stringify(replay.body)).toBe(200);
    expect(replay.body).toMatchObject({ replayed: true, inviteUrl: null });
    const invited = async () =>
      (await membersOf(owner, league.id)).find((m) => m.id === club.id)?.admin;
    expect(await invited()).toEqual({ state: "invited", inviteeName: "Fern First" });

    expectError(
      await postClubInvite(owner, league.id, club.id, "not-an-address"),
      422,
      "validation_failed",
    );
    await giveClubAdmin(owner, league.id, club.id, second);
    const stale = await first.post("/v1/admin-invites/accept", { token: firstToken });
    expect(stale.status).toBeGreaterThanOrEqual(400);
    expectError(await first.get(orgUrl(club.id)), 404, "not_found");

    expect((await second.get(orgUrl(club.id))).status).toBe(200);
    expect(await invited()).toBeNull();
    expectError(await owner.get(orgUrl(club.id)), 404, "not_found");
    expectError(await postClubInvite(owner, league.id, club.id, owner.email), 404, "not_found");
  });

  it("is refused for a club we made and for a club of no league", async () => {
    const { owner, league } = await scene();
    const ours = (
      await w.sql<{ id: string }>("select ops.create_org($1::uuid, $2) as id", [
        league.id,
        `Ours ${tag()}`,
      ])
    )[0]?.id as string;
    expect((await membersOf(owner, league.id)).find((m) => m.id === ours)?.admin).toBeNull();
    expectError(await postClubInvite(owner, league.id, ours, owner.email), 404, "not_found");
    const solo = await startClub(await w.signIn("solo"));
    expectError(await postClubInvite(owner, league.id, solo.id, owner.email), 404, "not_found");
  });
});

describe("inviting for a whole league", () => {
  it("more clubs than an ordinary admin's 20 invites a day", { timeout: 60_000 }, async () => {
    const { owner, league } = await scene();
    const club = await addClub(owner, league.id, false);
    for (let i = 0; i < 22; i++) {
      const res = await postClubInvite(owner, league.id, club.id, `pick-${i}@example.com`);
      expect(res.status, JSON.stringify(res.body)).toBe(201);
    }
  });
});

describe("fifty clubs", () => {
  it("the 51st is refused, also when two race for the 50th", { timeout: 60_000 }, async () => {
    const { owner, league } = await scene();
    await w.sql("select ops.create_org($1::uuid, 'Filler ' || g) from generate_series(1, 49) g", [
      league.id,
    ]);
    const res = await Promise.all([
      postLeagueClub(owner, league.id, "Fifty", false),
      postLeagueClub(owner, league.id, "Fifty too", false),
    ]);
    expect(res.map((r) => r.status).sort(), JSON.stringify(res.map((r) => r.body))).toEqual([
      201, 409,
    ]);
    expectError(res.find((r) => r.status === 409) as ApiResponse, 409, "club_limit");
    expectError(await postLeagueClub(owner, league.id, "One more", true), 409, "club_limit");
    const rows = await w.sql<{ n: number }>(
      "select count(*)::int as n from app.organization where league_id = $1::uuid",
      [league.id],
    );
    expect(rows[0]?.n).toBe(50);
  });
});

/** Waits until another session is blocked on a lock; false after about 5 s. */
async function someoneBlocked(): Promise<boolean> {
  for (let i = 0; i < 100; i++) {
    const rows = await w.sql<{ n: number }>(
      "select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock' and datname = current_database()",
    );
    if ((rows[0]?.n ?? 0) > 0) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}

async function onOtherConnection(run: (sql: postgres.Sql) => Promise<void>) {
  const sql = postgres(readStackEnv().dbUrl, { max: 1, prepare: false, onnotice: () => {} });
  try {
    await run(sql);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

describe("a club added while its league is being approved", () => {
  it("is approved when the approval is first", { timeout: 60_000 }, async () => {
    const { owner, league } = await scene();
    const id = randomUUID();
    let sent: Promise<ApiResponse> | undefined;
    await onOtherConnection(async (other) => {
      await other.begin(async (tx) => {
        await tx`select ops.approve('league', ${league.id}::uuid, ${league.name})`;
        sent = postLeagueClub(owner, league.id, "Late", false, id);
        expect(await someoneBlocked(), "adding waits for the approval").toBe(true);
      });
    });
    expect((await (sent as Promise<ApiResponse>)).status).toBe(201);
    expect(await storedApproval(w, "org", id)).toBe("approved");
  });

  it("holds the approval when the club is first: we never saw it", {
    timeout: 60_000,
  }, async () => {
    const { owner, league } = await scene();
    const id = randomUUID();
    let approved: Promise<void> | undefined;
    await onOtherConnection(async (other) => {
      await other.begin(async (tx) => {
        const claims = JSON.stringify({
          sub: owner.userId,
          session_id: owner.sessionId,
          role: "authenticated",
          aal: "aal1",
        });
        await tx`select set_config('request.jwt.claims', ${claims}, true)`;
        await tx`select app.add_league_club(${league.id}::uuid, ${id}::uuid, 'Early', false)`;
        approved = w
          .sql("select ops.approve('league', $1::uuid, $2)", [league.id, league.name])
          .then(() => {});
        // observed below; keeps a rejection from being reported as unhandled meanwhile
        approved.catch(() => {});
        expect(await someoneBlocked(), "approving waits for the new club").toBe(true);
      });
    });
    await expect(approved).rejects.toMatchObject({ code: "SM022" });
    expect(await storedApproval(w, "league", league.id)).toBe("waiting");
    expect(await storedApproval(w, "org", id)).toBe("waiting");
    await approve(w, "league", league.id, league.name);
    expect(await storedApproval(w, "org", id)).toBe("approved");
  });
});
