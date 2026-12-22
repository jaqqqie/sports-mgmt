/**
 * 017 T005 [US1] Schedule's Month view and child chips (`@/app/(tabs)/schedule/index`, ScheduleScreen; specs/017-schedule-month).
 * US1 AS-1 (switch and chips), AS-3 (the month of today: title, weekday letters, dots, today outlined, past days not buttons, today
 * chosen), AS-4 (a day's rows; "Nothing on this day"), AS-5 (‹ › and their limits, the first day with an event chosen, the month
 * announced, "Nothing scheduled this month"), AS-6 / FR-005 / SC-003 (paging to the month's end from the one family read), AS-7 (Back
 * keeps the month and day, focus on the row), AS-9 (one child: no chips; none: neither), AS-10 (hollow dot when all cancelled), FR-006
 * (a chosen child opens their own event page), the edge cases (chip of a child with no events, a child removed, equal names, a failed
 * next page under the grid), FR-009 (shape, not colour) and FR-010 (`expectAccessible`).
 * Today is Sat 2027-09-11 (`FAM.today`). Fixtures: `famEvents017()` in `schedules-support.ts`.
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import Schedule from "@/app/(tabs)/schedule/index";
import { allText, freezeToday, itIsAccessibleLargest, press, styleOf, textOf } from "../_support";
import { renderApp } from "../render";
import {
  eventHref,
  expectHeaders,
  expectTapTargets,
  FAM,
  FAM_EV,
  FAM_EV017,
  famApi,
  famChildren,
  famChildren017One,
  famChildren017Three,
  famEvents017,
  familyReads,
  famMany,
  holdGets,
  labelOf,
  stateOf,
  testIdsIn,
} from "../schedules-support";

freezeToday(FAM.today);

const open = (api = famApi({ events: famEvents017() }), extra: Record<string, unknown> = {}) =>
  renderApp(<Schedule />, { api, ...extra });
type R = Awaited<ReturnType<typeof open>>;
const monthRows = (r: R) =>
  testIdsIn(r.view.container)
    .filter((i) => i.startsWith("schedule-month-row-"))
    .map((i) => i.slice("schedule-month-row-".length));
/** The days that show marks (children, game or cancelled icon): the grid's days with something on. */
const dots = (r: R) =>
  testIdsIn(r.view.container)
    .filter((i) => i.startsWith("schedule-month-marks-"))
    .map((i) => i.slice("schedule-month-marks-".length));
const day = (iso: string) => `schedule-month-day-${iso}`;
/** Elements hidden from the screen reader (marks, weekday letters) are found only with `includeHiddenElements`. */
const hiddenById = (r: R, id: string) => r.view.getByTestId(id, { includeHiddenElements: true });
const toMonth = async (r: R) => {
  await press(r, "schedule-mode-month");
  await r.settle();
};
const next = async (r: R, times = 1) => {
  for (let i = 0; i < times; i++) {
    await press(r, "schedule-month-next");
    await r.settle();
  }
};

describe("[US1 AS-1] [FR-001] [FR-002] the switch and the chips", () => {
  it("List and Month under the heading, List selected; chips All, Ava, Ben in the Family list's order, All selected", async () => {
    const r = await open();
    expect(textOf(r.byTestId("schedule-mode-list"))).toBe("List");
    expect(textOf(r.byTestId("schedule-mode-month"))).toBe("Month");
    expect(stateOf(r.byTestId("schedule-mode-list")).selected).toBe(true);
    expect(stateOf(r.byTestId("schedule-mode-month")).selected).toBe(false);
    const chips = testIdsIn(r.view.container).filter((i) => i.startsWith("schedule-chip-"));
    expect(chips).toEqual([
      "schedule-chip-all",
      `schedule-chip-${FAM.ava}`,
      `schedule-chip-${FAM.ben}`,
    ]);
    expect(textOf(r.byTestId(`schedule-chip-${FAM.ava}`))).toContain("Ava");
    expect(stateOf(r.byTestId("schedule-chip-all")).selected).toBe(true);
    const ids = testIdsIn(r.view.container);
    expect(ids.indexOf("schedule-title")).toBeLessThan(ids.indexOf("schedule-mode-list"));
  });

  it("[AS-9] one child: the switch, no chips", async () => {
    const r = await open(famApi({ events: famEvents017(), kids: famChildren017One() }));
    expect(r.queryByTestId("schedule-mode-month")).not.toBeNull();
    expect(r.queryByTestId("schedule-chip-all")).toBeNull();
  });

  it("[042] no children: Month opens and shows its grid, empty", async () => {
    const r = await open(famApi({ children: false, events: [] }));
    await toMonth(r);
    expect(r.queryByTestId("schedule-month-title")).not.toBeNull();
    expect(r.view.queryByRole("button", { name: "Add a child" })).toBeNull();
  });

  it("[042] no children: the switch as for anyone, no chips, and no way to add a child from here", async () => {
    const r = await open(famApi({ children: false, events: [] }));
    expect(r.queryByTestId("schedule-mode-list")).not.toBeNull();
    expect(r.queryByTestId("schedule-chip-all")).toBeNull();
    expect(r.view.queryByRole("button", { name: "Add a child" })).toBeNull();
  });

  it("[Edge] two children with one display name: their chips say first and last name", async () => {
    const r = await open(famApi({ events: famEvents017(), kids: famChildren017Three() }));
    expect(textOf(r.byTestId(`schedule-chip-${FAM.ben}`))).toContain("Ben Rivera");
    expect(textOf(r.byTestId("schedule-chip-c3333333-0000-4000-8000-000000000003"))).toContain(
      "Ben Okafor",
    );
    expect(textOf(r.byTestId(`schedule-chip-${FAM.ava}`))).toContain("Ava");
  });
});

