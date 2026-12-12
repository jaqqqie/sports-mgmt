/**
 * T030 [US5] Rooms follow the team and the season (the room in each stack).
 * US5-5 and FR-020 (a room of an archived season or team is read-only for everyone: "This season is archived. The chat is read-only."
 * ("This team is archived. ..." for a team) in place of the composer; no posts, edits, removals or reactions; the long-press menu has no
 * Remove, Edit, Reply or reactions; Copy stays, and so does Report on someone else's post, research R19), US5-3 / US5-4 and FR-021 (a
 * child taken off the team, a coach unassigned: on the next load the room answers 404: "You're no longer in this team's chat." and the
 * stack goes to its root: Chat -> `dismissTo("/(tabs)/chat")`, Activity -> `dismissTo("/(tabs)/home/activity")`), "Navigation and focus
 * contract" ("Losing access while in a room ...; for an archived season it turns read-only in place"), contracts `denied` socket
 * message ("the app refetches the header, which answers 404 -> lost access") and "409 `season_archived` / `team_archived` on send:
 * read-only in place" (plan "Flows (app)": a 409 on send or the header's `readOnly` turning true on refetch).
 * Routes: `@/app/(tabs)/chat/[teamId]` (Chat), `@/app/(tabs)/home/activity/chat-room/[teamId]` (Activity, opened from a report).
 * Ids (T021): chat-readonly-bar, chat-composer, chat-send, chat-post-<id>, chat-menu-*, chat-reaction-<postId>-<emoji>.
 */
