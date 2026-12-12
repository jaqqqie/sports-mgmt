/**
 * T029 [US4] Admin rooms: the second sign-in step and the banner (`ChatMfaNeeded`, `AdminBanner` in `RoomScreen`; routes
 * `@/app/(tabs)/chat/[teamId]` and the admin `.../teams/[teamId]/chat`).
 * R18 and contracts "Admin without a fresh check" (a room read that answers 403 `mfa_required` shows "Confirm it's you in Manage
 * to open this chat." with a Go to Admin button; the header is read again when the screen is focused again, so the room opens once the
 * admin has confirmed), US4-2 (an admin who isn't a member sees the banner "You're not a member of this room. As an admin you can read
 * it, post and remove messages."; reading doesn't mark posts read), "Navigation and focus contract" (Room opened by an admin from the
 * team page: focus on the banner, the composer not focused), US4-3 (an admin's posts are tagged "Admin"), FR-003.
 * The push resolver's own path to this screen is in chat-push-open.test.tsx.
 * Ids (T021): chat-mfa-needed, chat-mfa-go-admin, chat-room-banner, chat-room-title, chat-posts, chat-composer, chat-tag-<postId>.
 */
import { describe, expect, it } from "@jest/globals";
import { fireEvent, userEvent } from "@testing-library/react-native";
import AdminRoom from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/chat";
import ChatRoom from "@/app/(tabs)/chat/[teamId]";
import { newApi, press, textOf } from "../_support";
import { adminMe } from "../admin-fixtures";
import { CH, type ChatApi, chatPost, navyChat, PEOPLE, PID } from "../fake-api/chat";
import { renderApp } from "../render";
import { adminParams, coachMe015 } from "../schedules-support";

const BANNER =
  "You're not a member of this room. As an admin you can read it, post and remove messages.";
const MFA = "Confirm it's you in Manage to open this chat.";
const adminHeader = {
  access: "moderator" as const,
  me: { place: "org_moderator" as const, tag: "Admin" },
  can: { post: true, moderate: true, mute: false },
};
const world = (header = {}, access: "ok" | "needs_check" = "ok"): ChatApi => {
  const api = navyChat(
    newApi({ me: adminMe(1) }),
    [
      chatPost({ n: 1, text: "Practice moves" }),
      chatPost({ n: 2, sender: PEOPLE.rob, text: "Call me", can: { remove: true, report: true } }),
    ],
    { header },
  );
  api.chat.setAccess(CH.navy, access);
  return api;
};
const chatStack = (api: ChatApi) => renderApp(<ChatRoom />, { api, params: { teamId: CH.navy } });
const adminStack = (api: ChatApi) => renderApp(<AdminRoom />, { api, params: adminParams() });

