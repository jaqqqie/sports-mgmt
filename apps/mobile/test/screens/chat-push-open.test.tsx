/**
 * T025 [US1] [US4] The push resolver (`@/app/(tabs)/chat/open/[postId]`, `ChatOpenResolver`).
 * US1-8 (a tap on a chat push opens the room at that post), "Navigation and focus contract" (from a push: the room at the post;
 * Back returns to the Chat root; a room the adult can no longer see opens the Chat root with "You're no longer in this team's
 * chat."), contracts `GET /v1/chat/posts/{postId}/room` (answers `{ teamId }` to a member and a moderator; 404 otherwise), plan "Flows (app)" (the resolver
 * `replace`s, never `push`es, and a 404 is `dismissTo("/(tabs)/chat")` plus the announcement).
 * Ids (T021): chat-open-loading.
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import Resolver from "@/app/(tabs)/chat/open/[postId]";
import { LockGate } from "@/lock/LockGate";
import { biometricKey, newApi, textOf } from "../_support";
import { CH, chatPost, navyChat, PEOPLE, PID } from "../fake-api/chat";
import { aliceMe } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";

const SENTENCE = "You're no longer in this team's chat.";
const world = (access: "ok" | "gone" = "ok") => {
  const api = navyChat(newApi({ me: aliceMe }), [
    chatPost({ n: 1 }),
    chatPost({ n: 2, sender: PEOPLE.kendra }),
  ]);
  api.chat.setAccess(CH.navy, access);
  return api;
};
const open = (api = world(), postId = PID(2)) =>
  renderApp(<Resolver />, { api, params: { postId } });

describe("[US1-8] a push for a post I can read", () => {
  it("asks which room the post is in, then REPLACES itself with the room at that post (never a push)", async () => {
    const api = world();
    const r = await open(api);
    expect(api.callsTo("GET", `/v1/chat/posts/${PID(2)}/room`)).toHaveLength(1);
    expect(r.router.calls.map((c) => [c.method, c.href])).toEqual([
      ["replace", `/(tabs)/chat/${CH.navy}?at=${PID(2)}`],
    ]);
  });

  it("shows a loading state until the answer arrives, and nothing from the room (no names, no text)", async () => {
    const api = world();
    api.setOffline(true);
    const r = await open(api);
    expect(r.queryByTestId("chat-open-loading")).not.toBeNull();
    expect(textOf(r.view.container)).not.toMatch(/Luis|Kendra|Post \d/);
  });
});

describe("[nav] a room the adult can no longer see", () => {
  it("404: dismissTo the Chat root (not a push or replace to it), and the sentence is announced", async () => {
    const r = await open(world("gone"));
    expect(r.router.calls.map((c) => [c.method, c.href])).toEqual([["dismissTo", "/(tabs)/chat"]]);
    expect(r.announcements).toContain(SENTENCE);
  });

  it("a post that doesn't exist at all is the same 404", async () => {
    const r = await open(world(), "b0000000-0000-4000-8000-000000009999");
    expect(r.router.calls.map((c) => [c.method, c.href])).toEqual([["dismissTo", "/(tabs)/chat"]]);
    expect(r.announcements).toContain(SENTENCE);
  });
});

describe("[T101] a cold start from a chat push with the biometric lock on", () => {
  it("shows the lock and nothing of the chat; after unlocking, the resolver replaces itself with the room at the post", async () => {
    const dev = createFakeDevice();
    dev.secureStore.set(biometricKey(), "true");
    dev.biometrics.queue.push({ success: false, error: "user_cancel" }); // the automatic prompt on cold start fails
    const api = world();
    const r = await renderApp(
      <LockGate>
        <Resolver />
      </LockGate>,
      { api, params: { postId: PID(2) }, device: dev },
    );
    expect(r.queryByTestId("lock-screen")).not.toBeNull();
    expect(r.queryByTestId("chat-open-loading")).toBeNull();
    expect(textOf(r.view.container)).not.toMatch(/Luis|Kendra|Post \d/); // the screen under the lock stays hidden
    await userEvent.setup().press(r.byTestId("lock-unlock")); // queue empty: the prompt succeeds
    await r.settle();
    expect(r.queryByTestId("lock-screen")).toBeNull();
    expect(r.router.calls.map((c) => [c.method, c.href])).toEqual([
      ["replace", `/(tabs)/chat/${CH.navy}?at=${PID(2)}`],
    ]);
  });
});
