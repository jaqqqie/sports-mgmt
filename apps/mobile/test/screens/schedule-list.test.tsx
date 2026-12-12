/**
 * 015 T005 [US2] [FR-006] [FR-008] The Schedule tab's list (`@/app/(tabs)/schedule/index`, ScheduleListScreen).
 * US2 AS-1 (every upcoming event of every child, grouped under day headings "Sat, Sep 11", each heading once, earliest first, today first
 * when something today hasn't ended), AS-2 (a cancelled row: the Cancelled label, struck-through title, "Cancelled · <Reason>"; a changed
 * one: the Changed label and "Changed: was …"), AS-3 (a sibling event is ONE row naming "Ava and Ben"; it opens the first child by first
 * name), AS-4 (more events than one page: scrolling to the end loads the next with placeholder rows; none twice, none skipped, ties at one start
 * included; the end stops asking), AS-5 (nothing upcoming: "Nothing scheduled"; no children: the same "No children yet" box as Home), AS-6 (a row
 * opens the event page over Schedule; Back focuses the row, the same list instance stays mounted so the scroll stays), (015's AS-7, "no switch, filter or calendar", is replaced
 * by 017's switch and chips), edge cases (lost access at the next refresh, error with Try again, placeholder while loading),
 * and FR-013 (`expectAccessible`).
 * Ids: schedule-title, schedule-day-<yyyy-mm-dd>, schedule-row-<eventId>, schedule-empty, home-no-children.
 * The fake pages like the service (opaque keyset cursor on (start, id), `pageSize` caps a page): `fake-api/family-events.ts`.
 */
