/**
 * 035: the room's Next strip and what it opens. A4 (who sees it), A5 (the sheet over the room, and Reply back to the same room with the
 * event tagged: stack tests for each way in), A6 (messages never wait for it, and it does not move them), A1 (children's marks).
 */
import { describe, expect, it } from "@jest/globals";
import { fireEvent, userEvent, waitFor } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import CoachEvent from "@/app/(tabs)/admin/teams/[teamId]/events/[eventId]/index";
import Room from "@/app/(tabs)/chat/[teamId]";
import ChatIndex from "@/app/(tabs)/chat/index";
import ChatEvent from "@/app/(tabs)/chat/kids/[childId]/teams/[teamId]/events/[eventId]";
import HomeRoom from "@/app/(tabs)/home/chat/[teamId]";
import HomeEvent from "@/app/(tabs)/home/kids/[childId]/teams/[teamId]/events/[eventId]";
import { itIsAccessibleLargest, newApi, textOf } from "../_support";
import { CH, chatPost, navyChat, PEOPLE, PID, quoteOf } from "../fake-api/chat";
import { EV, ev, ID, navyUpcoming, schedulesOn } from "../fake-api/schedules";
import { aliceMe, c1AsAlice, ID as FID } from "../fixtures";
import { renderApp } from "../render";
import { holdGets } from "../schedules-support";
import { applyNav, queryParams, routeName } from "../stack-sim";

const team = { id: CH.navy, name: "3rd–4th Navy" };
const practice = (over = {}) => ({ ...ev(1, over) });
const STAFF = { me: { place: "team_staff", tag: "Head coach" } } as const;
const MODERATOR = {
  access: "moderator",
  me: { place: "org_moderator", tag: "Admin" },
  can: { post: true, moderate: true, mute: false },
} as const;

function world({
  header = {},
  next = practice() as ReturnType<typeof practice> | null,
  coach = false,
} = {}) {
  const base = newApi({ me: aliceMe, children: [c1AsAlice()] as never });
  const first = chatPost({ n: 1, text: "Practice moves" });
  const reply = chatPost({ n: 2, sender: PEOPLE.kendra, text: "Got it", quote: quoteOf(first) });
  return navyChat(
    schedulesOn(base, {
      ...(coach ? { coach: true } : null),
      guardian: {
        childId: FID.c1,
        firstName: "Sam",
        items: [{ registrationId: ID.reg, team, next, nextOpen: null, hasPast: true }],
      },
    }),
    [first, reply],
    { header },
  );
}
const room = (api = world(), extra = {}) =>
  renderApp(<Room />, { api, params: { teamId: CH.navy }, ...extra });
type R = Awaited<ReturnType<typeof room>>;
const strip = (r: R) => r.queryByTestId("chat-next-strip");
const topPad = (r: R) =>
  (
    StyleSheet.flatten(r.byTestId("chat-posts").props.contentContainerStyle as never) as {
      paddingTop?: number;
    }
  ).paddingTop;

describe("[035 A4] who sees the strip", () => {
  it("a parent: their team's next event; a cancelled one says so", async () => {
    const r = await room(
      world({ next: practice({ cancelled: { reason: "lightning", reasonText: null } }) }),
    );
    expect(textOf(r.byTestId("chat-next-line"))).toMatch(/cancelled/i);
  });

  it("the team's coach, from the team's own schedule", async () => {
    const r = await room(world({ header: STAFF, next: null, coach: true }));
    expect(strip(r)).not.toBeNull();
  });

  it("nobody else: another admin, an archived room, nothing coming up", async () => {
    for (const w of [
      { header: MODERATOR },
      { header: { readOnly: true, can: { post: false, moderate: false, mute: true } } },
      { next: practice({ ended: true }) },
    ]) {
      const r = await room(world(w));
      expect(r.queryByTestId(`chat-post-${PID(1)}`)).not.toBeNull();
      expect(strip(r)).toBeNull();
      await r.view.unmount();
    }
  });
});

describe("[035 A6] the messages come first", () => {
  it("show while the schedule is still being read, and keep their place when the strip appears", async () => {
    const api = world();
    const held = holdGets(api, /\/children\/[^/]+\/schedules$/);
    const r = await room(api);
    expect(r.queryByTestId(`chat-post-${PID(2)}`)).not.toBeNull();
    expect(strip(r)).toBeNull();
    const before = topPad(r);
    held.release();
    await r.settle();
    expect(strip(r)).not.toBeNull();
    expect(topPad(r)).toBe(before);
  });

  it("a failed schedule read is no strip and no error", async () => {
    const api = world({ header: STAFF });
    const r = await room(api); // not a coach on the server: 404
    expect(strip(r)).toBeNull();
    expect(r.queryByTestId(`chat-post-${PID(2)}`)).not.toBeNull();
    expect(r.queryByTestId("chat-room-error")).toBeNull();
  });
});

