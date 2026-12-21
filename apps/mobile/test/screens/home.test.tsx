/**
 * Home (`@/app/(tabs)/home/index`, HomeScreen), G-1 (029): the weekday header, the child filter, the Next up card with the team chat's
 * line, This week, Full schedule. Which event is Next up, the 7-day cut and the chat line choice are unit tests (test/unit/home-events.test.ts);
 * here: what the screen shows from them, taps and focus return, no children, each part failing alone, loading, lost access, the tab, FR-013.
 * Today is Saturday 2027-09-11 (`FAM`); the events are `famEvents()` f0..f7 there (f0 ended, f1 is Next up).
 * Ids: home-title, home-avatar, home-bell, home-next, home-next-card, home-next-chat, home-next-empty, home-week, home-week-row-<eventId>,
 * home-week-empty, home-filter-all, home-filter-<childId>, home-full-schedule, home-no-children; the error box's own ids `banner` / `banner-retry`.
 */
import { describe, expect, it } from "@jest/globals";
import type { ChatRoomRow } from "@sm/contracts";
import { act, userEvent, within } from "@testing-library/react-native";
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
  famChildren,
  famEvent,
  famEvents,
  familyReads,
  famMany,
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
  it("the heading is today's weekday, with no count under it; focus lands on it", async () => {
    const r = await open();
    expect(textOf(r.byTestId("home-title"))).toBe("Saturday");
    expectHeaders(r, "home-title");
    expect(allText(r)).not.toContain("events today");
    expect(r.focus.testID()).toBe("home-title");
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

  it("[FR-003] the parts come in order: header, filter, Next up, This week, Full schedule", async () => {
    const r = await open();
    const ids = testIdsIn(r.view.container);
    const at = (id: string) => ids.indexOf(id);
    expect(at("home-title")).toBeGreaterThan(-1);
    expect(at("home-title")).toBeLessThan(at("home-filter-all"));
    expect(at("home-filter-all")).toBeLessThan(at("home-next-card"));
    expect(at("home-next-card")).toBeLessThan(at("home-week"));
    expect(at("home-week")).toBeLessThan(at("home-full-schedule"));
  });
});

describe("[A2] the child filter", () => {
  it("is not shown for one child", async () => {
    const r = await open(famApi({ kids: famChildren().slice(0, 1) }));
    expect(r.queryByTestId("home-filter-all")).toBeNull();
  });

  it("narrows Next up and This week to one child, spoken selected; Everyone brings the rest back", async () => {
    const r = await open();
    expect(r.byTestId("home-filter-all").props.accessibilityState.selected).toBe(true);
    await press(r, `home-filter-${FAM.ben}`);
    expect(r.byTestId(`home-filter-${FAM.ben}`).props.accessibilityState.selected).toBe(true);
    expect(labelOf(r.byTestId(`home-filter-${FAM.ben}`))).toBe("Ben");
    // Ben's first event that has not ended is f2 (Comets, today); Ava-only events are gone from the week
    expect(labelOf(r.byTestId("home-next-card"))).toContain("Comets K–2");
    expect(r.queryByTestId(`home-week-row-${FAM_EV.f3}`)).toBeNull();
    expect(r.queryByTestId(`home-week-row-${FAM_EV.f6}`)).not.toBeNull();
    await press(r, "home-filter-all");
    expect(labelOf(r.byTestId("home-next-card"))).toContain("Hawks 10U");
    expect(r.queryByTestId(`home-week-row-${FAM_EV.f3}`)).not.toBeNull();
  });

  it("with a child chosen, an event opens that child's page", async () => {
    const r = await open();
    await press(r, `home-filter-${FAM.ben}`);
    await press(r, `home-week-row-${FAM_EV.f6}`);
    expect(r.router.lastHref()).toBe(eventHref("home", FAM.ben, FAM.rangers, FAM_EV.f6));
  });
});

