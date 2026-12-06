import { describe, expect, it } from "vitest";
import { NOTICE_KINDS } from "../src/api/notices.js";
import {
  PUSH_BODIES,
  PUSH_BODY,
  PushData,
  PushMessage,
  pushBodyFor,
  STAFF_PUSH_BODIES,
} from "../src/push.js";

const id = "3f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6b";
const base = {
  to: "ExponentPushToken[abc]",
  title: "App",
  body: PUSH_BODY,
  data: { v: 1, noticeId: id },
  sound: "default",
  priority: "high",
  ttl: 604800,
  channelId: "notices",
};

describe("push payload [FR-024]", () => {
  it("accepts the exact message", () => {
    expect(PushMessage.safeParse(base).success).toBe(true);
  });
  it("data is exactly {v:1, noticeId}", () => {
    expect(PushData.safeParse({ v: 1, noticeId: id }).success).toBe(true);
    expect(PushData.safeParse({ v: 2, noticeId: id }).success).toBe(false);
    expect(PushData.safeParse({ v: 1, noticeId: "nope" }).success).toBe(false);
    expect(PushData.safeParse({ v: 1 }).success).toBe(false);
  });
  it.each(["childName", "firstName", "dateOfBirth", "email", "phone", "name", "childId"])(
    "rejects personal-data key %s in data",
    (key) => {
      expect(PushData.safeParse({ v: 1, noticeId: id, [key]: "x" }).success).toBe(false);
      expect(PushMessage.safeParse({ ...base, data: { ...base.data, [key]: "x" } }).success).toBe(
        false,
      );
    },
  );
  it.each(["subtitle", "badge", "categoryId", "mutableContent", "name"])(
    "rejects extra top-level key %s",
    (key) => {
      expect(PushMessage.safeParse({ ...base, [key]: "x" }).success).toBe(false);
    },
  );
  it("rejects an interpolated body", () => {
    expect(PushMessage.safeParse({ ...base, body: "Sam was updated" }).success).toBe(false);
  });
  it("accepts each constant body in PUSH_BODIES and nothing else", () => {
    expect(PUSH_BODIES).toHaveLength(12);
    for (const body of PUSH_BODIES) {
      expect(PushMessage.safeParse({ ...base, body }).success).toBe(true);
    }
    expect(PushMessage.safeParse({ ...base, body: "You have a new update" }).success).toBe(false);
  });
  it("staff bodies carry no names, org, team or position", () => {
    expect(Object.keys(STAFF_PUSH_BODIES)).toEqual([
      "staff_confirmed",
      "staff_assigned",
      "staff_position_changed",
      "staff_unassigned",
      "staff_removed",
      "staff_invite_rejected",
      "staff_role_removed",
      "staff_schedule_event_added",
      "staff_schedule_event_changed",
      "staff_schedule_event_cancelled",
      "staff_schedule_event_removed",
    ]);
    expect(STAFF_PUSH_BODIES.staff_role_removed).toBe(
      "Your staff role changed. Open the app to see it.",
    );
    for (const body of Object.values(STAFF_PUSH_BODIES)) expect(body).not.toMatch(/[{}$]/);
  });
  it("pushBodyFor: a staff kind gets its body, every other kind the constant", () => {
    for (const kind of NOTICE_KINDS) {
      const staff = kind in STAFF_PUSH_BODIES;
      expect(pushBodyFor(kind)).toBe(
        staff ? STAFF_PUSH_BODIES[kind as keyof typeof STAFF_PUSH_BODIES] : PUSH_BODY,
      );
    }
  });
});