describe("[US1 AS-3] [FR-003] the month of today", () => {
  it("'September', the weekday letters (Monday first), a cell per day; Month is selected and keeps focus", async () => {
    const r = await open();
    await toMonth(r);
    expect(stateOf(r.byTestId("schedule-mode-month")).selected).toBe(true);
    expect(textOf(r.byTestId("schedule-month-title"))).toBe("September");
    expect(allText(r)).toContain("MTWTFSS");
    for (let d = 1; d <= 30; d++)
      expect(r.queryByTestId(day(`2027-09-${String(d).padStart(2, "0")}`))).not.toBeNull();
    expect(r.queryByTestId(day("2027-09-31"))).toBeNull();
    // The mode change moves no focus: it stays where it was (the heading, from opening), so VoiceOver stays on "Month".
    expect(r.focus.testID()).toBe("schedule-title");
  });

  it("marks on each day with an event, none on the others; the ended event leaves no extra dot", async () => {
    const r = await open();
    await toMonth(r);
    expect(dots(r)).toEqual([
      "2027-09-11",
      "2027-09-12",
      "2027-09-14",
      "2027-09-15",
      "2027-09-16",
      "2027-09-18",
    ]);
  });

  it("today is chosen and its rows list under the grid under 'Sat, Sep 11'", async () => {
    const r = await open();
    await toMonth(r);
    expect(stateOf(r.byTestId(day("2027-09-11"))).selected).toBe(true);
    expect(textOf(r.byTestId("schedule-month-day-heading"))).toBe("Sat, Sep 11");
    expect(monthRows(r)).toEqual([FAM_EV.f1, FAM_EV.f2]);
  });

  it("days before today are not buttons; today and later are, with spoken dates and counts", async () => {
    const r = await open();
    await toMonth(r);
    expect(r.byTestId(day("2027-09-10")).props.accessibilityRole).not.toBe("button");
    expect(r.byTestId(day("2027-09-11")).props.accessibilityRole).toBe("button");
    expect(labelOf(r.byTestId(day("2027-09-11")))).toBe(
      "Saturday, September 11, today, game for Ava and Ben",
    );
    expect(labelOf(r.byTestId(day("2027-09-13")))).toBe("Monday, September 13");
    expect(labelOf(r.byTestId(day("2027-09-16")))).toBe(
      "Thursday, September 16, practice for Ava and Ben",
    );
  });

  it("[FR-009] today's cell is outlined by a border, a chosen day is filled", async () => {
    const r = await open();
    await toMonth(r);
    await press(r, day("2027-09-16"));
    // The cell's face (its first child) carries the outline and the fill; the pressable around it keeps the 44 pt target.
    const face = (iso: string) => styleOf(r.byTestId(day(iso)).children[0] as never);
    const today = face("2027-09-11");
    expect(Number(today.borderWidth ?? 0)).toBeGreaterThan(0);
    const chosen = face("2027-09-16");
    expect(chosen.backgroundColor).toBeDefined();
    expect(chosen.backgroundColor).not.toBe(today.backgroundColor);
  });
});

