/**
 * T029 push message builder (contracts/push.md "Rules", FR-024, ADR 0008). Tests-first: `src/push/build-message.ts`
 * does not exist yet. It is the ONLY place a message is built and it validates against `PushMessage` before every send.
 *
 * Interface: buildPushMessage({ to: string; noticeId: string; title: string }): PushMessage
 *   Throws on an invalid noticeId (not a uuid) or an empty token/title. Any other property of the input is ignored.
 */
import { PUSH_BODY, PushMessage } from "@sm/contracts";
import { describe, expect, it } from "vitest";
import { buildPushMessage } from "../../src/push/build-message.js";

const NOTICE = "3f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6b";
const TOKEN = "ExponentPushToken[abcDEF123_-xyz]";

describe("push message [FR-024, contracts/push.md]", () => {
  it("is exactly the contract message", () => {
    const msg = buildPushMessage({ to: TOKEN, noticeId: NOTICE, title: "Sports" });
    expect(msg).toEqual({
      to: TOKEN,
      title: "Sports",
      body: "You have a new update.",
      data: { v: 1, noticeId: NOTICE },
      sound: "default",
      priority: "high",
      ttl: 604800,
      channelId: "notices",
    });
    expect(PushMessage.safeParse(msg).success).toBe(true);
    expect(msg.body).toBe(PUSH_BODY);
  });

  it("carries no personal data whatever else the caller passes (no interpolation)", () => {
    const personal = {
      childName: "Samuel",
      actorName: "Jane Doe",
      subjectName: "Bob Roe",
      dateOfBirth: "2016-04-02",
      email: "jane.doe@example.test",
      phone: "+14155550123",
      childId: "9d3b2a7c-0000-4000-8000-000000000001",
    };
    const msg = buildPushMessage({
      to: TOKEN,
      noticeId: NOTICE,
      title: "Sports",
      ...personal,
    } as never);
    const text = JSON.stringify(msg);
    for (const v of Object.values(personal)) expect(text).not.toContain(v);
    expect(Object.keys(msg).sort()).toEqual([
      "body",
      "channelId",
      "data",
      "priority",
      "sound",
      "title",
      "to",
      "ttl",
    ]);
    expect(Object.keys(msg.data).sort()).toEqual(["noticeId", "v"]);
  });

  it("has no subtitle, badge, categoryId or mutableContent in this slice", () => {
    const msg = buildPushMessage({ to: TOKEN, noticeId: NOTICE, title: "Sports" }) as Record<
      string,
      unknown
    >;
    for (const key of ["subtitle", "badge", "categoryId", "mutableContent"])
      expect(key in msg).toBe(false);
  });

  it("refuses a bad notice id or an empty token", () => {
    expect(() =>
      buildPushMessage({ to: TOKEN, noticeId: "not-a-uuid", title: "Sports" }),
    ).toThrow();
    expect(() => buildPushMessage({ to: "", noticeId: NOTICE, title: "Sports" })).toThrow();
  });

  it("[FR-019, contracts/push.md] an admin notice (admin_removed) yields the same strict message, with no names", () => {
    const notice = {
      id: NOTICE,
      kind: "admin_removed",
      audience: "subject",
      organizationId: "9d3b2a7c-0000-4000-8000-000000000002",
      params: { actorName: "Jane Doe", orgName: "Boerne Chargers", leagueName: "HCYFL" },
    };
    const msg = buildPushMessage({
      to: TOKEN,
      noticeId: notice.id,
      title: "Sports",
      ...notice,
    } as never);
    expect(msg).toEqual({
      to: TOKEN,
      title: "Sports",
      body: "You have a new update.",
      data: { v: 1, noticeId: NOTICE },
      sound: "default",
      priority: "high",
      ttl: 604800,
      channelId: "notices",
    });
    expect(PushMessage.safeParse(msg).success).toBe(true);
    const text = JSON.stringify(msg);
    for (const v of [
      "Jane Doe",
      "Boerne Chargers",
      "HCYFL",
      "admin_removed",
      notice.organizationId,
    ])
      expect(text).not.toContain(v);
    expect(Object.keys(msg.data).sort()).toEqual(["noticeId", "v"]);
  });
});
