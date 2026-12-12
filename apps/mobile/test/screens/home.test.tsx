/**
 * 015 T005 [US1] [FR-003] [FR-005] [FR-009] [FR-013] Home (`@/app/(tabs)/home/index`, HomeScreen). The banner's own cards and dots are
 * home-banner.test.tsx. Here: US1 AS-4 (nothing today: the next event; nothing at all), AS-6 (Next up: the next two that aren't today's
 * cards, Full schedule), AS-7 (Chat: up to three active rooms, last post line, unread "3", "99+", spoken "3 unread", All chats, hidden when the
 * Chat tab isn't shown), AS-8 (taps open the event page / room over Home, Back focuses what was tapped), AS-9 (no children), the header
 * (heading = the phone's date, "2 events today", the avatar "Account", the bell "Activity", no count), the edge cases "Offline or failed load"
 * (each part fails on its own, in its own place, with Try again), "Loading" (a placeholder per part; the banner's is one card), "Lost access" (an
 * event of a removed child goes at the next refresh), "Time zones" (each event under its own org's date), and FR-013 (`expectAccessible`).
 * Today is Saturday 2027-09-11 (`FAM`, schedules-support "015 family world"); the events are `famEvents()` f0..f7 there.
 * Ids (contracts "Test ids (new)"): home-title, home-avatar, home-bell, home-banner, home-card-<eventId>, home-banner-empty, home-next,
 * home-next-row-<eventId>, home-full-schedule, home-chat, home-chat-row-<teamId>, home-all-chats, home-no-children; the error box's own
 * ids `banner` / `banner-retry` and `placeholder`, as on every 014 screen. NOT in the contracts (asked for): none here.
 */
import { describe, expect, it } from "@jest/globals";
import type { ChatRoomRow } from "@sm/contracts";
import { act, userEvent, waitFor, within } from "@testing-library/react-native";
import Home from "@/app/(tabs)/home/index";
import { allText, freezeToday, itIsAccessibleLargest, press, textOf } from "../_support";
import { expectAccessible } from "../a11y";
import { CH, TODAY as CHAT_TODAY, roomRow, stamp } from "../fake-api/chat";
import { harness } from "../fake-api/harness";
import { renderApp } from "../render";
import {
  eventHref,
  expectHeaders,
  expectTapTargets,
  FAM,
  FAM_EV,
  famApi,
  famEvent,
  famEvents,
  famMany,
  findAll,
  holdGets,
  labelOf,
  struckTexts,
  testIdsIn,
} from "../schedules-support";

freezeToday(FAM.today);

const only = (...ids: string[]): ReturnType<typeof famEvents> =>
  famEvents().filter((e) => ids.includes(e.id));
const open = (api = famApi(), extra: Record<string, unknown> = {}) =>
  renderApp(<Home />, { api, ...extra });
const BADGE = { showTab: true, unread: 3, mention: false };
const last = (sender: string, preview: string) => ({
  senderName: sender,
  removed: false,
  preview,
  ...stamp(CHAT_TODAY, "16:12"),
});
/** Four active rooms, most recent first as sent: only three show on Home. */
const rooms = (): ChatRoomRow[] => [
  roomRow({
    teamId: CH.navy,
    teamName: "Hawks 10U",
    unread: 3,
    lastPost: last("Coach Dana", "Bring water…"),
  }),
  roomRow({
    teamId: CH.gold,
    teamName: "Comets K–2",
    unread: 0,
    lastPost: last("Ray Dawson", "Cleats please"),
  }),
  roomRow({
    teamId: CH.wimberley,
    teamName: "Riverside Rangers",
    unread: 100,
    lastPost: last("Kendra Price", "Carpool?"),
  }),
  roomRow({ teamId: "e1000000-0000-4000-8000-000000000009", teamName: "Fourth Team", unread: 1 }),
];
const withChat = () => famApi({ badge: BADGE, rooms: rooms() });