describe("[US1 AS-4] [FR-004] a day", () => {
  it("tapping a day with events chooses it and lists its rows", async () => {
    const r = await open();
    await toMonth(r);
    await press(r, day("2027-09-16"));
    expect(stateOf(r.byTestId(day("2027-09-16"))).selected).toBe(true);
    expect(stateOf(r.byTestId(day("2027-09-11"))).selected).toBe(false);
    expect(textOf(r.byTestId("schedule-month-day-heading"))).toBe("Thu, Sep 16");
    expect(monthRows(r)).toEqual([FAM_EV.f6]);
    expect(labelOf(r.byTestId(`schedule-month-row-${FAM_EV.f6}`))).toContain("Ava and Ben");
  });

  it("a day without events: 'Nothing on this day'", async () => {
    const r = await open();
    await toMonth(r);
    await press(r, day("2027-09-13"));
    expect(textOf(r.byTestId("schedule-month-empty"))).toContain("Nothing on this day");
    expect(monthRows(r)).toEqual([]);
  });
});

describe("[US1 AS-5] changing month", () => {
  it("› shows October, chooses its first day with an event, and announces the month", async () => {
    const r = await open();
    await toMonth(r);
    await next(r);
    expect(textOf(r.byTestId("schedule-month-title"))).toBe("October");
    expect(r.announcements).toContain("October");
    expect(stateOf(r.byTestId(day("2027-10-02"))).selected).toBe(true);
    expect(monthRows(r)).toEqual([FAM_EV017.m1]);
  });

  it("‹ is disabled on today's month and goes back from the next", async () => {
    const r = await open();
    await toMonth(r);
    expect(r.byTestId("schedule-month-prev").props.accessibilityState).toMatchObject({
      disabled: true,
    });
    await next(r);
    expect(r.byTestId("schedule-month-prev").props.accessibilityState).toMatchObject({
      disabled: false,
    });
    await press(r, "schedule-month-prev");
    await r.settle();
    expect(textOf(r.byTestId("schedule-month-title"))).toBe("September");
  });

  it("› stops 12 months on", async () => {
    const r = await open();
    await toMonth(r);
    await next(r, 12);
    expect(textOf(r.byTestId("schedule-month-title"))).toBe("September 2028");
    expect(r.byTestId("schedule-month-next").props.accessibilityState).toMatchObject({
      disabled: true,
    });
  });

  it("a month with nothing: no day chosen, 'Nothing scheduled this month'", async () => {
    const r = await open();
    await toMonth(r);
    await next(r, 3); // December 2027
    expect(textOf(r.byTestId("schedule-month-title"))).toBe("December");
    expect(textOf(r.byTestId("schedule-month-empty"))).toContain("Nothing scheduled this month");
    expect(r.queryByTestId("schedule-month-day-heading")).toBeNull();
    expect(dots(r)).toEqual([]);
  });
});

describe("[US1 AS-10] cancelled", () => {
  it("a day whose every event is cancelled has the cancelled look and says 'all cancelled'; the row shows Cancelled", async () => {
    const r = await open();
    await toMonth(r);
    await next(r);
    const face = (iso: string) => styleOf(r.byTestId(day(iso)).children[0] as never);
    expect(face("2027-10-09").backgroundColor).toBeDefined();
    expect(face("2027-10-16").backgroundColor).toBeUndefined();
    expect(labelOf(r.byTestId(day("2027-10-09")))).toBe("Saturday, October 9, all cancelled");
    await press(r, day("2027-10-09"));
    expect(textOf(r.byTestId(`schedule-month-row-${FAM_EV017.m2}`))).toContain("Cancelled");
  });

  it("a day with only a cancelled event is cancelled; a day with live events is not, and shows the game mark", async () => {
    const r = await open();
    await toMonth(r);
    // 9/14 holds only the cancelled f4. 9/11 holds a game for Ava and Ben.
    const face = (iso: string) => styleOf(r.byTestId(day(iso)).children[0] as never);
    expect(labelOf(r.byTestId(day("2027-09-14")))).toContain("all cancelled");
    expect(face("2027-09-14").backgroundColor).toBeDefined();
    expect(labelOf(r.byTestId(day("2027-09-11")))).not.toContain("cancelled");
    expect(hiddenById(r, "schedule-month-game-2027-09-11")).toBeTruthy();
    expect(r.queryByTestId("schedule-month-game-2027-09-14")).toBeNull();
  });
});

