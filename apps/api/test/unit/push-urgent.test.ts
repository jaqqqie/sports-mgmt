/**
 * [FR-015, FR-016, ADR 0008, contracts/api.md "Push (changed)"] `buildPushMessage` and urgency:
 *  - `urgent: true` adds exactly `interruptionLevel: "time-sensitive"` to the message and nothing else changes;
 *  - `urgent: false` or absent leaves the 006 message byte for byte (no `interruptionLevel` key, same key order);
 *  - every notice kind, the eight schedule kinds included, gets `pushBodyFor(kind)`, urgent or not;
 *  - nothing but the token, notice id, kind and the urgent flag is read from the input.
 * Run by explicit path while `test/unit/push-urgent.test.ts` is excluded (stage-4 note in `vitest.config.ts`): `urgent` is not in the
 * builder's input yet, so the urgent message has no `interruptionLevel`; the eight kinds are not in `NOTICE_KINDS` yet.
 */
import {
  NOTICE_KINDS,
  PUSH_BODIES,
  PUSH_BODY,
  PushMessage,
  pushBodyFor,
  STAFF_PUSH_BODIES,
} from "@sm/contracts";
import { describe, expect, it } from "vitest";
import { buildPushMessage } from "../../src/push/build-message.js";

const NOTICE = "3f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6b";
const TOKEN = "ExponentPushToken[abcDEF123_-xyz]";
const SCHEDULE_KINDS = [
  "schedule_event_added",
  "schedule_event_changed",
  "schedule_event_cancelled",
  "schedule_event_removed",
  "staff_schedule_event_added",
  "staff_schedule_event_changed",
  "staff_schedule_event_cancelled",
  "staff_schedule_event_removed",
] as const;
const STAFF_SCHEDULE_KINDS = [
  "staff_schedule_event_added",
  "staff_schedule_event_changed",
  "staff_schedule_event_cancelled",
  "staff_schedule_event_removed",
] as const;

/** What 006 sent for a notice of `kind` (the pre-011 message, written out: the reference for "byte-identical"). */
const reference = (body: string) => ({
  to: TOKEN,
  title: "Sports",
  body,
  data: { v: 1, noticeId: NOTICE },
  sound: "default",
  priority: "high",
  ttl: 604800,
  channelId: "notices",
});

describe("[FR-015] urgent adds exactly interruptionLevel: time-sensitive", () => {
  it("urgent: true, on a guardian kind and a staff kind: the reference message plus the one key", () => {
    for (const [kind, body] of [
      ["schedule_event_cancelled", PUSH_BODY],
      ["staff_schedule_event_cancelled", STAFF_PUSH_BODIES.staff_schedule_event_cancelled],
    ] as const) {
      const msg = buildPushMessage({
        to: TOKEN,
        title: "Sports",
        subject: { kind: "notice", noticeId: NOTICE, noticeKind: kind, urgent: true },
      });
      expect(msg).toEqual({ ...reference(body), interruptionLevel: "time-sensitive" });
      expect(Object.keys(msg).sort()).toEqual(
        [...Object.keys(reference(body)), "interruptionLevel"].sort(),
      );
      expect(PushMessage.safeParse(msg).success).toBe(true);
    }
  });

  it("urgent: false and urgent absent leave the message byte for byte as 006 sent it", () => {
    const base = {
      to: TOKEN,
      title: "Sports",
      subject: { kind: "notice", noticeId: NOTICE, noticeKind: "schedule_event_changed" },
    } as const;
    const absent = buildPushMessage(base);
    const falsy = buildPushMessage({
      ...base,
      subject: { ...base.subject, urgent: false },
    });
    expect(JSON.stringify(falsy)).toBe(JSON.stringify(absent));
    expect(JSON.stringify(absent)).toBe(JSON.stringify(reference(PUSH_BODY)));
    expect(absent).not.toHaveProperty("interruptionLevel");
    expect(falsy).not.toHaveProperty("interruptionLevel");
    // a pre-011 kind too
    const old = buildPushMessage({
      to: TOKEN,
      title: "Sports",
      subject: { kind: "notice", noticeId: NOTICE, noticeKind: "child_updated", urgent: false },
    });
    expect(JSON.stringify(old)).toBe(JSON.stringify(reference(PUSH_BODY)));
  });

  it("the message schema is still strict: another level or key is refused", () => {
    const msg = buildPushMessage({
      to: TOKEN,
      title: "Sports",
      subject: {
        kind: "notice",
        noticeId: NOTICE,
        noticeKind: "schedule_event_changed",
        urgent: true,
      },
    });
    expect(PushMessage.safeParse({ ...msg, interruptionLevel: "critical" }).success).toBe(false);
    expect(PushMessage.safeParse({ ...msg, interruptionLevel: "active" }).success).toBe(false);
    expect(PushMessage.safeParse({ ...msg, badge: 1 }).success).toBe(false);
  });
});

describe("[FR-016, ADR 0008] the body comes from the kind, never from the notice", () => {
  it("every NOTICE_KINDS entry, urgent or not, gets pushBodyFor(kind); the eight schedule kinds are among them", () => {
    for (const k of SCHEDULE_KINDS) expect(NOTICE_KINDS as readonly string[], k).toContain(k);
    for (const kind of NOTICE_KINDS)
      for (const urgent of [true, false, undefined]) {
        const msg = buildPushMessage({
          to: TOKEN,
          title: "Sports",
          subject: { kind: "notice", noticeId: NOTICE, noticeKind: kind, urgent },
        });
        expect(msg.body, `${kind} ${urgent}`).toBe(pushBodyFor(kind));
        expect(PUSH_BODIES).toContain(msg.body);
        expect(PushMessage.safeParse(msg).success).toBe(true);
        expect(msg.data).toEqual({ v: 1, noticeId: NOTICE });
        expect("interruptionLevel" in msg, `${kind} ${urgent}`).toBe(urgent === true);
      }
  });

  it("guardian schedule kinds say 'You have a new update.'; staff schedule kinds have their own four sentences", () => {
    for (const k of SCHEDULE_KINDS.filter((x) => !x.startsWith("staff_")))
      expect(pushBodyFor(k)).toBe(PUSH_BODY);
    for (const k of STAFF_SCHEDULE_KINDS) {
      expect(pushBodyFor(k)).toBe(STAFF_PUSH_BODIES[k]);
      expect(pushBodyFor(k)).toMatch(
        /^A team event was (added|changed|cancelled|removed)\. Open the app to see it\.$/,
      );
    }
  });

  it("no name, team, place or time can reach the message through the input, urgent or not", () => {
    const personal = {
      childName: "Samuel",
      actorName: "Coach Luis Ortega",
      teamName: "3rd–4th Navy",
      location: "Boerne City Park, Field 3",
      startTime: "18:00",
      eventDate: "2027-09-14",
      params: { teamName: "3rd–4th Navy" },
    };
    for (const urgent of [true, false]) {
      const msg = buildPushMessage({
        to: TOKEN,
        title: "Sports",
        subject: {
          kind: "notice",
          noticeId: NOTICE,
          noticeKind: "schedule_event_cancelled",
          urgent,
        },
        ...personal,
      } as never);
      const text = JSON.stringify(msg);
      for (const v of ["Samuel", "Luis", "Navy", "Boerne", "18:00", "2027-09-14"])
        expect(text).not.toContain(v);
      expect(Object.keys(msg.data).sort()).toEqual(["noticeId", "v"]);
    }
  });
});