describe("[A3] Next up", () => {
  it("is the first event that has not ended, with its day, time, place and the children, spoken by name", async () => {
    const r = await open();
    const card = r.byTestId("home-next-card");
    expect(textOf(card)).toContain("Next up · Today");
    expect(textOf(card)).toContain("9:00 AM");
    expect(textOf(card)).toContain("Field 3");
    expect(labelOf(card)).toContain("Ava");
    expect(labelOf(card)).toContain("Arrive 8:30 AM");
  });

  it("says Tomorrow for the next day", async () => {
    const r = await open(famApi({ events: only(FAM_EV.f3) }));
    expect(textOf(r.byTestId("home-next-card"))).toContain("Next up · Tomorrow");
  });

  it("a cancelled event says so in words, struck, spoken in the label", async () => {
    const r = await open(famApi({ events: only(FAM_EV.f4) }));
    const card = r.byTestId("home-next-card");
    expect(textOf(card)).toContain("Cancelled");
    expect(textOf(card)).toContain("Cancelled · Lightning");
    expect(struckTexts(card).length).toBeGreaterThan(0);
    expect(labelOf(card)).toContain("Cancelled · Lightning");
  });

  it("a changed event says Changed with today's 'was' line", async () => {
    const r = await open(famApi({ events: only(FAM_EV.f5) }));
    const card = r.byTestId("home-next-card");
    expect(textOf(card)).toContain("Changed");
    expect(labelOf(card)).toContain("Changed: was 10:00 AM");
  });

  it("shows the latest line of the team's chat, and no line when the team has no room", async () => {
    const withLine = await open(
      famApi({
        badge: BADGE,
        rooms: [
          roomRow({
            teamId: FAM.hawks,
            teamName: "Hawks 10U",
            lastPost: last("Tanya Brooks", "Do they need cleats"),
          }),
        ],
      }),
    );
    expect(textOf(withLine.byTestId("home-next-chat"))).toContain(
      "Tanya Brooks: Do they need cleats",
    );
    expect(labelOf(withLine.byTestId("home-next-card"))).toContain(
      "Tanya Brooks: Do they need cleats",
    );
    const without = await open(famApi({ badge: BADGE, rooms: rooms() }));
    expect(without.queryByTestId("home-next-chat")).toBeNull();
  });

  it("[AS-8] opens that child's event page over Home; Back focuses the card", async () => {
    const r = await open();
    await press(r, "home-next-card");
    expect(r.router.lastHref()).toBe(eventHref("home", FAM.ava, FAM.hawks, FAM_EV.f1));
    expect(r.router.calls.at(-1)?.method).toBe("push");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("home-next-card");
  });
});

describe("[A4] This week", () => {
  it("lists the others up to 7 days from today, in order, without Next up and the ended", async () => {
    const r = await open();
    const ids = testIdsIn(r.byTestId("home-week")).filter((i) => i.startsWith("home-week-row-"));
    expect(ids).toEqual(
      [FAM_EV.f2, FAM_EV.f3, FAM_EV.f4, FAM_EV.f5, FAM_EV.f6, FAM_EV.f7].map(
        (id) => `home-week-row-${id}`,
      ),
    );
  });

  it("a row shows the date block, the time and the children; a sibling event shows once, naming both", async () => {
    const r = await open();
    const row = textOf(r.byTestId(`home-week-row-${FAM_EV.f3}`));
    expect(row).toContain("SUN");
    expect(row).toContain("12");
    expect(row).toContain("6:00 PM");
    expect(labelOf(r.byTestId(`home-week-row-${FAM_EV.f6}`))).toContain("Ava and Ben");
    expect(r.view.queryAllByTestId(`home-week-row-${FAM_EV.f6}`)).toHaveLength(1);
  });

  it("cancelled and changed rows say so in words", async () => {
    const r = await open();
    const cancelled = r.byTestId(`home-week-row-${FAM_EV.f4}`);
    expect(textOf(cancelled)).toContain("Cancelled · Lightning");
    expect(struckTexts(cancelled).length).toBeGreaterThan(0);
    expect(textOf(r.byTestId(`home-week-row-${FAM_EV.f5}`))).toContain(
      "Now 9:00 AM · was 10:00 AM",
    );
  });

  it("with nothing else it says so; events past 7 days are not listed", async () => {
    const far = famEvent(60, "hawks", { date: "2027-09-19" });
    const r = await open(famApi({ events: [...only(FAM_EV.f1), far] }));
    expect(textOf(r.byTestId("home-week-empty"))).toContain("Nothing else this week");
    expect(r.queryByTestId(`home-week-row-${far.id}`)).toBeNull();
  });

  it("Full schedule opens the Schedule tab at its root", async () => {
    const r = await open();
    await press(r, "home-full-schedule");
    expect(r.router.calls.map((c) => c.method)).toEqual(["navigate", "dismissAll"]);
    expect(r.router.lastHref()).toBe("/(tabs)/schedule");
  });

  it("[AS-8] a row opens the event page of the first child by name over Home; Back focuses the row", async () => {
    const r = await open();
    await press(r, `home-week-row-${FAM_EV.f6}`);
    expect(r.router.lastHref()).toBe(eventHref("home", FAM.ava, FAM.rangers, FAM_EV.f6));
    expect(r.router.calls.at(-1)?.method).toBe("push");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe(`home-week-row-${FAM_EV.f6}`);
  });
});