describe("[FR-003] [US1] the header", () => {
  it("the heading is the phone's date, with the count of events today under it; focus lands on it", async () => {
    const r = await open();
    expect(textOf(r.byTestId("home-title"))).toBe("Saturday, Sep 11");
    expectHeaders(r, "home-title");
    expect(allText(r)).toContain("2 events today");
    expect(r.focus.testID()).toBe("home-title");
  });

  it("'1 event today' and, when nothing is on today, 'Nothing on today'", async () => {
    const one = await open(famApi({ events: only(FAM_EV.f1, FAM_EV.f3) }));
    expect(allText(one)).toContain("1 event today");
    const none = await open(famApi({ events: only(FAM_EV.f3) }));
    expect(allText(none)).toContain("Nothing on today");
  });

  it("[FR-005] the avatar shows the adult's initials, is spoken 'Account', and opens Account", async () => {
    const r = await open();
    const avatar = r.byTestId("home-avatar");
    expect(labelOf(avatar)).toBe("Account");
    expect(textOf(avatar)).toBe("AR");
    expect(avatar.props.accessibilityRole).toBe("button");
    await press(r, "home-avatar");
    expect(r.router.lastHref()).toBe("/(tabs)/home/account");
    expect(r.router.calls.at(-1)?.method).toBe("push");
  });

  it("[FR-005] the bell is spoken 'Activity', opens Activity, and shows no unread count", async () => {
    const r = await open();
    const bell = r.byTestId("home-bell");
    expect(labelOf(bell)).toBe("Activity");
    expect(textOf(bell)).toBe("");
    await press(r, "home-bell");
    expect(r.router.lastHref()).toBe("/(tabs)/home/activity");
    expect(r.router.calls.at(-1)?.method).toBe("push");
  });

  it("both reach 44 pt, and Back to Home focuses the one that was tapped (the avatar, the bell)", async () => {
    const r = await open();
    expectTapTargets(r, "home-avatar", "home-bell");
    await press(r, "home-avatar");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("home-avatar");
    await press(r, "home-bell");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("home-bell");
  });

  it("[FR-003] the parts come in order: header, banner, Next up, Chat", async () => {
    const r = await open(withChat());
    const ids = testIdsIn(r.view.container);
    const at = (id: string) => ids.indexOf(id);
    expect(at("home-title")).toBeGreaterThan(-1);
    expect(at("home-title")).toBeLessThan(at("home-banner"));
    expect(at("home-banner")).toBeLessThan(at("home-next"));
    expect(at("home-next")).toBeLessThan(at("home-chat"));
  });
});

describe("[US1 AS-4] nothing on today", () => {
  it("every event of today has ended (the service leaves them out): 'Nothing on today' and the next event with its day", async () => {
    // f0 ended today; f3 is the next event that hasn't ended: Sun Sep 12
    const r = await open(famApi({ events: only(FAM_EV.f0, FAM_EV.f3, FAM_EV.f4) }));
    const banner = r.byTestId("home-banner");
    expect(textOf(banner)).toContain("Nothing on today");
    expect(r.queryByTestId(`home-card-${FAM_EV.f3}`)).not.toBeNull();
    expect(textOf(r.byTestId(`home-card-${FAM_EV.f3}`))).toContain("Sun, Sep 12");
    expect(r.queryByTestId(`home-card-${FAM_EV.f0}`)).toBeNull();
  });

  it("with the next event shown as the card, Next up lists the two after it (not the card again)", async () => {
    const r = await open(famApi({ events: only(FAM_EV.f3, FAM_EV.f4, FAM_EV.f5, FAM_EV.f6) }));
    expect(r.queryByTestId(`home-next-row-${FAM_EV.f3}`)).toBeNull();
    expect(r.queryByTestId(`home-next-row-${FAM_EV.f4}`)).not.toBeNull();
    expect(r.queryByTestId(`home-next-row-${FAM_EV.f5}`)).not.toBeNull();
    expect(r.queryByTestId(`home-next-row-${FAM_EV.f6}`)).toBeNull();
  });

  it("nothing scheduled at all, for an adult with children: the empty box, no Next up", async () => {
    const r = await open(famApi({ events: [] }));
    expect(r.queryByTestId("home-banner-empty")).not.toBeNull();
    expect(textOf(r.byTestId("home-banner-empty"))).toContain("Nothing scheduled");
    expect(allText(r)).toContain("Games and practices show up here once they're added.");
    expect(r.queryByTestId("home-next")).toBeNull();
    expect(r.queryByTestId("home-no-children")).toBeNull();
  });
});

