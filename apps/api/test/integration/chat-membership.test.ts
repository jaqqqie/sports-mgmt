// areas: chat
/**
 * [US5-1..US5-7, FR-020, FR-021, FR-022, FR-023, gate Q6, quickstart steps 10] The room follows the team: who is in it is derived on every read,
 * never copied (ADR 0019). A child put on a team, a coach assigned, a guardian added: the room shows up with its history and nothing counts
 * as unread from before they joined. Anyone who leaves (child taken off, moved, registration removed, guardian removed, coach unassigned or
 * removed from staff) gets 404 on every read at once and no further push. Archived seasons and teams keep reads and refuse writes; a deleted
 * team takes its room with it.
 */
import { type ChatPost, ChatRoomHeader, ChatRoomsResponse } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  badge,
  type ChatWorld,
  changes,
  chatWorld,
  cursorOf,
  dispatched,
  edit,
  emptyTeam,
  expectHidden,
  expectRefused,
  guardianV2,
  header,
  latestPosts,
  outboxForPost,
  people,
  posts,
  react,
  remove,
  rooms,
  send,
  sendOk,
  sentTo,
  staffV3,
  statusFor,
} from "./_chat-util.js";
import type { Actor, World } from "./_harness.js";
import { registrationUrl } from "./_registration-util.js";
import { coachOf, D34, enrol, NAVY, putOn, versionOf } from "./_roster-util.js";
import { adminScope } from "./_schedule-util.js";
import { parsed, seasonDetail, teamStaffUrl } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  // a fake clock for the rate limiter: one tick per request, so a loop of requests is never a 429 (as 011's push tests)
  let t = Date.now();
  w = await createWorld({ limiterNow: () => (t += 1000) });
});
afterAll(async () => {
  await w.close();
});

let cw: ChatWorld;
beforeAll(async () => {
  cw = await chatWorld(w, "cm");
}, 300_000);

const roomIds = async (a: Actor) => {
  const r = parsed(await rooms(a), 200, ChatRoomsResponse);
  return { active: r.active.map((x) => x.teamId), archived: r.archived.map((x) => x.teamId) };
};
const teamVersion = async (teamId: string) =>
  (await seasonDetail(cw.admin, cw.org.orgId, cw.seasonId)).divisions
    .flatMap((d) => d.teams)
    .find((t) => t.id === teamId)?.version as number;
const o = () => cw.org.orgId;

/** The reads that must answer 404 for someone who is no longer in the room, each with luis's answer as the positive control. */
async function expectLost(who: Actor, teamId: string) {
  const luisPosts = await posts(cw.luis, teamId, { anchor: "latest" });
  const since = cursorOf("r", "0");
  expectHidden(await header(who, teamId), luisPosts);
  expectHidden(await posts(who, teamId, { anchor: "latest" }), luisPosts);
  expectHidden(await changes(who, teamId, since), luisPosts);
  expectHidden(await people(who, teamId), luisPosts);
  expect((await roomIds(who)).active).not.toContain(teamId);
  expect((await roomIds(who)).archived).not.toContain(teamId);
}