describe("[US1 AS-4] nothing on today, or nothing at all", () => {
  it("every event of today has ended: the next event is the card, with its day", async () => {
    const r = await open(famApi({ events: only(FAM_EV.f0, FAM_EV.f3, FAM_EV.f4) }));
    expect(textOf(r.byTestId("home-next-card"))).toContain("Tomorrow");
    expect(r.queryByTestId(`home-week-row-${FAM_EV.f4}`)).not.toBeNull();
  });

  it("nothing scheduled at all, for an adult with children: the empty box, no card, no week", async () => {
    const r = await open(famApi({ events: [] }));
    expect(textOf(r.byTestId("home-next-empty"))).toContain("Nothing scheduled");
    expect(allText(r)).toContain("Games and practices show up here once they're added.");
    expect(r.queryByTestId("home-next-card")).toBeNull();
    expect(r.queryByTestId("home-week")).toBeNull();
    expect(r.queryByTestId("home-no-children")).toBeNull();
  });
});

describe("[US1 AS-9] an adult with no children", () => {
  it("the Next up area is the 'No children yet' box with Add a child; no week, no filter", async () => {
    const r = await open(famApi({ children: false, events: [] }));
    const box = r.byTestId("home-no-children");
    expect(textOf(box)).toContain("No children yet");
    expect(allText(r)).toContain("Add a child to see their games and practices here.");
    expect(r.queryByTestId("home-next-empty")).toBeNull();
    expect(r.queryByTestId("home-week")).toBeNull();
    expect(r.queryByTestId("home-filter-all")).toBeNull();
  });

  it("Add a child switches to Family and opens Add child over the Family root", async () => {
    const r = await open(famApi({ children: false, events: [] }));
    await userEvent.press(r.view.getByRole("button", { name: "Add a child" }));
    await r.settle();
    expect(r.router.hrefs()).toEqual(["/(tabs)/kids", "/(tabs)/kids/add"]);
    expect(r.router.calls.map((c) => c.method)).toEqual(["navigate", "dismissAll", "push"]);
  });
});

describe("[Edge] one part failing does not take the others", () => {
  const rejectEvents = (api: ReturnType<typeof famApi>) =>
    api.fail("GET", "/v1/family/events", { status: 500, code: "internal" }, Infinity);

  it("the events failing: one error box with Try again in Next up's place; no week", async () => {
    const api = withChat();
    rejectEvents(api);
    const r = await open(api);
    const part = within(r.byTestId("home-next"));
    expect(part.queryByTestId("banner")).not.toBeNull();
    expect(part.queryByTestId("banner-retry")).not.toBeNull();
    expect(r.view.queryAllByTestId("banner")).toHaveLength(1);
    expect(r.queryByTestId("home-week")).toBeNull();
    expect(r.queryByTestId("home-next-card")).toBeNull();
  });

  it("Try again reads the events again and the card appears", async () => {
    const api = withChat();
    api.fail("GET", "/v1/family/events", { status: 500, code: "internal" }, 2);
    const r = await open(api);
    await userEvent.press(within(r.byTestId("home-next")).getByTestId("banner-retry"));
    await r.settle();
    expect(r.queryByTestId("home-next-card")).not.toBeNull();
    expect(r.queryByTestId("banner")).toBeNull();
  });

  it("the chat read failing leaves the card without a line; the card and week still show", async () => {
    const api = withChat();
    api.chat.fail("GET", "/v1/chat/rooms", { status: 500, code: "internal" }, Infinity);
    const r = await open(api);
    expect(r.queryByTestId("home-next-card")).not.toBeNull();
    expect(r.queryByTestId("home-week")).not.toBeNull();
    expect(r.queryByTestId("home-next-chat")).toBeNull();
  });
});