describe("[US1 AS-6] Next up", () => {
  it("lists the next two events that are not today's cards, in order, each with day, title, child, time and location", async () => {
    const r = await open();
    const ids = testIdsIn(r.byTestId("home-next")).filter((i) => i.startsWith("home-next-row-"));
    expect(ids).toEqual([`home-next-row-${FAM_EV.f3}`, `home-next-row-${FAM_EV.f4}`]);
    const row = textOf(r.byTestId(`home-next-row-${FAM_EV.f3}`));
    // f3: Hawks practice Sun 9/12 6:00-7:30 PM, Field 2, Ava
    for (const part of ["Sun, Sep 12", "Hawks 10U", "Practice", "Ava", "6:00–7:30 PM", "Field 2"])
      expect(row).toContain(part);
  });

  it("a cancelled event shows the Cancelled label, a struck-through title and 'Cancelled · Lightning', spoken in the label", async () => {
    const r = await open();
    const row = r.byTestId(`home-next-row-${FAM_EV.f4}`);
    expect(textOf(row)).toContain("Cancelled");
    expect(textOf(row)).toContain("Cancelled · Lightning");
    expect(struckTexts(row).join(" ")).toContain("Practice");
    expect(labelOf(row)).toContain("Cancelled · Lightning");
  });

  it("a changed event shows the Changed label and today's 'Changed: was …' line", async () => {
    const r = await open(famApi({ events: only(FAM_EV.f1, FAM_EV.f5) }));
    const row = r.byTestId(`home-next-row-${FAM_EV.f5}`);
    expect(textOf(row)).toContain("Changed");
    expect(textOf(row)).toContain("Changed: was 10:00 AM");
    expect(labelOf(row)).toContain("Changed: was 10:00 AM");
  });

  it("a sibling event shows once, naming both children", async () => {
    const r = await open(famApi({ events: only(FAM_EV.f1, FAM_EV.f6) }));
    expect(textOf(r.byTestId(`home-next-row-${FAM_EV.f6}`))).toContain("Ava and Ben");
    expect(r.view.queryAllByTestId(`home-next-row-${FAM_EV.f6}`)).toHaveLength(1);
  });

  it("with only today's events there is no Next up", async () => {
    const r = await open(famApi({ events: only(FAM_EV.f1, FAM_EV.f2) }));
    expect(r.queryByTestId("home-next")).toBeNull();
  });

  it("Full schedule opens the Schedule tab at its root", async () => {
    const r = await open();
    await press(r, "home-full-schedule");
    expect(r.router.calls.map((c) => c.method)).toEqual(["navigate", "dismissAll"]);
    expect(r.router.lastHref()).toBe("/(tabs)/schedule");
  });

  it("[AS-8] a row opens that child's event page over Home; Back focuses the row", async () => {
    const r = await open();
    await press(r, `home-next-row-${FAM_EV.f3}`);
    expect(r.router.lastHref()).toBe(eventHref("home", FAM.ava, FAM.hawks, FAM_EV.f3));
    expect(r.router.calls.at(-1)?.method).toBe("push");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe(`home-next-row-${FAM_EV.f3}`);
  });

  it("[AS-8] a sibling row opens the event page of the first child by first name (Ava)", async () => {
    const r = await open(famApi({ events: only(FAM_EV.f1, FAM_EV.f6) }));
    await press(r, `home-next-row-${FAM_EV.f6}`);
    expect(r.router.lastHref()).toBe(eventHref("home", FAM.ava, FAM.rangers, FAM_EV.f6));
  });
});