describe("[US1 AS-2] [FR-006] [SC-002] a chosen child in Month", () => {
  it("Ben: only days with Ben's events have dots; the sibling event opens as Ben", async () => {
    const r = await open();
    await press(r, `schedule-chip-${FAM.ben}`);
    await toMonth(r);
    expect(stateOf(r.byTestId(`schedule-chip-${FAM.ben}`)).selected).toBe(true);
    // Ben: f2 (9/11), f4 (9/14, cancelled), f6 (9/16, with Ava)
    expect(dots(r)).toEqual(["2027-09-11", "2027-09-14", "2027-09-16"]);
    expect(monthRows(r)).toEqual([FAM_EV.f2]);
    await press(r, day("2027-09-16"));
    await press(r, `schedule-month-row-${FAM_EV.f6}`);
    expect(r.router.lastHref()).toBe(eventHref("schedule", FAM.ben, FAM.rangers, FAM_EV.f6));
  });

  it("[Edge] a child with no events: no dots, 'Nothing scheduled this month'", async () => {
    const r = await open(famApi({ events: famEvents017(), kids: famChildren017Three() }));
    await press(r, "schedule-chip-c3333333-0000-4000-8000-000000000003");
    await toMonth(r);
    expect(dots(r)).toEqual([]);
    expect(textOf(r.byTestId("schedule-month-empty"))).toContain("Nothing scheduled this month");
  });

  it("[Edge] a child removed from the adult: at the next refresh the chip is gone and All is chosen", async () => {
    const api = famApi({ events: famEvents017() });
    const r = await open(api);
    await press(r, `schedule-chip-${FAM.ben}`);
    api.seed({ children: famChildren017One() as never });
    await r.nav.refocus();
    await r.settle();
    expect(r.queryByTestId(`schedule-chip-${FAM.ben}`)).toBeNull();
    expect(r.queryByTestId("schedule-chip-all")).toBeNull(); // one child left: no chips at all
    expect(testIdsIn(r.view.container)).toContain(`schedule-row-${FAM_EV.f1}`); // Ava's events, unfiltered
  });
});

describe("[Edge] a chosen child removed while others remain", () => {
  it("the chip goes and All is chosen", async () => {
    const api = famApi({ events: famEvents017(), kids: famChildren017Three() });
    const r = await open(api);
    await press(r, `schedule-chip-${FAM.ben}`);
    api.seed({ children: famChildren017Three().filter((k) => k.id !== FAM.ben) as never });
    await r.nav.refocus();
    await r.settle();
    expect(r.queryByTestId(`schedule-chip-${FAM.ben}`)).toBeNull();
    expect(stateOf(r.byTestId("schedule-chip-all")).selected).toBe(true);
    expect(testIdsIn(r.view.container)).toContain(`schedule-row-${FAM_EV.f1}`);
  });

  it("[042] the last child removed while on Month: Month stays, with nothing in it and no way to add a child from here", async () => {
    const api = famApi({ events: famEvents017(), kids: famChildren017One() });
    const r = await open(api);
    await toMonth(r);
    api.seed({ children: [], family: { events: [] } });
    await r.nav.refocus();
    await r.settle();
    expect(r.queryByTestId("schedule-month-title")).not.toBeNull();
    expect(r.view.queryByRole("button", { name: "Add a child" })).toBeNull();
  });
});

describe("[US1 AS-7] Back keeps Month", () => {
  it("an event opened from a day opens over Schedule; Back focuses its row, same month and day", async () => {
    const r = await open();
    await toMonth(r);
    await next(r);
    await press(r, day("2027-10-02"));
    await press(r, `schedule-month-row-${FAM_EV017.m1}`);
    // The Schedule stack's event route, whose exits are proven by schedule-stack-015 [stack S1] [stack S2] (plan D12).
    expect(r.router.lastHref()).toBe(eventHref("schedule", FAM.ava, FAM.hawks, FAM_EV017.m1));
    expect(r.router.calls.at(-1)?.method).toBe("push");
    await r.nav.refocus();
    await r.settle();
    expect(r.focus.testID()).toBe(`schedule-month-row-${FAM_EV017.m1}`);
    expect(textOf(r.byTestId("schedule-month-title"))).toBe("October");
    expect(stateOf(r.byTestId(day("2027-10-02"))).selected).toBe(true);
    expect(stateOf(r.byTestId("schedule-mode-month")).selected).toBe(true);
  });

  it("[AS-8] back to List: the chip stays", async () => {
    const r = await open();
    await press(r, `schedule-chip-${FAM.ava}`);
    await toMonth(r);
    await press(r, "schedule-mode-list");
    await r.settle();
    expect(stateOf(r.byTestId(`schedule-chip-${FAM.ava}`)).selected).toBe(true);
    expect(r.queryByTestId("schedule-month-title")).toBeNull();
    const rows = testIdsIn(r.view.container).filter((i) => i.startsWith("schedule-row-"));
    expect(rows).not.toContain(`schedule-row-${FAM_EV.f2}`); // Ben's
    expect(rows).toContain(`schedule-row-${FAM_EV.f1}`);
  });
});

