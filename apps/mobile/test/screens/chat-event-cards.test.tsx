/**
 * 036: the event card under a message. A2 (none without an event; the line left when it is deleted while the room is open), A3 (an open
 * room updates), A5 (the card opens the event as the Next strip does, and Reply returns to the same room, tagged), Out of scope (an admin
 * who is neither a parent nor a coach cannot open it). The card's event (EV 4) is not the strip's next one (EV 1).
 */
import { describe, expect, it } from "@jest/globals";
import type { ChatPost } from "@sm/contracts";
import { fireEvent, userEvent, waitFor } from "@testing-library/react-native";
import Room from "@/app/(tabs)/chat/[teamId]";
import ChatEvent from "@/app/(tabs)/chat/kids/[childId]/teams/[teamId]/events/[eventId]";
import HomeRoom from "@/app/(tabs)/home/chat/[teamId]";
import HomeEvent from "@/app/(tabs)/home/kids/[childId]/teams/[teamId]/events/[eventId]";
import { newApi, textOf } from "../_support";
import { CH, chatPost, navyChat, PID } from "../fake-api/chat";
import { EV, ev, ID, schedulesOn } from "../fake-api/schedules";
import { installFakeSocket } from "../fake-socket";
import { aliceMe, c1AsAlice, ID as FID } from "../fixtures";
import { renderApp } from "../render";
import { applyNav, queryParams, routeName } from "../stack-sim";

const team = { id: CH.navy, name: "3rd–4th Navy" };
const STAFF = { me: { place: "team_staff", tag: "Head coach" } } as const;
const MODERATOR = {
  access: "moderator",
  me: { place: "org_moderator", tag: "Admin" },
  can: { post: true, moderate: true, mute: false },
} as const;
const event: NonNullable<ChatPost["event"]> = {
  id: EV(4),
  kind: "practice",
  date: "2027-09-14",
  startTime: "18:00",
  endsAt: "2099-09-17T00:30:00Z",
  location: "Boerne Community Park, Field 2",
  cancelled: false,
  ended: false,
  changed: false,
  cancel: null,
};

/** Post 1 is about the event, post 2 about nothing. */
function world({ header = {}, coach = false } = {}) {
  const base = newApi({ me: aliceMe, children: [c1AsAlice()] as never });
  return navyChat(
    schedulesOn(base, {
      ...(coach ? { coach: true } : null),
      guardian: {
        childId: FID.c1,
        firstName: "Sam",
        items: [{ registrationId: ID.reg, team, next: ev(1), nextOpen: null, hasPast: true }],
      },
    }),
    [{ ...chatPost({ n: 1 }), event }, chatPost({ n: 2 })],
    { header },
  );
}
const open = (api = world()) => renderApp(<Room />, { api, params: { teamId: CH.navy } });
type R = Awaited<ReturnType<typeof open>>;
const CARD = `chat-event-card-${PID(1)}`;
const GONE = `chat-event-gone-${PID(1)}`;
const actionsOf = (r: R, n: number) =>
  (
    (r.byTestId(`chat-post-${PID(n)}`).props.accessibilityActions ?? []) as Array<{ name: string }>
  ).map((a) => a.name);
const doEventAction = (r: R) =>
  fireEvent(r.byTestId(`chat-post-${PID(1)}`), "accessibilityAction", {
    nativeEvent: { actionName: "event" },
  });

describe("[036 A2] which messages have a card", () => {
  it("one about an event; a message with no event has no card and no hint of one", async () => {
    const r = await open();
    expect(r.queryByTestId(CARD)).not.toBeNull();
    expect(r.queryByTestId(`chat-event-card-${PID(2)}`)).toBeNull();
    expect(r.queryByTestId(`chat-event-gone-${PID(2)}`)).toBeNull();
    expect(actionsOf(r, 2)).not.toContain("event");
  });

  it("[A3] an open room: a cancel shows on the card, a delete leaves the line in its place", async () => {
    const socket = installFakeSocket();
    const api = world();
    const r = await open(api);
    await socket.connect(CH.navy);
    api.chat.change(CH.navy, PID(1), {
      event: {
        ...event,
        cancelled: true,
        cancel: { reason: "lightning", reasonText: null, afterPost: true },
      },
    });
    await socket.latest().receive({ t: "changed", teamId: CH.navy });
    await r.settle();
    expect(textOf(r.byTestId(CARD))).toMatch(/since cancelled/i);

    api.chat.change(CH.navy, PID(1), { event: null });
    await socket.latest().receive({ t: "changed", teamId: CH.navy });
    await r.settle();
    expect(r.queryByTestId(CARD)).toBeNull();
    expect(r.queryByTestId(GONE)).not.toBeNull();
    expect(actionsOf(r, 1)).not.toContain("event");
  });

  it("a message removed while the room is open loses the card and leaves no line", async () => {
    const socket = installFakeSocket();
    const api = world();
    const r = await open(api);
    await socket.connect(CH.navy);
    expect(r.queryByTestId(CARD)).not.toBeNull();
    api.chat.change(CH.navy, PID(1), { removed: true, text: null, event: null });
    await socket.latest().receive({ t: "changed", teamId: CH.navy });
    await r.settle();
    expect(r.queryByTestId(CARD)).toBeNull();
    expect(r.queryByTestId(GONE)).toBeNull();
  });

  it("deleted before the room was opened: nothing at all", async () => {
    const api = world();
    api.chat.change(CH.navy, PID(1), { event: null });
    const r = await open(api);
    expect(r.queryByTestId(`chat-post-${PID(1)}`)).not.toBeNull();
    expect(r.queryByTestId(CARD)).toBeNull();
    expect(r.queryByTestId(GONE)).toBeNull();
    expect(actionsOf(r, 1)).not.toContain("event");
  });
});