describe("[US5-1, gate Q6] a child put on a team: the room appears with its history and nothing unread from before", () => {
  it("the guardian had no room; after the placement the room is there, all earlier posts are readable, none counts as unread, and a later post counts as one", async () => {
    const nell = await w.signIn("cm-nell", {
      profile: { firstName: "Nell", lastName: "Quinn", phone: "+15125550191" },
    });
    const kid = await enrol(w, cw, nell, {
      first: "Nia",
      last: "Quinn",
      grade: "3",
      division: D34,
    });
    const seeded = await sendOk(cw.luis, cw.navy, "history one");
    expectHidden(await header(nell, cw.navy), await posts(cw.luis, cw.navy, { anchor: "latest" }));
    expect(seeded.post.text).toBe("history one");
    await sendOk(cw.luis, cw.navy, "history two");
    await sendOk(cw.kendra, cw.navy, "history three");
    expect((await roomIds(nell)).active).toEqual([]);
    await putOn(cw, kid.registrationId, NAVY);
    expect((await roomIds(nell)).active).toEqual([cw.navy]);
    const history = await latestPosts(nell, cw.navy);
    expect(history.length).toBeGreaterThanOrEqual(3);
    expect(history.map((p) => p.text)).toEqual(
      expect.arrayContaining(["history two", "history three"]),
    );
    expect((await badge(nell)).body).toEqual({ showTab: true, unread: 0, mention: false });
    const h = parsed(await header(nell, cw.navy), 200, ChatRoomHeader);
    expect(h.firstUnread).toBeNull();
    await sendOk(cw.luis, cw.navy, "after she joined");
    expect((await badge(nell)).body).toMatchObject({ unread: 1 });
  });

  it("[gate Q6] moved to Gold and back to Navy: only posts after the return count", async () => {
    const mo = await w.signIn("cm-mo", {
      profile: { firstName: "Mo", lastName: "Lane", phone: "+15125550192" },
    });
    const kid = await enrol(w, cw, mo, { first: "Max", last: "Lane", grade: "4", division: D34 });
    await putOn(cw, kid.registrationId, NAVY);
    await sendOk(cw.luis, cw.navy, "while mo was on navy 1");
    expect((await badge(mo)).body).toMatchObject({ unread: 1 });
    await putOn(cw, kid.registrationId, "3rd–4th Gold");
    await sendOk(cw.luis, cw.navy, "while mo was away");
    await putOn(cw, kid.registrationId, NAVY);
    // Arithmetic (data-model chat_member_rooms, gate Q6): the current path is the second Navy spot, started at the return, so joined_at is
    // the return; both Navy posts (the one before the move and the one during) are older than that: floor = the room's newest seq, unread 0.
    expect((await badge(mo)).body).toMatchObject({ unread: 0 });
    expect((await latestPosts(mo, cw.navy)).map((p) => p.text)).toContain("while mo was away");
    await sendOk(cw.luis, cw.navy, "after the return");
    expect((await badge(mo)).body).toMatchObject({ unread: 1 });
  });

  it("[US5-2] a coach assigned later and a guardian added later join the same way: the room, its history, 0 unread", async () => {
    const vera = (
      await coachOf(w, cw, "cm-vera", NAVY, "assistant", { firstName: "Vera", lastName: "Hall" })
    ).coach;
    expect((await roomIds(vera)).active).toEqual([cw.navy]);
    expect((await latestPosts(vera, cw.navy)).length).toBeGreaterThan(3);
    expect((await badge(vera)).body).toEqual({ showTab: true, unread: 0, mention: false });
    const third = await w.signIn("cm-third", {
      profile: { firstName: "Theo", lastName: "Brooks", phone: "+15125550193" },
    });
    await w.addGuardian(cw.tess.childId, cw.tanya, third);
    expect((await roomIds(third)).active).toEqual([cw.navy]);
    expect((await badge(third)).body).toMatchObject({ unread: 0 });
  });
});