describe("[Edge] loading", () => {
  it("a placeholder card and week rows until the first data; no empty box meanwhile", async () => {
    const api = withChat();
    const held = holdGets(api, /^\/v1\/family\/events$/);
    const r = await open(api);
    expect(within(r.byTestId("home-next")).queryByTestId("placeholder-card")).not.toBeNull();
    expect(r.queryByTestId("home-week")).not.toBeNull();
    expect(r.queryByTestId("home-next-empty")).toBeNull();
    expect(r.queryByTestId("home-no-children")).toBeNull();
    held.release();
    await act(async () => {});
    await r.settle();
    expect(r.queryByTestId("home-next-card")).not.toBeNull();
    expect(r.queryByTestId("placeholder-card")).toBeNull();
  });
});

describe("[Edge] lost access, time zones, pages", () => {
  it("an adult removed from a child: its events go at the next refresh", async () => {
    const api = famApi();
    const r = await open(api);
    expect(r.queryByTestId(`home-week-row-${FAM_EV.f3}`)).not.toBeNull();
    api.seed({ family: { events: famEvents().filter((e) => e.team.id !== FAM.hawks) } });
    await r.nav.refocus();
    await r.settle();
    expect(r.queryByTestId(`home-week-row-${FAM_EV.f3}`)).toBeNull();
    expect(labelOf(r.byTestId("home-next-card"))).toContain("Comets K–2");
  });

  it("each event is 'today' by its own org's date: the Rangers' org is already on Sep 12", async () => {
    const rangersToday = famEvent(
      40,
      "rangers",
      { date: "2027-09-12", startTime: "07:00", endTime: "08:00" },
      { orgToday: "2027-09-12" },
    );
    const r = await open(famApi({ events: [rangersToday] }));
    expect(textOf(r.byTestId("home-next-card"))).toContain("Next up · Today");
  });

  it("Home reads on until the loaded events reach past 7 days from today", async () => {
    // page 1 holds today's events only; the week's last events are on page 3
    const today = Array.from({ length: 4 }, (_, i) =>
      famEvent(700 + i, "hawks", {
        date: FAM.today,
        startTime: `${String(8 + i).padStart(2, "0")}:00`,
        endTime: `${String(9 + i).padStart(2, "0")}:00`,
      }),
    );
    const later = [
      famEvent(710, "hawks", { date: "2027-09-14" }),
      famEvent(711, "hawks", { date: "2027-09-17" }),
      famEvent(712, "hawks", { date: "2027-09-25" }),
    ];
    const r = await open(famApi({ events: [...today, ...later], pageSize: 4 }));
    await r.settle();
    expect(r.queryByTestId(`home-week-row-${later[1]?.id}`)).not.toBeNull();
  });

  it("a failed extra page does not loop: Try again asks for it once", async () => {
    const api = famApi({ events: [...only(FAM_EV.f1, FAM_EV.f2), ...famMany(2)], pageSize: 2 });
    const r = await open(api);
    api.fail("GET", "/v1/family/events", { status: 500, code: "internal" }, Infinity);
    await r.nav.refocus();
    await r.settle();
    const reads = familyReads(api).length;
    await r.settle();
    expect(familyReads(api).length).toBe(reads);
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
  itIsAccessibleLargest("[FR-013] [US1]", "Home with Next up, This week and the filter", (v) =>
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
  it("[FR-013] the card, rows and filter reach 44 pt", async () => {
    const r = await open(withChat());
    expectTapTargets(r, "home-next-card", /^home-week-row-/, /^home-filter-/, "home-full-schedule");
  });
});