describe("[036 A5] the card opens the event, and Reply comes back", () => {
  const ways = [
    { name: "Chat tab", root: "/(tabs)/chat", Page: Room, Sheet: ChatEvent, path: "/(tabs)/chat" },
    {
      name: "Home",
      root: "/(tabs)/home",
      Page: HomeRoom,
      Sheet: HomeEvent,
      path: "/(tabs)/home/chat",
    },
  ];
  for (const { name, root, Page, Sheet, path } of ways)
    it(`${name}: card, sheet, Reply: the same one room, with that event tagged`, async () => {
      const start = [root, `${path}/${CH.navy}`];
      const r1 = await renderApp(<Page />, { api: world(), params: { teamId: CH.navy } });
      await userEvent.press(r1.byTestId(CARD));
      const opened = applyNav(start, r1.router.calls as never);
      const href = opened.at(-1) ?? "";
      expect(opened.slice(0, -1)).toEqual(start);
      expect(href).toContain(EV(4));
      expect(queryParams(href)).toMatchObject({ over: "room" });
      await r1.view.unmount();

      const r2 = await renderApp(<Sheet />, {
        api: world(),
        params: { childId: FID.c1, teamId: CH.navy, eventId: EV(4), ...queryParams(href) },
      });
      await userEvent.press(r2.byTestId("event-reply"));
      const after = applyNav(opened, r2.router.calls as never);
      expect(after.map(routeName)).toEqual(start.map(routeName));
      await r2.view.unmount();

      const api = world();
      const r3 = await renderApp(<Page />, { api, params: { teamId: CH.navy } });
      expect(r3.queryByTestId("chat-event-tag")).not.toBeNull();
      await fireEvent.changeText(r3.byTestId("chat-composer"), "Which field?");
      await userEvent.press(r3.byTestId("chat-send"));
      await r3.settle();
      const sent = api.callsTo("POST", `/v1/chat/rooms/${CH.navy}/posts`).at(-1) as {
        body?: unknown;
      };
      expect(sent.body).toMatchObject({ eventId: EV(4) });
    });

  it("also as an action on the message", async () => {
    const r = await open();
    expect(actionsOf(r, 1)).toContain("event");
    await doEventAction(r);
    expect(r.router.lastHref()).toContain(EV(4));
  });

  it("a coach: the event page in Manage, over that tab's root", async () => {
    const r = await open(world({ header: STAFF, coach: true }));
    await userEvent.press(r.byTestId(CARD));
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/teams/${CH.navy}/events/${EV(4)}?over=tab`);
  });

  it("an admin who is neither a parent nor a coach sees the card and cannot open it", async () => {
    const r = await open(world({ header: MODERATOR }));
    const calls = r.router.calls.length;
    await userEvent.press(r.byTestId(CARD));
    expect(r.router.calls).toHaveLength(calls);
    expect(actionsOf(r, 1)).not.toContain("event");
  });
});

describe("[036 review] a room that stays open", () => {
  it("the card turns to Ended by itself when the event's end passes", async () => {
    const api = world();
    api.chat.change(CH.navy, PID(1), {
      event: { ...event, endsAt: new Date(Date.now() + 1_500).toISOString() },
    });
    const r = await open(api);
    expect(textOf(r.byTestId(CARD))).not.toMatch(/ended/i);
    await waitFor(() => expect(textOf(r.byTestId(CARD))).toMatch(/ended/i), { timeout: 4_000 });
  });

  it("an admin reading the room is not told the event was removed: their own access may have ended", async () => {
    const socket = installFakeSocket();
    const api = world({ header: MODERATOR });
    const r = await open(api);
    await socket.connect(CH.navy);
    api.chat.change(CH.navy, PID(1), { event: null });
    await socket.latest().receive({ t: "changed", teamId: CH.navy });
    await r.settle();
    expect(textOf(r.byTestId(GONE))).not.toMatch(/removed/i);
  });
});
