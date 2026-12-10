// areas: chat, notices
/**
 * [SC-001, SC-004, FR-016, FR-019, FR-021, US3-2, US2-4, Principle VII, ADR 0008 amended] Push for chat posts, through the real dispatcher with
 * the fake sender. A post makes no notice; it queues `push_outbox` rows keyed by the post, and every rule is applied at send (the claim):
 *  - one push per other member and per admin who has posted, none to the sender;
 *  - none to a muted member, unless the post mentions them, and then exactly one;
 *  - none to someone whose screen has the room open (a live `chat_viewer` row), none to someone who has left;
 *  - the message is `{ v: 1, chatPostId }` with the constant body and no `interruptionLevel`;
 *  - an edit pushes only the adults it newly mentions; reactions push nothing.
 */
import { PUSH_BODY, PushMessage } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  adminV2,
  type ChatWorld,
  changes,
  chatWorld,
  cursorOf,
  dispatched,
  edit,
  fullName,
  guardianV2,
  mute,
  outboxForPost,
  react,
  remove,
  sendOk,
  sentTo,
  staffV3,
  statusFor,
} from "./_chat-util.js";
import type { Actor, World } from "./_harness.js";
import { D34, enrol, NAVY, putOn } from "./_roster-util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  let t = Date.now();
  w = await createWorld({ limiterNow: () => (t += 1000) });
});
afterAll(async () => {
  await w.close();
});

let cw: ChatWorld;
const newbies: Actor[] = [];
beforeAll(async () => {
  cw = await chatWorld(w, "cpu");
  for (const g of [cw.tanya, cw.rob, cw.gail]) await guardianV2(g);
  for (const c of [cw.luis, cw.kendra, cw.ray]) await staffV3(c);
  for (const a of [cw.hal, cw.marcus, cw.ida]) await adminV2(a);
}, 300_000);

const everyone = (): Actor[] => [
  cw.luis,
  cw.kendra,
  cw.ray,
  cw.tanya,
  cw.rob,
  cw.gail,
  cw.hal,
  cw.marcus,
  cw.ida,
  ...newbies,
];
/** Who got at least one message, by label. */
const recipients = (): string[] =>
  everyone()
    .filter((a) => sentTo(w, a).length > 0)
    .map((a) => a.label)
    .sort();
const labels = (...a: Actor[]) => a.map((x) => x.label).sort();
const countFor = (a: Actor) => sentTo(w, a).length;

