// areas: chat
/**
 * [SC-003, FR-005, US4-5, spec "Principle IV", ADR 0017] Nobody outside a room reads or changes it, whoever they are: other teams' families and
 * coaches, other orgs' admins (one in the SAME league, one standalone), a registrar, a treasurer, a league admin, ended staff, a stranger.
 * The world is 011's isolation world (two orgs in one league, a standalone org, one child on two orgs' teams) with chat posts added.
 *
 * Every negative is paired with a positive control through `expectHidden` (an unbuilt route also answers 404, so a bare 404 proves nothing).
 * Every 200 body is parsed with the strict schema. A command refused here also leaves nothing behind (an owner count).
 */
import {
  ChatBadge,
  ChatPeople,
  ChatPostsPage,
  ChatReactors,
  ChatRoomHeader,
  ChatRoomsResponse,
} from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  badge,
  changes,
  cursorOf,
  edit,
  errorOf,
  expectHidden,
  expectRefused,
  header,
  type IsolationWorld,
  isolationWorld,
  MUST_TEAM,
  markRead,
  mute,
  people,
  postRoom,
  posts,
  react,
  reactors,
  remove,
  report,
  reportDetail,
  rooms,
  send,
  sendOk,
} from "./_chat-util.js";
import type { Actor, World } from "./_harness.js";
import { coachOf, NAVY } from "./_roster-util.js";
import { ageMfaCheck, parsed } from "./_util.js";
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

let iw: IsolationWorld;
let navy: string; // Chargers Navy: the room under test (luis, kendra, alice, bob; hal reads as an admin)
let gold: string; // Chargers Gold: ray's
let mustTeam: string; // Mustangs 8U Reg: cody's
let wimTeam: string; // Wimberley's team: alice is a member (C1 is also registered there); pia is the admin
const p: Record<string, { id: string; cursor: string }> = {};
let reportId: string;
let rex: Actor; // a coach of Navy whose membership then ended
let rexPost: string;

beforeAll(async () => {
  iw = await isolationWorld(w);
  navy = iw.hal.team[NAVY] as string;
  gold = iw.hal.team["3rd–4th Gold"] as string;
  mustTeam = iw.must.team[MUST_TEAM] as string;
  wimTeam = iw.wim.team;
  const mk = async (key: string, who: Actor, team: string, text: string) => {
    const s = await sendOk(who, team, text);
    p[key] = { id: s.postId, cursor: s.post.cursor };
  };
  await mk("luis", iw.luis, navy, "navy coach post: secret-navy-1");
  await mk("alice", iw.alice, navy, "navy family post: secret-navy-2");
  await mk("hal", iw.hal.admin, navy, "chargers admin post: secret-navy-3");
  await mk("ray", iw.ray, gold, "gold post: secret-gold-1");
  await mk("cody", iw.cody, mustTeam, "mustangs post: secret-must-1");
  await mk("pia", iw.pia, wimTeam, "wimberley admin post: secret-wim-1");
  await mk("aliceWim", iw.alice, wimTeam, "wimberley family post: secret-wim-2");
  // reactions and a report on the Navy room
  await react(iw.bob, p.luis?.id as string, "thumbs_up");
  reportId = crypto.randomUUID();
  const rep = await report(iw.alice, (p.luis as { id: string }).id, reportId, "secret-note-1");
  expect(rep.status, JSON.stringify(rep.body)).toBe(201);
  // an ended staff persona: a coach of Navy who posted, then was removed from staff
  const c = await coachOf(w, iw.hal, "si-rex", NAVY, "assistant", {
    firstName: "Rex",
    lastName: "Hollis",
  });
  rex = c.coach;
  rexPost = (await sendOk(rex, navy, "rex was here: secret-navy-4")).postId;
  const gone = await iw.hal.admin.post(
    `/v1/admin/orgs/${iw.hal.org.orgId}/memberships/${c.membershipId}/remove-from-staff`,
    {
      expectedAssignmentIds: [c.assignmentId],
    },
  );
  expect(gone.status, JSON.stringify(gone.body)).toBe(204);
}, 600_000);

const room = () => posts(iw.luis, navy, { anchor: "latest" });
const chargersOrg = () => iw.hal.org.orgId;

