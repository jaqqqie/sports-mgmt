/**
 * The Schedule tab's list (`@/app/(tabs)/schedule/index`, ScheduleScreen; 015 US2, rebuilt by specs/032-schedule-list).
 * Weeks (Monday to Sunday, empty ones left out, the 4-week cut, pages read until the 4 weeks are in), rows (cancelled, changed, siblings,
 * opening the event page, focus back), the child filter, "See more in Month", empty / loading / error / no children, accessibility.
 * Ids: schedule-title, schedule-week-<monday>, schedule-row-<eventId>, schedule-see-more, schedule-empty, home-no-children.
 * The fake pages like the service (opaque keyset cursor on (start, id), `pageSize` caps a page): `fake-api/family-events.ts`.
 */
import { describe, expect, it } from "@jest/globals";
import { act, userEvent, waitFor, within } from "@testing-library/react-native";
import Schedule from "@/app/(tabs)/schedule/index";
import { allText, freezeToday, itIsAccessibleLargest, press, textOf } from "../_support";
import { harness } from "../fake-api/harness";
import { EV } from "../fake-api/schedules";
import { renderApp } from "../render";
import {
  eventHref,
  expectHeaders,
  expectTapTargets,
  FAM,
  FAM_EV,
  FAM_EV017,
  famApi,
  famEvents,
  famEvents017,
  familyReads,
  famMany,
  findAll,
  holdGets,
  labelOf,
  struckTexts,
  testIdsIn,
} from "../schedules-support";

freezeToday(FAM.today);

const open = (api = famApi(), extra: Record<string, unknown> = {}) =>
  renderApp(<Schedule />, { api, ...extra });
type R = Awaited<ReturnType<typeof open>>;
const rowIds = (r: R) =>
  testIdsIn(r.view.container)
    .filter((i) => i.startsWith("schedule-row-"))
    .map((i) => i.slice("schedule-row-".length));
const weekIds = (r: R) => testIdsIn(r.view.container).filter((i) => i.startsWith("schedule-week-"));
describe("[A2] [A3] grouped by Monday-to-Sunday weeks", () => {
  it("every event of both children in the next 4 weeks, in its week, in order; empty weeks and the ended one are not there", async () => {
    const r = await open();
    // today is Sat 9/11: this week 9/6-9/12, next 9/13-9/19; nothing the week of 9/20
    expect(weekIds(r)).toEqual(["schedule-week-2027-09-06", "schedule-week-2027-09-13"]);
    expect(rowIds(r)).toEqual([
      FAM_EV.f1,
      FAM_EV.f2,
      FAM_EV.f3,
      FAM_EV.f4,
      FAM_EV.f5,
      FAM_EV.f6,
      FAM_EV.f7,
    ]);
    expect(rowIds(r)).not.toContain(FAM_EV.f0);
    const thisWeek = within(r.byTestId("schedule-week-2027-09-06"));
    expect(thisWeek.queryByTestId(`schedule-row-${FAM_EV.f3}`)).not.toBeNull();
    expect(thisWeek.queryByTestId(`schedule-row-${FAM_EV.f4}`)).toBeNull();
  });

  it("the list ends at the 4th week: later events are not shown (Oct 2 is, Oct 9 is not)", async () => {
    const r = await open(famApi({ events: famEvents017() }));
    expect(weekIds(r)).toContain("schedule-week-2027-09-27");
    expect(rowIds(r)).toContain(FAM_EV017.m1);
    expect(rowIds(r)).not.toContain(FAM_EV017.m2);
    expect(rowIds(r)).not.toContain(FAM_EV017.m3);
  });

  it("the heading is 'Schedule', a header; focus lands on it", async () => {
    const r = await open();
    expect(textOf(r.byTestId("schedule-title"))).toBe("Schedule");
    expectHeaders(r, "schedule-title");
    expect(r.focus.testID()).toBe("schedule-title");
  });

  it("each row says the day's event: title with the team, time, child and location", async () => {
    const r = await open();
    const text = textOf(r.byTestId(`schedule-row-${FAM_EV.f1}`));
    for (const part of ["Hawks 10U", "Game vs Riverside", "9:00 AM"]) expect(text).toContain(part);
    for (const part of ["Ava", "Field 3"])
      expect(labelOf(r.byTestId(`schedule-row-${FAM_EV.f1}`))).toContain(part);
  });

  it("two events at one start, from two teams, both show", async () => {
    const r = await open(famApi({ events: famMany(1) })); // Hawks and Comets practice at 18:00 on the same day
    expect(rowIds(r)).toHaveLength(2);
  });
});