describe("[035 A5] the event over the room, and back", () => {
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
    it(`${name}: strip, sheet, Reply: the same one room, with the event tagged`, async () => {
      const start = [root, `${path}/${CH.navy}`];
      const r1 = await renderApp(<Page />, { api: world(), params: { teamId: CH.navy } });
      await userEvent.press(r1.byTestId("chat-next-strip"));
      const opened = applyNav(start, r1.router.calls as never);
      const href = opened.at(-1) ?? "";
      expect(opened.slice(0, -1)).toEqual(start);
      expect(href).toContain(EV(1));
      await r1.view.unmount();

      const r2 = await renderApp(<Sheet />, {
        api: world(),
        params: { childId: FID.c1, teamId: CH.navy, eventId: EV(1), ...queryParams(href) },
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
      expect(sent.body).toMatchObject({ eventId: EV(1) });
    });

  it("a sheet not opened from a room still pushes the room", async () => {
    const r = await renderApp(<HomeEvent />, {
      api: world(),
      params: { childId: FID.c1, teamId: CH.navy, eventId: EV(1) },
    });
    await userEvent.press(r.byTestId("event-reply"));
    expect(r.router.lastHref()).toContain(`/(tabs)/home/chat/${CH.navy}`);
  });

  it("an event deleted meanwhile goes back to the room, in the Chat tab", async () => {
    const r = await renderApp(<ChatEvent />, {
      api: world(),
      params: { childId: FID.c1, teamId: CH.navy, eventId: EV(99), over: "room" },
    });
    const after = applyNav(["/chat", "/chat/1", "/chat/kids/1"], r.router.calls as never);
    expect(after).toEqual(["/chat", "/chat/1"]);
  });

  it("the same for a room opened from Home or Manage, never a schedule nobody opened", async () => {
    for (const [Page, root] of [
      [HomeEvent, "/home"],
      [CoachEvent, "/admin"],
    ] as const) {
      const r = await renderApp(<Page />, {
        api: world({ coach: true }),
        params: { childId: FID.c1, teamId: CH.navy, eventId: EV(99), over: "room" },
      });
      const stack = [root, `${root}/chat/1`, `${root}/event/1`];
      expect(applyNav(stack, r.router.calls as never)).toEqual(stack.slice(0, -1));
      await r.view.unmount();
    }
  });

  it("a coach's event is in Manage, over that tab's root", async () => {
    const r = await room(world({ header: STAFF, next: null, coach: true }));
    await userEvent.press(r.byTestId("chat-next-strip"));
    expect(r.router.lastHref()).toBe(
      `/(tabs)/admin/teams/${CH.navy}/events/${navyUpcoming()[0]?.id}?over=tab`,
    );
  });
});

describe("[035 A1] [A2] whose team it is", () => {
  it("a parent's list and room name their own child", async () => {
    const list = await renderApp(<ChatIndex />, { api: world() });
    // Two reads, one after the other (children, then their teams): `settle` can end between them on a busy machine.
    await waitFor(() => expect(textOf(list.byTestId(`chat-room-row-${CH.navy}`))).toContain("Sam"));
    await list.view.unmount();
    const r = await room();
    await waitFor(() => expect(textOf(r.byTestId("chat-room-subtitle"))).toContain("Sam's team"));
  });

  it("also when the team has nothing coming up", async () => {
    const r = await room(world({ next: null }));
    expect(textOf(r.byTestId("chat-room-subtitle"))).toContain("Sam's team");
    expect(strip(r)).toBeNull();
  });
});

describe("[035 A2] Back is there from the first moment", () => {
  it("while the room loads", async () => {
    const api = world();
    api.chat.holdReads(new RegExp(`/rooms/${CH.navy}$`));
    const r = await room(api);
    await userEvent.press(r.byTestId("chat-room-back"));
    expect(r.router.calls.at(-1)?.method).toBe("back");
  });
});

itIsAccessibleLargest(
  "[035 A7]",
  "a parent's room with the strip",
  ({ scheme, viewport, fontScale }) =>
    room(world(), { scheme, viewport, ...(fontScale ? { fontScale } : null) }),
);