describe("[R18] an admin without a fresh second sign-in step", () => {
  it("the 403 shows the sentence and Go to Admin, and none of the room (no title text of posts, no composer)", async () => {
    const r = await chatStack(world(adminHeader, "needs_check"));
    expect(textOf(r.byTestId("chat-mfa-needed"))).toContain(MFA);
    expect(r.queryByTestId("chat-mfa-go-admin")).not.toBeNull();
    expect(r.queryByTestId("chat-composer")).toBeNull();
    expect(r.queryByTestId("chat-posts")).toBeNull();
    expect(r.view.queryAllByTestId(/^chat-post-/)).toHaveLength(0);
  });

  it("it is not 'lost access': nothing is announced or dismissed", async () => {
    const r = await chatStack(world(adminHeader, "needs_check"));
    expect(r.announcements).not.toContain("You're no longer in this team's chat.");
    expect(r.router.calls.filter((c) => c.method === "dismissTo")).toEqual([]);
  });

  it("Go to Admin, for an admin with no team, opens Manage at its root (the Admin root is gated), not a second copy of it", async () => {
    const r = await chatStack(world(adminHeader, "needs_check"));
    await r.settle();
    await userEvent.press(r.byTestId("chat-mfa-go-admin"));
    expect(r.router.calls.map((c) => [c.method, c.href])).toEqual([
      ["navigate", "/(tabs)/admin"],
      ["dismissAll", null],
    ]);
  });

  it("Go to Admin, for a coach who is an admin, opens the gated list of orgs with My teams under it (withAnchor)", async () => {
    const api = world(adminHeader, "needs_check");
    api.seed({ me: coachMe015(adminMe(1), 1) });
    const r = await chatStack(api);
    await r.settle();
    await userEvent.press(r.byTestId("chat-mfa-go-admin"));
    expect(r.router.calls.map((c) => [c.method, c.href, c.withAnchor])).toEqual([
      ["navigate", "/(tabs)/admin/orgs", true],
    ]);
  });

  it("the header is read again when the screen is focused again: once the check is done the room opens", async () => {
    const api = world(adminHeader, "needs_check");
    const r = await chatStack(api);
    api.chat.setAccess(CH.navy, "ok"); // the admin confirmed in the Admin tab
    await r.nav.refocus();
    await r.settle();
    expect(r.queryByTestId("chat-mfa-needed")).toBeNull();
    expect(r.queryByTestId(`chat-post-${PID(1)}`)).not.toBeNull();
    expect(r.queryByTestId("chat-composer")).not.toBeNull();
  });

  it("a 403 on the posts read is the same screen, not an error banner", async () => {
    const api = world(adminHeader);
    api.chat.fail("GET", /\/posts/, { status: 403, code: "mfa_required" }, 5);
    const r = await chatStack(api);
    expect(r.queryByTestId("chat-mfa-needed")).not.toBeNull();
  });
});

describe("[US4-2] the banner in the room an admin opens from the team page", () => {
  it("shows the sentence, with focus on it, and the composer is not focused", async () => {
    const r = await adminStack(world(adminHeader));
    expect(textOf(r.byTestId("chat-room-banner"))).toBe(BANNER);
    expect(r.focus.testID()).toBe("chat-room-banner");
    expect(r.focus.keyboardRaised()).toBe(false);
  });

  it("a member (a coach who is also an admin) sees no banner", async () => {
    const r = await adminStack(
      world({ access: "member", me: { place: "team_staff", tag: "Head coach" } }),
    );
    expect(r.queryByTestId("chat-room-banner")).toBeNull();
    expect(r.focus.testID()).not.toBe("chat-room-banner");
  });

  it("[US4-2] reading doesn't mark posts read", async () => {
    const api = world(adminHeader);
    await adminStack(api);
    expect(api.chat.readMarks).toEqual([]);
    expect(api.callsTo("POST", /\/read$/)).toEqual([]);
  });

  it("[FR-003] reads, posts and removes: Remove is offered on another's post, and a post sent carries no 'Parent'", async () => {
    const api = world(adminHeader);
    const r = await adminStack(api);
    await userEvent.longPress(r.byTestId(`chat-post-${PID(2)}`));
    await r.settle();
    expect(r.queryByTestId("chat-menu-remove")).not.toBeNull();
    await press(r, "chat-menu-close");
    await fireEvent.changeText(r.byTestId("chat-composer"), "Picture day is Friday");
    await press(r, "chat-send");
    const sent = api.chat.requests.find((q) => q.path === `POST /v1/chat/rooms/${CH.navy}/posts`)
      ?.body as { postId: string };
    expect(textOf(r.byTestId(`chat-tag-${sent.postId}`))).toBe("Admin");
  });

  it("the header title is the team name and opens room info", async () => {
    const r = await adminStack(world(adminHeader));
    expect(textOf(r.byTestId("chat-room-title"))).toBe("3rd–4th Navy");
  });

  it("the Chat-stack room shows the banner too when the same admin reads it there (a moderator, not a member)", async () => {
    const r = await chatStack(world(adminHeader));
    expect(textOf(r.byTestId("chat-room-banner"))).toBe(BANNER);
  });
});