describe("[US2 AS-2] cancelled and changed", () => {
  it("a cancelled row: the Cancelled label, a struck-through title, 'Cancelled · Lightning', spoken", async () => {
    const r = await open();
    const row = r.byTestId(`schedule-row-${FAM_EV.f4}`);
    expect(textOf(row)).toContain("Cancelled");
    expect(textOf(row)).toContain("Cancelled · Lightning");
    expect(struckTexts(row).join(" ")).toContain("Practice");
    expect(labelOf(row)).toContain("Cancelled · Lightning");
  });

  it("a changed row: the Changed label and the old time, spoken", async () => {
    const r = await open();
    const row = r.byTestId(`schedule-row-${FAM_EV.f5}`);
    expect(textOf(row)).toContain("Changed");
    expect(textOf(row)).toContain("was 10:00 AM");
    expect(labelOf(row)).toContain("was 10:00 AM");
    expect(labelOf(row)).toContain("Changed");
    expect(struckTexts(row)).toEqual([]);
  });

  it("an ordinary row has neither", async () => {
    const r = await open();
    const text = textOf(r.byTestId(`schedule-row-${FAM_EV.f3}`));
    expect(text).not.toContain("Cancelled");
    expect(text).not.toContain("Changed");
  });
});

describe("[US2 AS-3] siblings on one team", () => {
  it("the team's event shows once, naming 'Ava and Ben'", async () => {
    const r = await open();
    expect(r.view.queryAllByTestId(`schedule-row-${FAM_EV.f6}`)).toHaveLength(1);
    expect(labelOf(r.byTestId(`schedule-row-${FAM_EV.f6}`))).toContain("Ava and Ben");
  });

  it("tapping it opens the event page of the first child by first name (Ava), over Schedule", async () => {
    const r = await open();
    await press(r, `schedule-row-${FAM_EV.f6}`);
    expect(r.router.lastHref()).toBe(eventHref("schedule", FAM.ava, FAM.rangers, FAM_EV.f6));
    expect(r.router.calls.at(-1)?.method).toBe("push");
  });

  it("a row of one child opens that child's page (Ben's Comets event opens as Ben)", async () => {
    const r = await open();
    await press(r, `schedule-row-${FAM_EV.f4}`);
    expect(r.router.lastHref()).toBe(eventHref("schedule", FAM.ben, FAM.comets, FAM_EV.f4));
  });
});

describe("[A4] pages are read until the 4 weeks are in", () => {
  // famMany: Hawks practices on consecutive days from Oct 1 (EV 300..), with a Comets practice at the same start every 5th day. The 4th week ends Oct 3.
  it("reads on without scrolling while a page ends inside the 4 weeks, shows each event once, and stops after", async () => {
    const api = famApi({ events: famMany(12), pageSize: 2 });
    const r = await open(api);
    expect(rowIds(r)).toEqual([EV(300), EV(600), EV(301), EV(302)]);
    expect(new Set(rowIds(r)).size).toBe(4);
    const reads = familyReads(api).map((c) => c.path);
    expect(reads[0]).not.toContain("cursor=");
    expect(reads[1]).toContain("cursor=");
    expect(reads.length).toBeLessThanOrEqual(3);
    const count = reads.length;
    await r.settle();
    expect(familyReads(api)).toHaveLength(count);
  });

  it("a failed next page keeps the rows already loaded and shows the error box with Try again", async () => {
    const api = famApi({ events: famMany(12), pageSize: 2 });
    api.fail("GET", /cursor=/, { status: 500, code: "internal" }, 3);
    const r = await open(api);
    await waitFor(() => expect(within(r.view.container).queryByTestId("banner")).not.toBeNull());
    expect(rowIds(r).length).toBeGreaterThan(0);
  });
});