describe("[SC-001, FR-016, FR-019] who is sent a push for a post, and what is in it", () => {
  it("a coach's post: one push each to the other coach and both guardians; none to the sender, other teams, or admins who have not posted", async () => {
    let id = "";
    await dispatched(w, async () => {
      id = (await sendOk(cw.luis, cw.navy, "Practice moves to 6")).postId;
    });
    expect(recipients()).toEqual(labels(cw.kendra, cw.tanya, cw.rob));
    for (const a of [cw.kendra, cw.tanya, cw.rob]) expect(countFor(a), a.label).toBe(1);
    for (const m of w.push.messages) {
      expect(PushMessage.safeParse(m).success).toBe(true);
      expect(m.body).toBe(PUSH_BODY);
      expect(m.data).toEqual({ v: 1, chatPostId: id });
      expect(m).not.toHaveProperty("interruptionLevel");
      // nothing of the post, the team or a name in anything the phone is sent
      const text = JSON.stringify(m);
      for (const secret of ["Practice", "Ortega", "Luis", "Navy", cw.navy])
        expect(text).not.toContain(secret);
    }
  });

  it("[T103, FR-027, SC-004] a burst of three posts is three pushes per member, and the provider sees only the constant body", async () => {
    const ids: string[] = [];
    await dispatched(w, async () => {
      for (const t of ["Burst one", "Burst two", "Burst three"])
        ids.push((await sendOk(cw.luis, cw.navy, t)).postId);
    });
    expect(recipients()).toEqual(labels(cw.kendra, cw.tanya, cw.rob));
    for (const a of [cw.kendra, cw.tanya, cw.rob]) {
      expect(countFor(a), a.label).toBe(3);
      const got = sentTo(w, a).map((m) => (m.data as { chatPostId: string }).chatPostId);
      expect(got.sort()).toEqual([...ids].sort());
    }
    for (const m of w.push.messages) {
      expect(m.body).toBe(PUSH_BODY);
      const text = JSON.stringify(m);
      for (const secret of ["Burst", "Ortega", "Luis", "Navy"]) expect(text).not.toContain(secret);
    }
  });

  it("[FR-019] the post makes no notice for anyone (the Activity tab stays quiet)", async () => {
    const before = await w.sql<{ n: number }>(
      "select count(*)::int as n from app.notice where team_id = $1::uuid",
      [cw.navy],
    );
    await sendOk(cw.luis, cw.navy, "No notice please");
    const after = await w.sql<{ n: number }>(
      "select count(*)::int as n from app.notice where team_id = $1::uuid",
      [cw.navy],
    );
    expect(after[0]?.n).toBe(before[0]?.n);
  });

  it("[FR-003, US4] an admin who has posted is a recipient from then on (admin_notices); admins who have not posted still are not; the admin's own post pushes everyone else", async () => {
    await dispatched(w, async () => {
      await sendOk(cw.hal, cw.navy, "Admin here: welcome everyone");
    });
    expect(recipients()).toEqual(labels(cw.luis, cw.kendra, cw.tanya, cw.rob));
    await dispatched(w, async () => {
      await sendOk(cw.luis, cw.navy, "Thanks admin");
    });
    expect(recipients()).toEqual(labels(cw.hal, cw.kendra, cw.tanya, cw.rob));
    expect(countFor(cw.marcus) + countFor(cw.ida)).toBe(0);
  });

  it("reactions push nothing and queue nothing", async () => {
    const p = await sendOk(cw.luis, cw.navy, "React to this");
    await w.runDispatcher();
    const before = await w.sql<{ n: number }>(
      "select count(*)::int as n from app.push_outbox where chat_post_id is not null",
    );
    w.push.clear();
    await react(cw.tanya, p.postId, "thumbs_up");
    await react(cw.rob, p.postId, "heart");
    await w.runDispatcher();
    expect(w.push.messages).toEqual([]);
    const after = await w.sql<{ n: number }>(
      "select count(*)::int as n from app.push_outbox where chat_post_id is not null",
    );
    expect(after[0]?.n).toBe(before[0]?.n);
  });
});

describe("[US1-10, US3-2, FR-018] Mute and mentions", () => {
  it("a muted member gets nothing; a post that mentions them gets exactly one push (not two); an unmuted member who is mentioned also gets exactly one", async () => {
    expect((await mute(cw.rob, cw.navy, true)).status).toBe(204);
    await dispatched(w, async () => {
      await sendOk(cw.luis, cw.navy, "plain post while rob is muted");
    });
    expect(countFor(cw.rob)).toBe(0);
    expect(countFor(cw.tanya)).toBe(1);
    await dispatched(w, async () => {
      await sendOk(
        cw.luis,
        cw.navy,
        `Both of you please read. @${fullName(cw.rob)} @${fullName(cw.tanya)}`,
        {
          mentionAdultIds: [cw.rob.userId, cw.tanya.userId],
        },
      );
    });
    expect(countFor(cw.rob), "muted but mentioned").toBe(1);
    expect(countFor(cw.tanya), "member and mentioned: one, not two").toBe(1);
    expect(countFor(cw.kendra)).toBe(1);
    expect((await mute(cw.rob, cw.navy, false)).status).toBe(204);
  });

  it("[US2-4] an edit pushes only the adults it newly mentions; an edit that adds nobody, or repeats a mention, pushes nobody; reactions and edits never re-push the others", async () => {
    const p = await sendOk(cw.luis, cw.navy, "Bring a snack");
    await w.runDispatcher();
    w.push.clear();
    await edit(cw.luis, p.postId, 1, `Bring a snack @${fullName(cw.tanya)}`, [cw.tanya.userId]);
    await w.runDispatcher();
    expect(recipients()).toEqual(labels(cw.tanya));
    expect(countFor(cw.tanya)).toBe(1);
    w.push.clear();
    await edit(cw.luis, p.postId, 2, `Bring two snacks @${fullName(cw.tanya)}`, [cw.tanya.userId]);
    await w.runDispatcher();
    expect(w.push.messages, "the same mention again: nobody is newly mentioned").toEqual([]);
    await edit(
      cw.luis,
      p.postId,
      3,
      `Bring two snacks @${fullName(cw.tanya)} @${fullName(cw.rob)}`,
      [cw.tanya.userId, cw.rob.userId],
    );
    await w.runDispatcher();
    expect(recipients()).toEqual(labels(cw.rob));
    for (const m of w.push.messages) expect(m.data).toEqual({ v: 1, chatPostId: p.postId });
  });
});