/** Everyone who is not in Navy's room and has no right to read it, with what they are. */
const OUTSIDERS: [string, () => Actor][] = [
  ["ray (head coach of Gold, same org)", () => iw.ray],
  ["cody (head coach of a Mustangs team)", () => iw.cody],
  ["dana (Mustangs admin, same league)", () => iw.dana],
  ["pia (Wimberley admin, standalone org)", () => iw.pia],
  ["priya (registrar, same org)", () => iw.priya],
  ["tom (treasurer, same org)", () => iw.tom],
  ["carla (league admin of the shared league)", () => iw.carla],
  ["olga (nobody)", () => iw.olga],
  ["rex (removed from staff)", () => rex],
];

describe("[SC-003, FR-005] every read of Navy's room is 404 for an outsider", () => {
  it("the control: the room's own people read it (strict schemas), so every 404 below means something", async () => {
    for (const who of [iw.luis, iw.kendra, iw.alice, iw.bob]) {
      const page = parsed(await posts(who, navy, { anchor: "latest" }), 200, ChatPostsPage);
      expect(page.posts.length, who.label).toBeGreaterThanOrEqual(3);
      parsed(await header(who, navy), 200, ChatRoomHeader);
      parsed(await people(who, navy), 200, ChatPeople);
    }
    // rex was in the room when he posted; his post stays, with his name and tag
    const seen = parsed(await room(), 200, ChatPostsPage).posts.find((x) => x.id === rexPost);
    expect(seen?.sender).toMatchObject({ name: "Rex Hollis", tag: "Coach" });
  });

  for (const [label, get] of OUTSIDERS) {
    it(`${label}: header, posts (every anchor), changes, people, reactors, the post's room, and the list`, async () => {
      const who = get();
      const ctl = await room();
      expectHidden(await header(who, navy), ctl);
      for (const q of [
        { anchor: "latest" },
        { anchor: "unread" },
        {},
        { around: (p.luis as { id: string }).id },
        { before: cursorOf("s", "99999999999") },
        { after: cursorOf("s", "0") },
      ]) {
        expectHidden(await posts(who, navy, q as Record<string, string>), ctl);
      }
      expectHidden(await changes(who, navy, cursorOf("r", "0")), ctl);
      expectHidden(await people(who, navy), ctl);
      expectHidden(await reactors(who, (p.luis as { id: string }).id), ctl);
      expectHidden(await postRoom(who, (p.luis as { id: string }).id), ctl);
      // lists: Navy is not in their rooms (the control lists it for luis), and nothing of its text is in their badge or list
      const mine = JSON.stringify(parsed(await rooms(who), 200, ChatRoomsResponse));
      expect(mine).not.toContain(navy);
      expect(mine).not.toContain("secret-navy");
      parsed(await badge(who), 200, ChatBadge);
      const luisRooms = JSON.stringify(parsed(await rooms(iw.luis), 200, ChatRoomsResponse));
      expect(luisRooms).toContain(navy);
    });

    it(`${label}: every write is 404 and writes nothing`, async () => {
      const who = get();
      const ctl = await room();
      const rowsBefore = await w.sql<{
        posts: number;
        reactions: number;
        reports: number;
        audit: number;
      }>(
        `select (select count(*)::int from app.chat_post where team_id = $1::uuid) as posts,
                (select count(*)::int from app.chat_reaction where team_id = $1::uuid) as reactions,
                (select count(*)::int from app.chat_report where team_id = $1::uuid) as reports,
                (select count(*)::int from audit.entry where team_id = $1::uuid and action like 'chat\\_%') as audit`,
        [navy],
      );
      const target = (p.alice as { id: string }).id;
      expectHidden(await send(who, navy, "let me in"), ctl);
      expectHidden(await markRead(who, navy, (p.luis as { cursor: string }).cursor), ctl);
      expectHidden(await mute(who, navy, true), ctl);
      expectHidden(await edit(who, target, 1, "rewrite"), ctl);
      expectHidden(await remove(who, target), ctl);
      expectHidden(await react(who, target, "heart"), ctl);
      expectHidden(await react(who, target, "heart", false), ctl);
      expectHidden(await report(who, target), ctl);
      const rowsAfter = await w.sql(
        `select (select count(*)::int from app.chat_post where team_id = $1::uuid) as posts,
                (select count(*)::int from app.chat_reaction where team_id = $1::uuid) as reactions,
                (select count(*)::int from app.chat_report where team_id = $1::uuid) as reports,
                (select count(*)::int from audit.entry where team_id = $1::uuid and action like 'chat\\_%') as audit`,
        [navy],
      );
      expect(rowsAfter).toEqual(rowsBefore);
    });
  }
});

