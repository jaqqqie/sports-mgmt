/**
 * T031 [US1] A chat push on the phone (`@/push/handlers`: `pushTargetFromResponse`, `useNotificationResponses`).
 * US1-8 (a tap on a chat push opens the room at that post: `router.push("/(tabs)/chat/open/[postId]")`, the resolver then replaces
 * itself with the room), contracts "Push `{ v: 1, chatPostId }`" and "Changed schemas: PushData" (a strict union: `{ v: 1, noticeId }` or
 * `{ v: 1, chatPostId }`, never both, never another key), plan "Shared interfaces" (`PushTarget = { kind: "notice"; noticeId } |
 * { kind: "chat"; chatPostId }`; `pushTargetFromResponse(response)` is null for anything else; a push received in the foreground
 * invalidates `["chat"]` and `["notices"]`), ADR 0008 (the data carries ids only).
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { QueryClient } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { createElement } from "react";
import { pushTargetFromResponse, useNotificationResponses } from "@/push/handlers";
import { newApi } from "../_support";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

function Probe() {
  useNotificationResponses();
  return null;
}
const POST = "b0000000-0000-4000-8000-000000000007";
const NOTICE = "f1111111-0000-4000-8000-000000000001";
let n = 0;
const response = (data: unknown, id = `push-${++n}`) =>
  ({
    actionIdentifier: "expo.modules.notifications.actions.DEFAULT",
    notification: { request: { identifier: id, content: { data } } },
  }) as unknown as Notifications.NotificationResponse;

describe("[US1-8] pushTargetFromResponse", () => {
  it("{ v: 1, chatPostId } is a chat target", () => {
    expect(pushTargetFromResponse(response({ v: 1, chatPostId: POST }))).toEqual({
      kind: "chat",
      chatPostId: POST,
    });
  });

  it("{ v: 1, noticeId } is still a notice target", () => {
    expect(pushTargetFromResponse(response({ v: 1, noticeId: NOTICE }))).toEqual({
      kind: "notice",
      noticeId: NOTICE,
    });
  });

  it.each([
    ["no response", null],
    ["no data", response(undefined)],
    ["an empty object", response({})],
    ["a wrong version", response({ v: 2, chatPostId: POST })],
    ["both ids", response({ v: 1, chatPostId: POST, noticeId: NOTICE })],
    [
      "an extra key (text must never ride along)",
      response({ v: 1, chatPostId: POST, text: "hello" }),
    ],
    ["a chat id that is not a uuid", response({ v: 1, chatPostId: "not-a-uuid" })],
    ["a notice id that is not a uuid", response({ v: 1, noticeId: 42 })],
    ["a string", response("chatPostId")],
  ])("%s is null", (_name, r) => {
    expect(pushTargetFromResponse(r as never)).toBeNull();
  });
});

describe("[US1-8] the listener", () => {
  let tapped: ((r: Notifications.NotificationResponse) => void) | null;
  let received: ((n?: unknown) => void) | null;
  let last: Notifications.NotificationResponse | null;
  beforeEach(() => {
    tapped = null;
    received = null;
    last = null;
    jest.spyOn(Notifications, "addNotificationResponseReceivedListener").mockImplementation(((
      cb: (r: Notifications.NotificationResponse) => void,
    ) => {
      tapped = cb;
      return { remove() {} };
    }) as never);
    jest.spyOn(Notifications, "addNotificationReceivedListener").mockImplementation(((
      cb: () => void,
    ) => {
      received = cb;
      return { remove() {} };
    }) as never);
    jest
      .spyOn(Notifications, "getLastNotificationResponseAsync")
      .mockImplementation((async () => last) as never);
  });

  const mount = () => renderApp(createElement(Probe), { api: newApi({ me: aliceMe }) });

  it("a tapped chat push pushes the resolver route with the post id", async () => {
    const r = await mount();
    tapped?.(response({ v: 1, chatPostId: POST }));
    expect(r.router.calls.map((c) => [c.method, c.href])).toEqual([
      ["dismissTo", "/(tabs)/chat"],
      ["push", `/(tabs)/chat/open/${POST}`],
    ]);
  });

  it("a tapped notice push still opens the notice, from=push (unchanged)", async () => {
    const r = await mount();
    tapped?.(response({ v: 1, noticeId: NOTICE }));
    expect(r.router.lastHref()).toBe(`/(tabs)/home/activity/${NOTICE}?from=push`);
    // with the Activity root under it (Back -> Activity -> Home), also when Home is already on screen
    expect(r.router.calls.at(-1)?.withAnchor).toBe(true);
  });

  it("a cold start from a chat push (the last response) opens it too", async () => {
    last = response({ v: 1, chatPostId: POST }, "cold-1");
    const r = await mount();
    expect(r.router.lastHref()).toBe(`/(tabs)/chat/open/${POST}`);
  });

  it("the same tap is handled once, a different tap again", async () => {
    const r = await mount();
    tapped?.(response({ v: 1, chatPostId: POST }, "same"));
    tapped?.(response({ v: 1, chatPostId: POST }, "same"));
    expect(r.router.hrefs()).toHaveLength(2); // one tap: back to the Chat root, then the resolver
    tapped?.(response({ v: 1, chatPostId: POST }, "other"));
    expect(r.router.hrefs()).toHaveLength(4);
  });

  it("an unrecognised payload navigates nowhere", async () => {
    const r = await mount();
    tapped?.(response({ v: 1, chatPostId: POST, text: "x" }));
    expect(r.router.hrefs()).toEqual([]);
  });

  it("a notice received in the foreground refreshes the schedules on screen; a chat push does not (035)", async () => {
    const r = await mount();
    const qc: QueryClient = r.queryClient;
    const keys = [
      ["children", "c1", "schedules"],
      ["teams", "t1", "schedule", { past: false }],
    ];
    for (const k of keys) qc.setQueryData(k, {});
    const stale = () => keys.map((k) => qc.getQueryState(k)?.isInvalidated);
    received?.(response({ v: 1, chatPostId: POST }).notification);
    expect(stale()).toEqual([false, false]);
    received?.(response({ v: 1, noticeId: NOTICE }).notification);
    expect(stale()).toEqual([true, true]);
  });

  it('a chat push received in the foreground invalidates ["chat"] and ["notices"]', async () => {
    const r = await mount();
    const qc: QueryClient = r.queryClient;
    qc.setQueryData(["chat", "badge"], { showTab: true, unread: 1, mention: false });
    qc.setQueryData(["chat", "rooms"], { active: [], archived: [] });
    qc.setQueryData(["notices"], { items: [] });
    qc.setQueryData(["children"], []);
    received?.();
    expect(qc.getQueryState(["chat", "badge"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["chat", "rooms"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["notices"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["children"])?.isInvalidated).toBe(false);
  });
});