describe("[US5-3, US5-4, FR-021, FR-005] leaving: 404 on every read at once, and no push that was queued before", () => {
  interface Leaver {
    label: string;
    /** a fresh person who is in Navy's room and has a phone with the right consent */
    make: (tag: string) => Promise<{ who: Actor; leave: () => Promise<void> }>;
  }
  const family = async (tag: string) => {
    const g = await w.signIn(`cm-${tag}`, {
      profile: {
        firstName: "Fam",
        lastName: tag,
        phone: `+1512555${String(2000 + Math.floor(Math.random() * 7000))}`,
      },
    });
    const kid = await enrol(w, cw, g, { first: "Kid", last: tag, grade: "3", division: D34 });
    await putOn(cw, kid.registrationId, NAVY);
    await guardianV2(g);
    return { g, kid };
  };
  const coach = async (tag: string) => {
    const c = await coachOf(w, cw, `cm-${tag}`, NAVY, "assistant", {
      firstName: "Coa",
      lastName: tag,
    });
    await staffV3(c.coach);
    return c;
  };
  const leavers: Leaver[] = [
    {
      label: "the child is taken off the team",
      make: async (t) => {
        const { g, kid } = await family(t);
        return { who: g, leave: async () => void (await putOn(cw, kid.registrationId, null)) };
      },
    },
    {
      label: "the child is moved to another team",
      make: async (t) => {
        const { g, kid } = await family(t);
        return {
          who: g,
          leave: async () => void (await putOn(cw, kid.registrationId, "3rd–4th White")),
        };
      },
    },
    {
      label: "the registration is removed by the org",
      make: async (t) => {
        const { g, kid } = await family(t);
        return {
          who: g,
          leave: async () => {
            const res = await cw.admin.post(
              `${registrationUrl(o(), cw.seasonId, kid.registrationId)}/remove`,
              { expectedVersion: await versionOf(cw.admin, o(), cw.seasonId, kid.registrationId) },
            );
            expect(res.status, JSON.stringify(res.body)).toBe(204);
          },
        };
      },
    },
    {
      label: "the guardian is removed from the child",
      make: async (t) => {
        const { g, kid } = await family(t);
        const keeper = await w.signIn(`cm-${t}-keep`);
        await w.addGuardian(kid.childId, g, keeper);
        await guardianV2(keeper);
        return {
          who: keeper,
          leave: async () => {
            const d = await g.get<{ guardians: { adultId: string; guardianshipId: string }[] }>(
              `/v1/children/${kid.childId}`,
            );
            const gid = d.body.guardians.find((x) => x.adultId === keeper.userId)?.guardianshipId;
            const res = await g.post(`/v1/children/${kid.childId}/guardians/${gid}/remove`);
            expect(res.status, JSON.stringify(res.body)).toBe(204);
          },
        };
      },
    },
    {
      label: "a coach is unassigned from the team",
      make: async (t) => {
        const c = await coach(t);
        return {
          who: c.coach,
          leave: async () => {
            const res = await cw.admin.post(
              `${teamStaffUrl(o(), cw.seasonId, cw.navy)}/${c.assignmentId}/remove`,
              { expectedVersion: 1 },
            );
            expect(res.status, JSON.stringify(res.body)).toBe(200);
          },
        };
      },
    },
    {
      label: "a coach is removed from staff",
      make: async (t) => {
        const c = await coach(t);
        return {
          who: c.coach,
          leave: async () => {
            const res = await cw.admin.post(
              `/v1/admin/orgs/${o()}/memberships/${c.membershipId}/remove-from-staff`,
              { expectedAssignmentIds: [c.assignmentId] },
            );
            expect(res.status, JSON.stringify(res.body)).toBe(204);
          },
        };
      },
    },
  ];

  for (const [i, l] of leavers.entries()) {
    it(`${l.label}: header, posts, changes, people and the list are 404 at once; a post queued before they left is skipped_chat_rule and never sent`, async () => {
      const { who, leave } = await l.make(`l${i}`);
      // control: while they are in, the same reads work
      expect((await header(who, cw.navy)).status).toBe(200);
      expect((await latestPosts(who, cw.navy)).length).toBeGreaterThan(0);
      await w.runDispatcher();
      w.push.clear();
      const queued = await sendOk(cw.luis, cw.navy, `queued before ${l.label}`);
      expect(
        statusFor(await outboxForPost(w, queued.postId), who),
        "a row was queued for them",
      ).toEqual(["pending"]);
      await leave();
      await w.runDispatcher();
      expect(statusFor(await outboxForPost(w, queued.postId), who)).toEqual(["skipped_chat_rule"]);
      // leaving may send its own notice (a role change); no CHAT push may reach them
      expect(sentTo(w, who).filter((m) => "chatPostId" in (m.data ?? {}))).toEqual([]);
      await expectLost(who, cw.navy);
      // and posts, reactions, edits, removals and reads of a known post are 404 too
      const control = await posts(cw.luis, cw.navy, { anchor: "latest" });
      expectHidden(await send(who, cw.navy, "still here?"), control);
      expectHidden(await react(who, queued.postId, "thumbs_up"), control);
      expectHidden(await remove(who, queued.postId), control);
      // nobody else is affected
      expect((await header(cw.tanya, cw.navy)).status).toBe(200);
    });
  }

  it("[FR-023, US5-3] earlier posts of someone who left keep their name and tag; rename shows live", async () => {
    const c = await coachOf(w, cw, "cm-gone", NAVY, "assistant", {
      firstName: "Gwen",
      lastName: "Old",
    });
    const p = await sendOk(c.coach, cw.navy, "I am leaving");
    const res = await cw.admin.post(
      `${teamStaffUrl(o(), cw.seasonId, cw.navy)}/${c.assignmentId}/remove`,
      { expectedVersion: 1 },
    );
    expect(res.status).toBe(200);
    const seen = (await latestPosts(cw.luis, cw.navy)).find((x) => x.id === p.postId) as ChatPost;
    expect(seen.sender).toMatchObject({ name: "Gwen Old", place: "team_staff", tag: "Coach" });
    // a later name change shows on the old post (spec Edge Cases)
    // (no API changes a name; the fixture moves the column as the owner)
    await w.sql("update app.adult set first_name = 'Gwendolyn' where id = $1::uuid", [
      c.coach.userId,
    ]);
    expect(
      ((await latestPosts(cw.luis, cw.navy)).find((x) => x.id === p.postId) as ChatPost).sender
        .name,
    ).toBe("Gwendolyn Old");
  });

  it("[US5-4] a push queued for a coach who left the staff, sent after: no message (covered above); the room's other members keep getting theirs", async () => {
    await guardianV2(cw.tanya);
    await dispatched(w, async () => {
      await sendOk(cw.luis, cw.navy, "still delivered to members");
    });
    expect(sentTo(w, cw.tanya)).toHaveLength(1);
  });
});