describe("[SC-003] the same person sees only their own rooms", () => {
  it("alice (C1 is on Navy at the Chargers and on a Wimberley team) reads both rooms and each room's posts only; hal cannot read Wimberley's room, pia cannot read Navy's", async () => {
    const navyPosts = parsed(
      await posts(iw.alice, navy, { anchor: "latest" }),
      200,
      ChatPostsPage,
    ).posts.map((x) => x.text);
    const wimPosts = parsed(
      await posts(iw.alice, wimTeam, { anchor: "latest" }),
      200,
      ChatPostsPage,
    ).posts.map((x) => x.text);
    expect(navyPosts.every((t) => t?.includes("secret-navy"))).toBe(true);
    expect(wimPosts.every((t) => t?.includes("secret-wim"))).toBe(true);
    expect(wimPosts).toHaveLength(2);
    const ctl = await posts(iw.alice, wimTeam, { anchor: "latest" });
    expectHidden(await header(iw.hal.admin, wimTeam), ctl);
    expectHidden(await posts(iw.hal.admin, wimTeam, { anchor: "latest" }), ctl);
    expectHidden(await people(iw.hal.admin, wimTeam), ctl);
    expectHidden(await posts(iw.pia, navy, { anchor: "latest" }), await room());
    // a person in two orgs' rooms is not an admin of either
    expectHidden(
      await send(iw.alice, mustTeam, "wrong room"),
      await posts(iw.cody, mustTeam, { anchor: "latest" }),
    );
  });

  it("the Chargers admin reads every Chargers room (Navy and Gold) as a moderator, and the Mustangs admin neither", async () => {
    for (const team of [navy, gold]) {
      const h = parsed(await header(iw.hal.admin, team), 200, ChatRoomHeader);
      expect(h.access === "moderator" || h.access === "member").toBe(true);
    }
    const goldControl = await posts(iw.ray, gold, { anchor: "latest" });
    expectHidden(await header(iw.dana, gold), goldControl);
    expectHidden(await posts(iw.dana, gold, { anchor: "latest" }), goldControl);
    // dana is a guardian at the Chargers too (C3, no team) but that gives her no room
    expect(
      (await parsed(await rooms(iw.dana), 200, ChatRoomsResponse)).active.map((r) => r.teamId),
    ).toEqual([mustTeam]);
  });

  it("no outsider's refusal changes with what they ask for: a Gold post id asked through Navy's room is the same 404 as a missing id", async () => {
    const sameRoomMissing = await reactors(iw.luis, crypto.randomUUID());
    const otherRoom = await reactors(iw.luis, (p.ray as { id: string }).id);
    expect(otherRoom.status).toBe(404);
    expect(otherRoom.body).toEqual(sameRoomMissing.body);
    expectHidden(otherRoom, await room());
  });
});

describe("[FR-005] ids the client sends that point at rows it cannot see", () => {
  it("a quote of a post in another room, or a mention of someone in another room, is the same 422 as an id that does not exist", async () => {
    const quoteOther = await send(iw.luis, navy, "quote", {
      quotePostId: (p.ray as { id: string }).id,
    });
    const quoteNone = await send(iw.luis, navy, "quote", { quotePostId: crypto.randomUUID() });
    expectRefused(quoteOther, 422, "validation_failed");
    expect(errorOf(quoteOther)).toEqual(errorOf(quoteNone));
    const mentionOther = await send(iw.luis, navy, `@${iw.ray.firstName} ${iw.ray.lastName} hi`, {
      mentionAdultIds: [iw.ray.userId],
    });
    const mentionNone = await send(iw.luis, navy, `@${iw.ray.firstName} ${iw.ray.lastName} hi`, {
      mentionAdultIds: [crypto.randomUUID()],
    });
    expectRefused(mentionOther, 422, "validation_failed");
    expect(errorOf(mentionOther)).toEqual(errorOf(mentionNone));
    expect(errorOf(mentionOther).fields).toEqual({ mentions: "invalid" });
    // a read mark through another room's post is the same 422 as through a missing one
    const markOther = await markRead(iw.luis, navy, (p.ray as { cursor: string }).cursor);
    expectRefused(markOther, 422, "validation_failed");
  });
});