describe("[A4] See more in Month", () => {
  it("switches to Month showing the month after the list's last day (Oct 3 -> October 2027)", async () => {
    const r = await open(famApi({ events: famEvents017() }));
    await press(r, "schedule-see-more");
    expect(r.byTestId("schedule-mode-month").props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(textOf(r.byTestId("schedule-month-title"))).toBe("October 2027");
  });

  it("tapping the Month switch still opens today's month", async () => {
    const r = await open(famApi({ events: famEvents017() }));
    await press(r, "schedule-mode-month");
    expect(textOf(r.byTestId("schedule-month-title"))).toBe("September 2027");
  });
});

describe("[US2 AS-5] nothing to show", () => {
  it("no upcoming events, with children: 'Nothing scheduled' and the empty body", async () => {
    const r = await open(famApi({ events: [] }));
    expect(textOf(r.byTestId("schedule-empty"))).toContain("Nothing in the next 4 weeks");
    expect(allText(r)).toContain("Games and practices show up here once they're added.");
    expect(rowIds(r)).toEqual([]);
    expect(r.queryByTestId("schedule-mode-month")).not.toBeNull();
  });

  it("events only after the 4 weeks: the empty box, and See more in Month opens the month after the list", async () => {
    const r = await open(famApi({ events: famEvents017().filter((e) => e.date > "2027-10-03") }));
    expect(r.queryByTestId("schedule-empty")).not.toBeNull();
    expect(rowIds(r)).toEqual([]);
    await press(r, "schedule-see-more");
    expect(textOf(r.byTestId("schedule-month-title"))).toBe("October 2027");
  });

  it("no children: the same 'No children yet' box as Home, with Add a child opening Add child over Family", async () => {
    const r = await open(famApi({ children: false, events: [] }));
    expect(textOf(r.byTestId("home-no-children"))).toContain("No children yet");
    expect(allText(r)).toContain("Add a child to see their games and practices here.");
    expect(r.queryByTestId("schedule-empty")).toBeNull();
    await userEvent.press(r.view.getByRole("button", { name: "Add a child" }));
    await r.settle();
    expect(r.router.hrefs().slice(-2)).toEqual(["/(tabs)/kids", "/(tabs)/kids/add"]);
    expect(r.router.calls.slice(-3).map((c) => c.method)).toEqual([
      "navigate",
      "dismissAll",
      "push",
    ]);
  });
});

describe("[US2 AS-6] a row opens the event over Schedule", () => {
  it("Back focuses the row that was tapped", async () => {
    const r = await open();
    await press(r, `schedule-row-${FAM_EV.f3}`);
    expect(r.router.lastHref()).toBe(eventHref("schedule", FAM.ava, FAM.hawks, FAM_EV.f3));
    await r.nav.refocus();
    expect(r.focus.testID()).toBe(`schedule-row-${FAM_EV.f3}`);
  });

  it("coming back never calls scrollTo (the scroll stays) and keeps the rows", async () => {
    const r = await open();
    let scrolls = 0;
    for (const ref of harness.scrollRefs) {
      const node = (ref as { current: { scrollTo?: unknown } | null }).current;
      if (node)
        node.scrollTo = () => {
          scrolls += 1;
        };
    }
    await press(r, `schedule-row-${FAM_EV.f3}`);
    await r.nav.refocus();
    expect(scrolls).toBe(0);
    expect(rowIds(r)).toContain(FAM_EV.f5);
  });

  it("a second press of the Schedule tab scrolls the list to the top", async () => {
    const r = await open();
    let scrolled: unknown = null;
    for (const ref of harness.scrollRefs) {
      const node = (ref as { current: { scrollTo?: unknown; scrollToLocation?: unknown } | null })
        .current;
      if (node) {
        const record = (o: unknown) => {
          scrolled = o;
        };
        node.scrollTo = record;
        node.scrollToLocation = record;
      }
    }
    expect(harness.tabRepress.size).toBeGreaterThan(0);
    for (const press of harness.tabRepress) press();
    expect(scrolled).not.toBeNull();
    expect(r.queryByTestId("schedule-title")).not.toBeNull();
  });
});

describe("[017 US1 AS-1] [017 US1 AS-2] the List / Month switch and the child chips (replaces 015 [US2 AS-7])", () => {
  it("the switch (List selected) and the chips (All selected, then Ava and Ben) are under the heading", async () => {
    const r = await open();
    expect(r.byTestId("schedule-mode-list").props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(r.byTestId("schedule-chip-all").props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(r.queryByTestId(`schedule-chip-${FAM.ava}`)).not.toBeNull();
    expect(r.queryByTestId(`schedule-chip-${FAM.ben}`)).not.toBeNull();
  });

  it("Ben chosen: only events naming Ben, in their weeks; the sibling row still names 'Ava and Ben'", async () => {
    const r = await open();
    await press(r, `schedule-chip-${FAM.ben}`);
    expect(rowIds(r)).toEqual([FAM_EV.f2, FAM_EV.f4, FAM_EV.f6]);
    expect(weekIds(r)).toEqual(["schedule-week-2027-09-06", "schedule-week-2027-09-13"]);
    expect(labelOf(r.byTestId(`schedule-row-${FAM_EV.f6}`))).toContain("Ava and Ben");
  });

  it("[017 FR-006] with Ben chosen, the sibling row opens Ben's event page, not Ava's", async () => {
    const r = await open();
    await press(r, `schedule-chip-${FAM.ben}`);
    await press(r, `schedule-row-${FAM_EV.f6}`);
    expect(r.router.lastHref()).toBe(eventHref("schedule", FAM.ben, FAM.rangers, FAM_EV.f6));
  });

  it("All again: every row is back", async () => {
    const r = await open();
    await press(r, `schedule-chip-${FAM.ben}`);
    await press(r, "schedule-chip-all");
    expect(rowIds(r)).toHaveLength(7);
  });

  it("a chosen child with nothing in the 4 weeks: the empty box", async () => {
    const r = await open(famApi({ events: famEvents().filter((e) => e.team.id === FAM.hawks) }));
    await press(r, `schedule-chip-${FAM.ben}`);
    expect(r.queryByTestId("schedule-empty")).not.toBeNull();
    expect(rowIds(r)).toEqual([]);
  });
});

describe("[Edge] failures, loading and lost access", () => {
  it("a failed first read: an error box with Try again, and Try again reads again", async () => {
    const api = famApi();
    api.fail("GET", "/v1/family/events", { status: 500, code: "internal" }, 2);
    const r = await open(api);
    expect(r.queryByTestId("banner")).not.toBeNull();
    await userEvent.press(r.byTestId("banner-retry"));
    await r.settle();
    expect(r.queryByTestId("banner")).toBeNull();
    expect(rowIds(r)).toHaveLength(7);
  });

  it("the first read shows placeholder rows, never the empty box", async () => {
    const api = famApi();
    const held = holdGets(api, /^\/v1\/family\/events$/);
    const r = await open(api);
    expect(r.queryByTestId("placeholder")).not.toBeNull();
    expect(r.queryByTestId("schedule-empty")).toBeNull();
    expect(r.queryByTestId("home-no-children")).toBeNull();
    held.release();
    await r.settle();
    expect(r.queryByTestId("placeholder")).toBeNull();
    expect(rowIds(r)).toHaveLength(7);
  });

  it("a failed refresh keeps the rows and shows the error box above them, not after the last row (convergence T032)", async () => {
    const api = famApi();
    const r = await open(api);
    expect(rowIds(r)).toHaveLength(7);
    api.fail("GET", /^\/v1\/family\/events/, { status: 500, code: "internal" }, 5);
    await r.nav.refocus();
    await waitFor(() => expect(r.queryByTestId("banner")).not.toBeNull());
    expect(rowIds(r)).toHaveLength(7);
    const ids = testIdsIn(r.view.container);
    expect(ids.indexOf("banner")).toBeLessThan(ids.findIndex((i) => i.startsWith("schedule-row-")));
  });

  it("a team the adult lost: its events go at the next refresh", async () => {
    const api = famApi();
    const r = await open(api);
    expect(rowIds(r)).toContain(FAM_EV.f3);
    api.seed({ family: { events: famEvents().filter((e) => e.team.id !== FAM.hawks) } });
    await r.nav.refocus();
    await r.settle();
    expect(rowIds(r)).not.toContain(FAM_EV.f3);
    expect(rowIds(r)).toContain(FAM_EV.f2);
  });
});

describe("[FR-013] accessibility", () => {
  itIsAccessibleLargest("[FR-013] [US2]", "Schedule list", (v) => open(famApi(), v));
  itIsAccessibleLargest("[FR-013] [US2 AS-5]", "Schedule, nothing scheduled", (v) =>
    open(famApi({ events: [] }), v),
  );
  itIsAccessibleLargest("[FR-013] [US2 AS-5]", "Schedule, no children", (v) =>
    open(famApi({ children: false, events: [] }), v),
  );
  it("[FR-013] the heading is a header; rows reach 44 pt", async () => {
    const r = await open();
    expectHeaders(r, "schedule-title");
    expectTapTargets(r, /^schedule-row-/);
  });
});