describe("[US1 AS-8] a banner card", () => {
  it("opens that child's event page over Home, and Back focuses the card", async () => {
    const r = await open();
    await press(r, `home-card-${FAM_EV.f2}`);
    expect(r.router.lastHref()).toBe(eventHref("home", FAM.ben, FAM.comets, FAM_EV.f2));
    expect(r.router.calls.at(-1)?.method).toBe("push");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe(`home-card-${FAM_EV.f2}`);
  });
});

describe("[US1 AS-7] Chat", () => {
  it("lists up to three active rooms, in the order sent, with team, last post and unread", async () => {
    const r = await open(withChat());
    const ids = testIdsIn(r.byTestId("home-chat")).filter((i) => i.startsWith("home-chat-row-"));
    expect(ids).toEqual([
      `home-chat-row-${CH.navy}`,
      `home-chat-row-${CH.gold}`,
      `home-chat-row-${CH.wimberley}`,
    ]);
    const navy = textOf(r.byTestId(`home-chat-row-${CH.navy}`));
    expect(navy).toContain("Hawks 10U");
    expect(navy).toContain("Coach Dana: Bring water…");
  });

  it("the unread count: '3', '99+' from the server's cap, nothing for none; spoken '3 unread'", async () => {
    const r = await open(withChat());
    const navy = r.byTestId(`home-chat-row-${CH.navy}`);
    expect(textOf(navy)).toMatch(/\b3\b/);
    expect(labelOf(navy)).toContain("3 unread");
    expect(textOf(r.byTestId(`home-chat-row-${CH.wimberley}`))).toContain("99+");
    const gold = r.byTestId(`home-chat-row-${CH.gold}`);
    expect(labelOf(gold)).not.toContain("unread");
  });

  it("All chats opens the Chat tab at its root", async () => {
    const r = await open(withChat());
    await press(r, "home-all-chats");
    expect(r.router.calls.map((c) => c.method)).toEqual(["navigate", "dismissAll"]);
    expect(r.router.lastHref()).toBe("/(tabs)/chat");
  });

  it("a room opens over Home (/(tabs)/home/chat/<teamId>); Back focuses its row", async () => {
    const r = await open(withChat());
    await press(r, `home-chat-row-${CH.gold}`);
    expect(r.router.lastHref()).toBe(`/(tabs)/home/chat/${CH.gold}`);
    expect(r.router.calls.at(-1)?.method).toBe("push");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe(`home-chat-row-${CH.gold}`);
  });

  it("hidden when the Chat tab isn't shown (the badge read says no), and with no chat state at all", async () => {
    const off = await open(
      famApi({ badge: { showTab: false, unread: 0, mention: false }, rooms: rooms() }),
    );
    expect(off.queryByTestId("home-chat")).toBeNull();
    const none = await open(famApi());
    expect(none.queryByTestId("home-chat")).toBeNull();
  });
});

describe("[US1 AS-9] an adult with no children", () => {
  it("the banner area is the 'No children yet' box with Add a child; no Next up", async () => {
    const r = await open(famApi({ children: false, events: [] }));
    const box = r.byTestId("home-no-children");
    expect(textOf(box)).toContain("No children yet");
    expect(allText(r)).toContain("Add a child to see their games and practices here.");
    expect(r.queryByTestId("home-banner-empty")).toBeNull();
    expect(r.queryByTestId("home-next")).toBeNull();
  });

  it("Add a child switches to Family and opens Add child over the Family root", async () => {
    const r = await open(famApi({ children: false, events: [] }));
    await userEvent.press(r.view.getByRole("button", { name: "Add a child" }));
    await r.settle();
    expect(r.router.hrefs()).toEqual(["/(tabs)/kids", "/(tabs)/kids/add"]);
    expect(r.router.calls.map((c) => c.method)).toEqual(["navigate", "dismissAll", "push"]);
  });

  it("Chat still shows when the adult is in rooms", async () => {
    const r = await open(famApi({ children: false, events: [], badge: BADGE, rooms: rooms() }));
    expect(r.queryByTestId("home-chat")).not.toBeNull();
    expect(r.queryByTestId("home-no-children")).not.toBeNull();
  });
});