import { describe, expect, it } from "@jest/globals";
import { act, userEvent, waitFor, within } from "@testing-library/react-native";
import Schedule from "@/app/(tabs)/schedule/index";
import { allText, freezeToday, itIsAccessibleLargest, press, textOf } from "../_support";
import { harness } from "../fake-api/harness";
import { renderApp } from "../render";
import {
  eventHref,
  expectHeaders,
  expectTapTargets,
  FAM,
  FAM_EV,
  famApi,
  famEvents,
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
const dayIds = (r: R) => testIdsIn(r.view.container).filter((i) => i.startsWith("schedule-day-"));
/** Scrolls the list to its end: the list's `onEndReached`, found by that prop (a jest list has no real scroll). */
async function reachEnd(r: R): Promise<void> {
  const node = findAll(r.view.container, (n) => typeof n.props?.onEndReached === "function")[0];
  if (!node) throw new Error("no list with onEndReached");
  await act(async () => {
    (node.props.onEndReached as (i: { distanceFromEnd: number }) => void)({ distanceFromEnd: 0 });
  });
  await r.settle();
}

describe("[US2 AS-1] grouped by day, earliest first", () => {
  it("every upcoming event of both children, under its day heading once, in order; the ended one is not there", async () => {
    const r = await open();
    expect(dayIds(r)).toEqual([
      "schedule-day-2027-09-11",
      "schedule-day-2027-09-12",
      "schedule-day-2027-09-14",
      "schedule-day-2027-09-15",
      "schedule-day-2027-09-16",
      "schedule-day-2027-09-18",
    ]);
    // within a day by start: f1 9:00 before f2 11:30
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
  });

  it("a day heading reads 'Sat, Sep 11'", async () => {
    const r = await open();
    expect(textOf(r.byTestId("schedule-day-2027-09-11"))).toBe("Sat, Sep 11");
    expect(textOf(r.byTestId("schedule-day-2027-09-18"))).toBe("Sat, Sep 18");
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
    for (const part of ["Hawks 10U", "Game vs Riverside", "9:00 AM", "Ava", "Field 3"])
      expect(text).toContain(part);
  });

  it("when nothing is left today, the first group is the first later day", async () => {
    const r = await open(
      famApi({ events: famEvents().filter((e) => e.date > FAM.today || e.ended) }),
    );
    expect(dayIds(r)[0]).toBe("schedule-day-2027-09-12");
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

  it("a changed row: the Changed label and 'Changed: was 10:00 AM', spoken", async () => {
    const r = await open();
    const row = r.byTestId(`schedule-row-${FAM_EV.f5}`);
    expect(textOf(row)).toContain("Changed");
    expect(textOf(row)).toContain("Changed: was 10:00 AM");
    expect(labelOf(row)).toContain("Changed: was 10:00 AM");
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
    expect(textOf(r.byTestId(`schedule-row-${FAM_EV.f6}`))).toContain("Ava and Ben");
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

describe("[US2 AS-4] more than one page", () => {
  // 12 Hawks practices (EV 300..311) + 3 Comets practices at the same start as Hawks' i = 0, 5, 10 (EV 600, 605, 610): 15 events, ties at the start.
  const many = () => famMany(12);
  const expected = () =>
    many()
      .sort((a, b) =>
        `${a.date}T${a.startTime}|${a.id}` < `${b.date}T${b.startTime}|${b.id}` ? -1 : 1,
      )
      .map((e) => e.id);

  it("scrolling to the end loads the next pages: all fifteen once each, in start order, none skipped (ties at one start included)", async () => {
    const api = famApi({ events: many(), pageSize: 4 });
    const r = await open(api);
    expect(rowIds(r)).toHaveLength(4);
    for (let i = 0; i < 6; i++) await reachEnd(r);
    expect(rowIds(r)).toEqual(expected());
    expect(new Set(rowIds(r)).size).toBe(15);
  });

  it("pages of ONE event, with two events at the same start straddling pages: none lost, none repeated", async () => {
    const events = famMany(6); // 6 Hawks + 2 Comets (EV 600 at the Hawks' EV 300 start; EV 605 with EV 305)
    const api = famApi({ events, pageSize: 1 });
    const r = await open(api);
    for (let i = 0; i < 10; i++) await reachEnd(r);
    expect(rowIds(r)).toEqual(
      [...events]
        .sort((a, b) =>
          `${a.date}T${a.startTime}|${a.id}` < `${b.date}T${b.startTime}|${b.id}` ? -1 : 1,
        )
        .map((e) => e.id),
    );
    expect(rowIds(r)).toHaveLength(8);
  });

  it("each next read carries the previous page's cursor and the first carries none", async () => {
    const api = famApi({ events: many(), pageSize: 4 });
    const r = await open(api);
    await reachEnd(r);
    const reads = familyReads(api).map((c) => c.path);
    expect(reads[0]).not.toContain("cursor=");
    expect(reads[1]).toContain("cursor=");
  });

  it("while the next page comes there are placeholder rows under the list", async () => {
    const api = famApi({ events: many(), pageSize: 4 });
    const r = await open(api);
    const held = holdGets(api, /^\/v1\/family\/events$/);
    await act(async () => {
      const node = findAll(r.view.container, (n) => typeof n.props?.onEndReached === "function")[0];
      const end = node?.props.onEndReached as
        | ((i: { distanceFromEnd: number }) => void)
        | undefined;
      end?.({ distanceFromEnd: 0 });
    });
    // The query's "fetching the next page" state reaches the screen on a later tick (the query library batches it).
    await waitFor(() => expect(r.queryByTestId("placeholder")).not.toBeNull());
    expect(rowIds(r)).toHaveLength(4);
    held.release();
    await r.settle();
    expect(r.queryByTestId("placeholder")).toBeNull();
    expect(rowIds(r)).toHaveLength(8);
  });

  it("at the last page the list stops asking", async () => {
    const api = famApi({ events: many(), pageSize: 4 });
    const r = await open(api);
    for (let i = 0; i < 6; i++) await reachEnd(r);
    const reads = familyReads(api).length;
    await reachEnd(r);
    await reachEnd(r);
    expect(familyReads(api)).toHaveLength(reads);
  });
});

describe("[US2 AS-5] nothing to show", () => {
  it("no upcoming events, with children: 'Nothing scheduled' and the empty body", async () => {
    const r = await open(famApi({ events: [] }));
    expect(textOf(r.byTestId("schedule-empty"))).toContain("Nothing scheduled");
    expect(allText(r)).toContain("Games and practices show up here once they're added.");
    expect(rowIds(r)).toEqual([]);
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

  it("Ben chosen: only events naming Ben, under today's day headings; the sibling row still names 'Ava and Ben'", async () => {
    const r = await open();
    await press(r, `schedule-chip-${FAM.ben}`);
    expect(rowIds(r)).toEqual([FAM_EV.f2, FAM_EV.f4, FAM_EV.f6]);
    expect(dayIds(r)).toEqual([
      "schedule-day-2027-09-11",
      "schedule-day-2027-09-14",
      "schedule-day-2027-09-16",
    ]);
    expect(textOf(r.byTestId(`schedule-row-${FAM_EV.f6}`))).toContain("Ava and Ben");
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

  it("a chosen child with nothing upcoming: 'Nothing scheduled' and the empty body", async () => {
    const r = await open(famApi({ events: famEvents().filter((e) => e.team.id === FAM.hawks) }));
    await press(r, `schedule-chip-${FAM.ben}`);
    expect(textOf(r.byTestId("schedule-empty"))).toContain("Nothing scheduled");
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

  it("a failed next page keeps the rows already loaded and shows the error box with Try again", async () => {
    const api = famApi({ events: famMany(12), pageSize: 4 });
    const r = await open(api);
    api.fail("GET", /^\/v1\/family\/events/, { status: 500, code: "internal" }, 2);
    await reachEnd(r);
    expect(rowIds(r)).toHaveLength(4);
    expect(within(r.view.container).queryByTestId("banner")).not.toBeNull();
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
  it("[FR-013] day headings are headers; rows reach 44 pt", async () => {
    const r = await open();
    expectHeaders(r, /^schedule-day-/);
    expectTapTargets(r, /^schedule-row-/);
  });
});