describe("[research R5, FR-021] presence and leaving: decided at send, not at queue time", () => {
  it("someone with the room open (a live viewer row, kept fresh by polling /changes) gets no push, and only the claim decides: the row is skipped_chat_rule; once the row expires they are sent again", async () => {
    const viewer = crypto.randomUUID();
    expect((await changes(cw.tanya, cw.navy, cursorOf("r", "0"), viewer)).status).toBe(200);
    let id = "";
    await dispatched(w, async () => {
      id = (await sendOk(cw.luis, cw.navy, "Tanya is looking right now")).postId;
    });
    expect(countFor(cw.tanya)).toBe(0);
    expect(countFor(cw.rob)).toBe(1);
    expect(statusFor(await outboxForPost(w, id), cw.tanya)).toEqual(["skipped_chat_rule"]);
    // 35 seconds pass: the fixture moves the row's expiry back (as 011 moves clocks)
    await w.sql(
      "update app.chat_viewer set expires_at = now() - interval '1 second' where id = $1::uuid",
      [viewer],
    );
    await dispatched(w, async () => {
      await sendOk(cw.luis, cw.navy, "Tanya has closed the room");
    });
    expect(countFor(cw.tanya)).toBe(1);
  });

  it("someone who left between the send and the claim gets nothing (skipped_chat_rule); the others still do", async () => {
    // a guardian who joins now and has a phone
    const vic = await w.signIn("cpu-vic", {
      profile: { firstName: "Vic", lastName: "Stone", phone: "+15125550199" },
    });
    newbies.push(vic);
    const kid = await enrol(w, cw, vic, {
      first: "Vin",
      last: "Stone",
      grade: "3",
      division: D34,
    });
    await putOn(cw, kid.registrationId, NAVY);
    await guardianV2(vic);
    await w.runDispatcher();
    w.push.clear();
    const p = await sendOk(cw.luis, cw.navy, "Vic will not see this");
    expect(statusFor(await outboxForPost(w, p.postId), vic)).toEqual(["pending"]);
    await putOn(cw, kid.registrationId, null);
    await w.runDispatcher();
    // taking the child off the team sends Vic that notice's own push; only chat pushes are counted here
    expect(sentTo(w, vic).filter((m) => "chatPostId" in m.data)).toHaveLength(0);
    expect(statusFor(await outboxForPost(w, p.postId), vic)).toEqual(["skipped_chat_rule"]);
    expect(countFor(cw.tanya)).toBe(1);
  });

  it("a post removed before the claim is not sent to anyone (skipped_chat_rule)", async () => {
    await w.runDispatcher();
    w.push.clear();
    const p = await sendOk(cw.luis, cw.navy, "Oops, wrong chat");
    expect((await remove(cw.luis, p.postId)).status).toBe(200);
    await w.runDispatcher();
    expect(w.push.messages).toEqual([]);
    const rows = await outboxForPost(w, p.postId);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.status === "skipped_chat_rule")).toBe(true);
  });

  it("a team's other family is never sent Navy's posts (Gold's guardian, Gold's coach)", async () => {
    await dispatched(w, async () => {
      await sendOk(cw.luis, cw.navy, "Navy only");
    });
    expect(countFor(cw.gail)).toBe(0);
    expect(countFor(cw.ray)).toBe(0);
  });
});