describe("[Edge] one part failing does not take the others", () => {
  const rejectEvents = (api: ReturnType<typeof famApi>) =>
    api.fail("GET", "/v1/family/events", { status: 500, code: "internal" }, Infinity);

  it("the events failing: an error box with Try again in the banner's place; Chat still shows", async () => {
    const api = withChat();
    rejectEvents(api);
    const r = await open(api);
    const banner = within(r.byTestId("home-banner"));
    expect(banner.queryByTestId("banner")).not.toBeNull();
    expect(banner.queryByTestId("banner-retry")).not.toBeNull();
    expect(r.queryByTestId("home-chat")).not.toBeNull();
    expect(r.view.queryAllByTestId("banner")).toHaveLength(1);
    expect(r.queryByTestId("home-next")).toBeNull();
  });

  it("Try again reads the events again and the cards appear", async () => {
    const api = withChat();
    api.fail("GET", "/v1/family/events", { status: 500, code: "internal" }, 2);
    const r = await open(api);
    await userEvent.press(within(r.byTestId("home-banner")).getByTestId("banner-retry"));
    await r.settle();
    expect(r.queryByTestId(`home-card-${FAM_EV.f1}`)).not.toBeNull();
    expect(r.queryByTestId("banner")).toBeNull();
  });

  it("the chat read failing: an error box in Chat's place; the banner and Next up still show", async () => {
    const api = withChat();
    api.chat.fail("GET", "/v1/chat/rooms", { status: 500, code: "internal" }, Infinity);
    const r = await open(api);
    expect(within(r.byTestId("home-chat")).queryByTestId("banner-retry")).not.toBeNull();
    expect(r.queryByTestId(`home-card-${FAM_EV.f1}`)).not.toBeNull();
    expect(r.queryByTestId("home-next")).not.toBeNull();
  });
});

describe("[Edge] loading", () => {
  it("the banner shows one placeholder card until its first data; Chat has its own placeholder; no empty box meanwhile", async () => {
    const api = withChat();
    const held = holdGets(api, /^\/v1\/family\/events$/);
    const chatHeld = holdGets(api, /^\/v1\/chat\/rooms$/);
    const r = await open(api);
    const banner = within(r.byTestId("home-banner"));
    expect(banner.queryByTestId("placeholder-card")).not.toBeNull();
    // Next up has placeholder rows of its own (convergence T033)
    expect(r.queryByTestId("home-next-loading")).not.toBeNull();
    expect(r.queryByTestId("home-banner-empty")).toBeNull();
    expect(r.queryByTestId("home-no-children")).toBeNull();
    held.release();
    await act(async () => {});
    await r.settle();
    expect(r.queryByTestId(`home-card-${FAM_EV.f1}`)).not.toBeNull();
    expect(r.queryByTestId("placeholder-card")).toBeNull();
    expect(r.queryByTestId("home-next-loading")).toBeNull();
    chatHeld.release();
    await r.settle();
    expect(r.queryByTestId(`home-chat-row-${CH.navy}`)).not.toBeNull();
  });
});