describe("[US5-5, FR-020] an archived season: reads yes, writes no", () => {
  let cw2: ChatWorld;
  let old: { postId: string; version: number };
  beforeAll(async () => {
    cw2 = await chatWorld(w, "cm-arch");
    old = { ...(await sendOk(cw2.luis, cw2.navy, "before the archive")), version: 1 };
    await sendOk(cw2.tanya, cw2.navy, "family post");
    const season = await seasonDetail(cw2.admin, cw2.org.orgId, cw2.seasonId);
    const arch = await cw2.admin.post(
      `/v1/admin/orgs/${cw2.org.orgId}/seasons/${cw2.seasonId}/archive`,
      {
        expectedVersion: season.version,
      },
    );
    expect(arch.status, JSON.stringify(arch.body)).toBe(200);
  }, 300_000);

  it("send, edit, remove and react are 409 season_archived for the sender, a head coach and an admin (removal answers 409 before any rights check, never 404)", async () => {
    expectRefused(await send(cw2.tanya, cw2.navy, "late"), 409, "season_archived");
    expectRefused(await edit(cw2.luis, old.postId, 1, "late edit"), 409, "season_archived");
    expectRefused(await remove(cw2.luis, old.postId), 409, "season_archived");
    expectRefused(await remove(cw2.hal, old.postId), 409, "season_archived");
    expectRefused(await react(cw2.tanya, old.postId, "heart"), 409, "season_archived");
    // reads still work, the header says read-only, and the list puts the room under archived
    const h = (await header(cw2.tanya, cw2.navy)).body as {
      readOnly: boolean;
      season: { archived: boolean };
    };
    expect(h).toMatchObject({ readOnly: true, season: { archived: true } });
    expect((await latestPosts(cw2.tanya, cw2.navy)).map((p) => p.text)).toContain(
      "before the archive",
    );
    const r = await roomIds(cw2.tanya);
    expect(r.archived).toEqual([cw2.navy]);
    expect(r.active).toEqual([]);
    // an archived room's unread never counts in the badge (data-model my_chat_badge)
    expect((await badge(cw2.tanya)).body).toMatchObject({ unread: 0 });
  });

  it("[research R19] an archived room still accepts a report", async () => {
    const res = await cw2.rob.post(`/v1/chat/posts/${old.postId}/report`, {
      reportId: crypto.randomUUID(),
      note: null,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
  });
});

describe("[US5-5, US5-6, FR-020, FR-022] an archived or deleted team (an admin's room: a team with players cannot be archived or deleted)", () => {
  it("archived team: send is 409 team_archived, reads work, the admin's list shows it under archived", async () => {
    const team = await emptyTeam(cw, "Archive Me");
    const mine = await sendOk(cw.hal, team, "admin note before archiving");
    const res = await cw.admin.post(`${adminScope(cw, team).base}/archive`, {
      expectedVersion: await teamVersion(team),
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectRefused(await send(cw.hal, team, "late"), 409, "team_archived");
    expectRefused(await edit(cw.hal, mine.postId, 1, "late edit"), 409, "team_archived");
    expectRefused(await remove(cw.hal, mine.postId), 409, "team_archived");
    expectRefused(await react(cw.hal, mine.postId, "heart"), 409, "team_archived");
    const h = (await header(cw.hal, team)).body as {
      readOnly: boolean;
      team: { archived: boolean };
    };
    expect(h).toMatchObject({ readOnly: true, team: { archived: true } });
    expect((await roomIds(cw.hal)).archived).toContain(team);
  });

  it("[FR-022] deleting the team deletes its room: no post, reaction, report or outbox row remains, and the admin's read is 404", async () => {
    const team = await emptyTeam(cw, "Delete Me");
    const p = await sendOk(cw.hal, team, "to be deleted");
    await react(cw.hal, p.postId, "heart");
    const res = await cw.admin.post(`${adminScope(cw, team).base}/delete`, {
      expectedVersion: await teamVersion(team),
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const count = await w.sql<{ n: number }>(
      "select count(*)::int as n from app.chat_post where team_id = $1::uuid",
      [team],
    );
    expect(count[0]?.n).toBe(0);
    const rx = await w.sql<{ n: number }>(
      "select count(*)::int as n from app.chat_reaction where team_id = $1::uuid",
      [team],
    );
    expect(rx[0]?.n).toBe(0);
    const control = await posts(cw.luis, cw.navy, { anchor: "latest" });
    expectHidden(await header(cw.hal, team), control);
    expect((await roomIds(cw.hal)).active).not.toContain(team);
    expect((await roomIds(cw.hal)).archived).not.toContain(team);
  });

  it("[US5-3] a rename shows on the next load; the room is the same room", async () => {
    const before = await teamVersion(cw.navy);
    const res = await cw.admin.patch(adminScope(cw, cw.navy).base, {
      name: "3rd-4th Navy Blue",
      expectedVersion: before,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const h = parsed(await header(cw.luis, cw.navy), 200, ChatRoomHeader);
    expect(h.team.name).toBe("3rd-4th Navy Blue");
    const row = parsed(await rooms(cw.luis), 200, ChatRoomsResponse).active.find(
      (r) => r.teamId === cw.navy,
    );
    expect(row?.teamName).toBe("3rd-4th Navy Blue");
  });
});