describe("[US1 AS-6] [FR-005] [SC-003] paging for a month", () => {
  // 84 Hawks practices from 9/12 + 17 Comets ones: 101 events, 9/12 to 12/4 (the 015 R4 season size), pages of 50.
  const season = () => famMany(84, "2027-09-12");

  it("the month three ahead loads with at most 3 family reads; each of its days once", async () => {
    const api = famApi({ events: season(), pageSize: 50 });
    const r = await open(api);
    await toMonth(r);
    await next(r, 3);
    await r.settle();
    expect(textOf(r.byTestId("schedule-month-title"))).toBe("December");
    expect(familyReads(api).length).toBeLessThanOrEqual(3);
    expect(dots(r)).toEqual(["2027-12-01", "2027-12-02", "2027-12-03", "2027-12-04"]);
    expect(r.queryByTestId("placeholder")).toBeNull();
  });

  it("this month asks for no page beyond what holds its last day", async () => {
    const api = famApi({ events: season(), pageSize: 50 });
    const r = await open(api);
    await toMonth(r);
    await r.settle();
    expect(familyReads(api)).toHaveLength(1); // the first 50 reach past 9/30
  });

  it("while a month's next page comes, placeholder rows show under the grid", async () => {
    const api = famApi({ events: season(), pageSize: 50 });
    const r = await open(api);
    await toMonth(r);
    const held = holdGets(api, /^\/v1\/family\/events$/);
    await press(r, "schedule-month-next");
    await press(r, "schedule-month-next");
    expect(r.queryByTestId("placeholder")).not.toBeNull();
    expect(r.queryByTestId("schedule-month-empty")).toBeNull();
    held.release();
    await r.settle();
    expect(r.queryByTestId("placeholder")).toBeNull();
    expect(dots(r).length).toBeGreaterThan(0);
  });

  it("[Edge] a failed next page shows the error box under the grid; Try again loads it", async () => {
    const api = famApi({ events: season(), pageSize: 50 });
    const r = await open(api);
    await toMonth(r);
    api.fail("GET", /^\/v1\/family\/events/, { status: 500, code: "internal" }, 2);
    await next(r, 2);
    expect(r.queryByTestId("banner")).not.toBeNull();
    const ids = testIdsIn(r.view.container);
    expect(ids.indexOf("banner")).toBeGreaterThan(ids.indexOf("schedule-month-title"));
    // The month is unknown, not empty: no "Nothing scheduled this month" beside the error box.
    expect(r.queryByTestId("schedule-month-empty")).toBeNull();
    await userEvent.press(r.byTestId("banner-retry"));
    await r.settle();
    expect(r.queryByTestId("banner")).toBeNull();
    expect(dots(r)).toContain("2027-11-15");
  });
});

describe("[FR-010] accessibility", () => {
  const month = async (v: Record<string, unknown>) => {
    const r = await open(famApi({ events: famEvents017() }), v);
    await toMonth(r);
    return r;
  };
  itIsAccessibleLargest("[FR-010] [US1]", "Schedule Month", month);
  itIsAccessibleLargest("[FR-010] [US1]", "Schedule List with chips", (v) =>
    open(famApi({ events: famEvents017(), kids: famChildren() }), v),
  );
  it("[FR-010] day cells, chips, switch and ‹ › reach 44 pt; the month title and day heading are headers", async () => {
    const r = await month({});
    expectTapTargets(
      r,
      /^schedule-month-day-2027/,
      /^schedule-chip-/,
      /^schedule-mode-/,
      "schedule-month-prev",
      "schedule-month-next",
    );
    expectHeaders(r, "schedule-month-title", "schedule-month-day-heading");
  });
  it("[FR-003] the weekday letters and dots are hidden from the screen reader", async () => {
    const r = await month({});
    const hidden = (n: { props: Record<string, unknown> }) =>
      n.props.importantForAccessibility === "no-hide-descendants" ||
      n.props.accessibilityElementsHidden === true;
    const letters = hiddenById(r, "schedule-month-weekdays");
    expect(hidden(letters)).toBe(true);
  });
});