describe("[Edge] lost access, time zones", () => {
  it("an adult removed from a child: its events go at the next refresh", async () => {
    const api = famApi();
    const r = await open(api);
    expect(r.queryByTestId(`home-card-${FAM_EV.f1}`)).not.toBeNull();
    api.seed({ family: { events: famEvents().filter((e) => e.team.id !== FAM.hawks) } });
    await r.nav.refocus();
    await r.settle();
    expect(r.queryByTestId(`home-card-${FAM_EV.f1}`)).toBeNull();
    expect(r.queryByTestId(`home-card-${FAM_EV.f2}`)).not.toBeNull();
  });

  it("each event is 'today' by its own org's date: the Rangers' org is already on Sep 12", async () => {
    // Hawks (org A, today Sep 11): f1 today, f3 tomorrow. Rangers (org B, today Sep 12): a practice on Sep 12 is TODAY there.
    const rangersToday = famEvent(
      40,
      "rangers",
      { date: "2027-09-12", startTime: "07:00", endTime: "08:00" },
      { orgToday: "2027-09-12" },
    );
    const r = await open(famApi({ events: [...only(FAM_EV.f1, FAM_EV.f3), rangersToday] }));
    expect(r.queryByTestId(`home-card-${FAM_EV.f1}`)).not.toBeNull();
    expect(r.queryByTestId(`home-card-${rangersToday.id}`)).not.toBeNull();
    // the Hawks' Sep 12 practice is only tomorrow for them: Next up, not a card
    expect(r.queryByTestId(`home-card-${FAM_EV.f3}`)).toBeNull();
    expect(r.queryByTestId(`home-next-row-${FAM_EV.f3}`)).not.toBeNull();
    expect(allText(r)).toContain("2 events today");
  });

  it("many events today keep loading pages: no cap on the cards", async () => {
    const today = famMany(0);
    for (let i = 0; i < 9; i++)
      today.push(
        famEvent(500 + i, "hawks", {
          date: FAM.today,
          startTime: `${String(8 + i).padStart(2, "0")}:00`,
          endTime: `${String(9 + i).padStart(2, "0")}:00`,
        }),
      );
    const api = famApi({ events: today, pageSize: 4 });
    const r = await open(api);
    expect(
      findAll(r.view.container, (n) => String(n.props?.testID ?? "").startsWith("home-card-")),
    ).toHaveLength(9);
    expect(allText(r)).toContain("9 events today");
  });
});

describe("[plan R5] a page that ends just after today", () => {
  it("Home reads on until Next up has its two events (convergence T034)", async () => {
    const events = famMany(3); // after today: Oct 1 (two), Oct 2, Oct 3
    for (let i = 0; i < 4; i++)
      events.push(
        famEvent(700 + i, "hawks", {
          date: FAM.today,
          startTime: `${String(18 + i).padStart(2, "0")}:00`,
          endTime: `${String(19 + i).padStart(2, "0")}:00`,
        }),
      );
    // page 1 = the four today and one after today
    const r = await open(famApi({ events, pageSize: 5 }));
    await waitFor(() =>
      expect(
        findAll(r.view.container, (n) =>
          String(n.props?.testID ?? "").startsWith("home-next-row-"),
        ),
      ).toHaveLength(2),
    );
    expect(allText(r)).toContain("4 events today");
  });
});

describe("[Leaving controls] the tab", () => {
  it("a second press of the Home tab scrolls the screen to the top", async () => {
    const r = await open();
    let scrolled: unknown = null;
    for (const ref of harness.scrollRefs) {
      const node = (ref as { current: { scrollTo?: unknown } | null }).current;
      if (node)
        node.scrollTo = (o: unknown) => {
          scrolled = o;
        };
    }
    expect(harness.tabRepress.size).toBeGreaterThan(0);
    for (const press of harness.tabRepress) press();
    expect(scrolled).toEqual({ y: 0, animated: true });
    expect(r.queryByTestId("home-title")).not.toBeNull();
  });
});

describe("[FR-013] accessibility", () => {
  itIsAccessibleLargest("[FR-013] [US1]", "Home with banner, Next up and Chat", (v) =>
    open(withChat(), v),
  );
  itIsAccessibleLargest("[FR-013] [US1 AS-9]", "Home, no children", (v) =>
    open(famApi({ children: false, events: [], badge: BADGE, rooms: rooms() }), v),
  );
  itIsAccessibleLargest("[FR-013] [US1 AS-4]", "Home, nothing scheduled", (v) =>
    open(famApi({ events: [] }), v),
  );
  it("[FR-013] a failed part passes expectAccessible (the alert is announced)", async () => {
    const api = withChat();
    api.fail("GET", "/v1/family/events", { status: 500, code: "internal" }, Infinity);
    await expectAccessible(await open(api));
  });
  it("[FR-013] the rows reach 44 pt", async () => {
    const r = await open(withChat());
    expectTapTargets(
      r,
      /^home-next-row-/,
      /^home-chat-row-/,
      "home-full-schedule",
      "home-all-chats",
    );
  });
});