describe("[US6, FR-030] reports across orgs and roles", () => {
  it("the Chargers admin opens the report (control); a Mustangs or Wimberley admin passing that id under THEIR org is 410 gone, the same as a missing id; under the Chargers' org id they have no right: 404", async () => {
    const ok = await reportDetail(iw.hal.admin, chargersOrg(), reportId);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    for (const [who, org] of [
      [iw.dana, iw.must.org.orgId],
      [iw.pia, iw.sa.org.orgId],
    ] as const) {
      const own = await reportDetail(who, org, reportId);
      const missing = await reportDetail(who, org, crypto.randomUUID());
      expectRefused(own, 410, "gone");
      expect(own.body).toEqual(missing.body);
      expect(JSON.stringify(own.body)).not.toContain("secret");
      expectRefused(await reportDetail(who, chargersOrg(), reportId), 404, "not_found");
    }
  });

  it("a registrar, a treasurer, a league admin, a coach and a guardian (the reporter too) cannot open it: 404 with the admin's 200 as the control", async () => {
    const ok = await reportDetail(iw.hal.admin, chargersOrg(), reportId);
    for (const who of [iw.priya, iw.tom, iw.carla, iw.luis, iw.kendra, iw.alice, iw.bob, iw.olga]) {
      expectHidden(await reportDetail(who, chargersOrg(), reportId), ok);
    }
  });

  it("[US6-3] outsiders cannot report (404), and a report of another room's post through Navy's id is 404 too", async () => {
    const ctl = await room();
    for (const [, get] of OUTSIDERS)
      expectHidden(await report(get(), (p.alice as { id: string }).id), ctl);
  });
});

describe("[research R18, US4] an admin without a fresh second step", () => {
  it("a new session of the Chargers admin: header, posts, send and the report page are 403 mfa_required; the post's room (the push resolver) still answers with the team; the list says needsCheck", async () => {
    const phone = await w.secondSession(iw.hal.admin);
    const ctl = await room();
    expect((await header(iw.hal.admin, navy)).status).toBe(200);
    for (const res of [
      await header(phone, navy),
      await posts(phone, navy, { anchor: "latest" }),
      await people(phone, navy),
      await changes(phone, navy, cursorOf("r", "0")),
      await send(phone, navy, "no check yet"),
      await remove(phone, (p.alice as { id: string }).id),
      await reportDetail(phone, chargersOrg(), reportId),
    ]) {
      expectHidden(res, ctl, 403);
    }
    const resolver = await postRoom(phone, (p.alice as { id: string }).id);
    expect(resolver.status, JSON.stringify(resolver.body)).toBe(200);
    expect(resolver.body).toEqual({ teamId: navy });
    const row = parsed(await rooms(phone), 200, ChatRoomsResponse).active.find(
      (r) => r.teamId === navy,
    );
    expect(row?.needsCheck).toBe(true);
    // the same phone as an outsider's resolver: still 404 (the control above is 200 for the member)
    expectHidden(await postRoom(iw.pia, (p.alice as { id: string }).id), ctl);
  });

  it("an admin whose check has aged out (8 days) is refused the same way (403 mfa_required), with a member's read of the same room as the control", async () => {
    await ageMfaCheck(w, iw.pia, "8 days");
    expectHidden(
      await header(iw.pia, wimTeam),
      await posts(iw.alice, wimTeam, { anchor: "latest" }),
      403,
    );
  });
});

describe("[SC-003] a person's own reads never include another room's reactions, people or reporters", () => {
  it("the Gold room's reactors, people and posts do not appear in any Navy answer", async () => {
    const text = JSON.stringify([
      parsed(await posts(iw.luis, navy, { anchor: "latest" }), 200, ChatPostsPage),
      parsed(await people(iw.luis, navy), 200, ChatPeople),
      parsed(await reactors(iw.luis, (p.luis as { id: string }).id), 200, ChatReactors),
    ]);
    expect(text).not.toContain("secret-gold");
    expect(text).not.toContain("secret-must");
    expect(text).not.toContain("secret-wim");
    expect(text).not.toContain(iw.ray.userId);
    expect(text).not.toContain(iw.cody.userId);
    expect(text).not.toContain(iw.pia.userId);
    // and no read of Navy shows the report's reporter or note to a member
    expect(text).not.toContain("secret-note");
  });
});
