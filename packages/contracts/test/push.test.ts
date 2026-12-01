import { describe, expect, it } from "vitest";
import { PUSH_BODY, PushData, PushMessage } from "../src/push.js";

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
});