import { describe, expect, it } from "@jest/globals";
import { fireEvent, userEvent } from "@testing-library/react-native";
import ChatRoom from "@/app/(tabs)/chat/[teamId]";
import ActivityRoom from "@/app/(tabs)/home/activity/chat-room/[teamId]";
import { itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { CH, type ChatApi, chatPost, navyChat, PEOPLE, PID } from "../fake-api/chat";
import { installFakeSocket } from "../fake-socket";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

const SEASON = "This season is archived. The chat is read-only.";
const TEAM = "This team is archived. The chat is read-only.";
const LOST = "You're no longer in this team's chat.";
const seasonFrozen = {
  readOnly: true,
  season: { id: CH.season, name: "Fall 2027", archived: true },
  can: { post: false, moderate: false, mute: true },
};
const teamFrozen = {
  readOnly: true,
  team: { id: CH.navy, name: "3rd–4th Navy", archived: true },
  can: { post: false, moderate: false, mute: true },
};
// Posts whose `can` still says yes: the app must not offer what the room's read-only state forbids, whatever a post claims.
const loud = () => [
  chatPost({
    n: 1,
    sender: PEOPLE.luis,
    text: "Season wrap-up",
    can: { remove: true, report: true, react: true },
  }),
  chatPost({
    n: 2,
    sender: PEOPLE.tanya,
    text: "Thanks all",
    time: "16:05",
    editableUntil: new Date(Date.now() + 60_000).toISOString(),
    reactions: [{ emoji: "thumbs_up", count: 2, mine: false }],
  }),
];
const world = (header = {}, posts = loud()): ChatApi =>
  navyChat(newApi({ me: aliceMe }), posts, { header });
const open = (api = world(), extra = {}) =>
  renderApp(<ChatRoom />, { api, params: { teamId: CH.navy }, ...extra });
type R = Awaited<ReturnType<typeof open>>;
const dismissals = (r: R) =>
  r.router.calls.filter((c) => c.method === "dismissTo").map((c) => c.href);
const chip = (r: R) => r.byTestId(`chat-reaction-${PID(2)}-thumbs_up`);

describe("[US5-5] read-only rooms", () => {
  it("an archived season: the bar replaces the composer", async () => {
    const r = await open(world(seasonFrozen));
    expect(textOf(r.byTestId("chat-readonly-bar"))).toBe(SEASON);
    expect(r.queryByTestId("chat-composer")).toBeNull();
    expect(r.queryByTestId("chat-send")).toBeNull();
  });

  it("an archived team in a live season: the team sentence", async () => {
    const r = await open(world(teamFrozen));
    expect(textOf(r.byTestId("chat-readonly-bar"))).toBe(TEAM);
    expect(r.queryByTestId("chat-composer")).toBeNull();
  });

  it("a live room has no bar", async () => {
    const r = await open(world());
    expect(r.queryByTestId("chat-readonly-bar")).toBeNull();
    expect(r.queryByTestId("chat-composer")).not.toBeNull();
  });

  it("the posts are still readable (members read an archived room)", async () => {
    const r = await open(world(seasonFrozen));
    expect(textOf(r.byTestId(`chat-text-${PID(1)}`))).toBe("Season wrap-up");
  });

  it("the menu on someone else's post: no reactions, Reply, Edit or Remove; Copy and Report stay (R19)", async () => {
    const r = await open(world(seasonFrozen));
    await userEvent.longPress(r.byTestId(`chat-post-${PID(1)}`));
    await r.settle();
    expect(r.view.queryAllByTestId(/^chat-menu-react-/)).toHaveLength(0);
    for (const k of ["reply", "edit", "remove"])
      expect(r.queryByTestId(`chat-menu-${k}`)).toBeNull();
    expect(r.queryByTestId("chat-menu-copy")).not.toBeNull();
    expect(r.queryByTestId("chat-menu-report")).not.toBeNull();
  });

  it("the menu on my own post: no Edit or Remove either", async () => {
    const r = await open(world(seasonFrozen));
    await userEvent.longPress(r.byTestId(`chat-post-${PID(2)}`));
    await r.settle();
    for (const k of ["reply", "edit", "remove"])
      expect(r.queryByTestId(`chat-menu-${k}`)).toBeNull();
    expect(r.queryByTestId("chat-menu-copy")).not.toBeNull();
  });

  it("the accessibility actions follow: no Reply, React, Edit or Remove", async () => {
    const r = await open(world(seasonFrozen));
    const labels = (n: number) =>
      (
        (r.byTestId(`chat-post-${n === 1 ? PID(1) : PID(2)}`).props.accessibilityActions ??
          []) as Array<{ label: string }>
      ).map((a) => a.label);
    for (const n of [1, 2])
      for (const bad of ["Reply", "React", "Edit", "Remove"]) expect(labels(n)).not.toContain(bad);
  });

  it("a reaction chip can't be tapped: no request, the count stays", async () => {
    const api = world(seasonFrozen);
    const r = await open(api);
    await userEvent.press(chip(r));
    await r.settle();
    expect(api.chat.requests.filter((q) => q.path.includes("/reactions/"))).toEqual([]);
    expect(textOf(chip(r))).toBe("👍 2");
  });

  it("a room that goes read-only while open (the header says so on the next read) swaps the composer for the bar in place", async () => {
    const api = world();
    const r = await open(api);
    expect(r.queryByTestId("chat-composer")).not.toBeNull();
    const room = api.chat.rooms[CH.navy];
    if (room) room.header = { ...room.header, ...seasonFrozen } as never;
    await r.queryClient.invalidateQueries({ queryKey: ["chat", "room", CH.navy] });
    await r.settle();
    expect(textOf(r.byTestId("chat-readonly-bar"))).toBe(SEASON);
    expect(r.queryByTestId("chat-composer")).toBeNull();
    expect(dismissals(r)).toEqual([]);
  });
});

describe("[US5-5] 409 on send turns the room read-only in place", () => {
  it.each([
    ["season_archived", seasonFrozen, SEASON],
    ["team_archived", teamFrozen, TEAM],
  ])(
    "%s: the bar appears, no dismissal, the stack is untouched",
    async (code, frozen, sentence) => {
      const api = world();
      const r = await open(api);
      // the server archived the season meanwhile: its header now says so, and the send is refused
      const room = api.chat.rooms[CH.navy];
      if (room) room.header = { ...room.header, ...frozen } as never;
      api.chat.fail("POST", `/v1/chat/rooms/${CH.navy}/posts`, { status: 409, code });
      await fireEvent.changeText(r.byTestId("chat-composer"), "Too late");
      await press(r, "chat-send");
      expect(textOf(r.byTestId("chat-readonly-bar"))).toBe(sentence);
      expect(r.queryByTestId("chat-composer")).toBeNull();
      expect(r.router.calls).toEqual([]);
      expect(r.announcements).not.toContain(LOST);
    },
  );
});

describe("[US5-3] [FR-021] lost access, by stack", () => {
  it("Chat stack, the header answers 404: the sentence is announced and the stack goes to the Chat root", async () => {
    const api = world();
    api.chat.setAccess(CH.navy, "gone");
    const r = await open(api);
    expect(r.announcements).toContain(LOST);
    expect(dismissals(r)).toEqual(["/(tabs)/chat"]);
  });

  it("Activity stack (a room opened from a report), the header answers 404: the Activity root", async () => {
    const api = world();
    api.chat.setAccess(CH.navy, "gone");
    const r = await renderApp(<ActivityRoom />, { api, params: { teamId: CH.navy, at: PID(1) } });
    expect(r.announcements).toContain(LOST);
    expect(dismissals(r)).toEqual(["/(tabs)/home/activity"]);
  });

  it("while open: the socket says 'denied', the header read answers 404, and the room is left", async () => {
    const socket = installFakeSocket();
    const api = world();
    const r = await open(api);
    await socket.connect(CH.navy);
    api.chat.setAccess(CH.navy, "gone");
    await socket.latest().receive({ t: "denied", teamId: CH.navy });
    await r.settle();
    expect(r.announcements).toContain(LOST);
    expect(dismissals(r)).toEqual(["/(tabs)/chat"]);
  });

  it("while open: a 'changed' whose /changes answers 404 (the child was taken off the team) is the same lost access", async () => {
    const socket = installFakeSocket();
    const api = world();
    const r = await open(api);
    await socket.connect(CH.navy);
    api.chat.setAccess(CH.navy, "gone");
    await socket.latest().receive({ t: "changed", teamId: CH.navy });
    await r.settle();
    expect(r.announcements).toContain(LOST);
    expect(dismissals(r)).toEqual(["/(tabs)/chat"]);
  });

  it("the sentence is announced once, not once per failed read", async () => {
    const socket = installFakeSocket();
    const api = world();
    const r = await open(api);
    await socket.connect(CH.navy);
    api.chat.setAccess(CH.navy, "gone");
    await socket.latest().receive({ t: "denied", teamId: CH.navy });
    await socket.latest().receive({ t: "changed", teamId: CH.navy });
    await r.settle();
    expect(r.announcements.filter((a) => a === LOST)).toHaveLength(1);
  });
});

itIsAccessibleLargest("[FR-031] [SC-006]", "a read-only room", ({ scheme, viewport, fontScale }) =>
  open(world(seasonFrozen), { scheme, viewport, ...(fontScale ? { fontScale } : null) }),
);
