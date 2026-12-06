/**
 * [US2-AS1, US2-AS2, US2-AS3, US2-AS4, FR-006, FR-017, SC-007, XI] The Schedule card on the season page
 * (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/index`) and the season schedule
 * (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/schedule`).
 * Wording (contracts/api.md "Wording"): card heading `Schedule`; `<n> events to come · <m> cancelled` (`1 event`; the cancelled part omitted at 0); `See schedule`;
 * empty `Nothing on the schedule yet`. Season schedule: title `<season> schedule`; the counts line as the card, AS SENT and following the filters; filters
 * `All divisions` + each, `All <n> teams` + each of the division, `Show past`; day headings `Tue, Sep 7`; a row shows the team, the event line, `<location> · Home` /
 * `· Away`, `Cancelled · <Reason>` or `Changed`; the filters are screen state (they survive push and pop); paging follows `nextCursor` as the list reaches its end.
 * Ids: `e2e/flows/TESTIDS.md` "011 Schedules test ids" (season-schedule-*). Data: `fake-api/schedules.ts` rows below, in the server's order (start, team name, id).
 * Every absent or hidden case is paired, in the same test, with a seeded present case (the fake answers 404 for a route nobody seeded).
 */
import { describe, expect, it } from "@jest/globals";
import { act, fireEvent, userEvent } from "@testing-library/react-native";
import SeasonPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/index";
import SeasonSchedule from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/schedule";
import type { RenderedApp } from "../_helpers";
import { itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { EV, ev, game, ID, type SchInit, schedulesOn, seasonRow } from "../fake-api/schedules";
import { renderApp } from "../render";
import {
  ADMIN_SEASON,
  expectHeaders,
  expectTapTargets,
  spoken,
  stateOf,
} from "../schedules-support";
import { fullWorld, ORG1, SID, TID } from "../seasons-support";

const K2 = "d1000000-0000-4000-8000-000000000002";
const RED = TID(6);
const BLUE = TID(7);
const GOLD = ID.gold;
const NAVY = ID.navy;
const g34 = (e: ReturnType<typeof ev>, team = "3rd–4th Navy", id: string = NAVY) =>
  seasonRow(e, team, id, ID.division, "3rd–4th");
const k2 = (e: ReturnType<typeof ev>, team = "K–2nd Red", id: string = RED) =>
  seasonRow(e, team, id, K2, "K–2nd");

/** The server's order: start, then team name, then id. Two events on Sat Sep 11 (a game at 9:00 and a K-2nd practice at 10:00). */
const ROWS = () => [
  g34(ev(1, { date: "2027-09-07" })),
  g34(ev(11, { date: "2027-09-08", startTime: "17:00", endTime: "18:30" }), "3rd–4th Gold", GOLD),
  g34(ev(2, { date: "2027-09-09", cancelled: { reason: "lightning", reasonText: null } })),
  g34(game(3, { changed: { was: { startTime: "10:00" } } })),
  k2(ev(21, { date: "2027-09-11", startTime: "10:00", endTime: "11:00" })),
  g34(
    game(22, {
      date: "2027-09-25",
      opponent: "Kerrville Kings",
      homeAway: "away",
      location: "Kerrville Tivy Field",
    }),
    "3rd–4th Gold",
    GOLD,
  ),
];
const PAST = () => [g34(ev(91, { date: "2027-08-31", ended: true }))];
const DIVISIONS = [
  {
    id: ID.division,
    name: "3rd–4th",
    teams: [
      { id: GOLD, name: "3rd–4th Gold", archived: false },
      { id: NAVY, name: "3rd–4th Navy", archived: false },
    ],
  },
  {
    id: K2,
    name: "K–2nd",
    teams: [
      { id: BLUE, name: "K–2nd Blue", archived: false },
      { id: RED, name: "K–2nd Red", archived: false },
    ],
  },
];
const SCHEDULE = `/v1/admin/orgs/${ORG1}/seasons/${SID.fall27}/schedule`;

function seeded(init: SchInit = {}) {
  const api = schedulesOn(newApi(fullWorld()), { admin: true, rows: ROWS(), ...init });
  api.sch.divisions = DIVISIONS;
  return api;
}
const openPage = (api = seeded()) =>
  renderApp(<SeasonSchedule />, { api, params: { orgId: ORG1, seasonId: SID.fall27 } });
const openSeason = (api = seeded()) =>
  renderApp(<SeasonPage />, { api, params: { orgId: ORG1, seasonId: SID.fall27 } });
const rows = (r: RenderedApp) =>
  r.view.queryAllByTestId(/^season-schedule-row-/).map((n) => String(n.props.testID));
const rowText = (r: RenderedApp, n: number) => textOf(r.byTestId(`season-schedule-row-${EV(n)}`));
const lastRead = (api: ReturnType<typeof seeded>) =>
  decodeURIComponent(api.sch.reads.filter((p) => p.startsWith(SCHEDULE)).at(-1) ?? "");

describe("[US2-AS1] the season page's card", () => {
  it("'Schedule', '12 events to come · 2 cancelled' as sent by the summary, and 'See schedule'", async () => {
    const api = seeded();
    api.sch.summary = { toCome: 12, cancelledToCome: 2 };
    const r = await openSeason(api);
    expect(textOf(r.byTestId("season-schedule-card-heading"))).toBe("Schedule");
    expect(textOf(r.byTestId("season-schedule-card-counts"))).toBe(
      "12 events to come · 2 cancelled",
    );
    expect(textOf(r.byTestId("season-schedule-card-open"))).toBe("See schedule");
    await press(r, "season-schedule-card-open");
    expect(r.router.lastHref()).toBe(`${ADMIN_SEASON}/schedule`);
  });

  it("'1 event to come'; the cancelled part is omitted at 0", async () => {
    const api = seeded();
    api.sch.summary = { toCome: 1, cancelledToCome: 0 };
    expect(textOf((await openSeason(api)).byTestId("season-schedule-card-counts"))).toBe(
      "1 event to come",
    );
  });

  it("an empty season says 'Nothing on the schedule yet'", async () => {
    const api = seeded();
    api.sch.summary = { toCome: 0, cancelledToCome: 0 };
    const r = await openSeason(api);
    expect(textOf(r.byTestId("season-schedule-card-empty"))).toBe("Nothing on the schedule yet");
  });

  it("a registrar (404 from the summary) gets no card and the page is whole; the admin gets one", async () => {
    const admin = await openSeason();
    expect(admin.queryByTestId("season-schedule-card")).not.toBeNull();
    const registrar = await openSeason(
      schedulesOn(newApi(fullWorld()), { admin: { read: false, manage: false } }),
    );
    expect(registrar.queryByTestId("season-schedule-card")).toBeNull();
    expect(registrar.queryByTestId("season-name-heading")).not.toBeNull();
  });

  it("[XI] the card's heading is a header; its button reaches 44 pt", async () => {
    const r = await openSeason();
    expectHeaders(r, "season-schedule-card-heading");
    expectTapTargets(r, "season-schedule-card-open");
  });
});

describe("[US2-AS1] the season schedule", () => {
  it("focuses the title '<season> schedule'; All divisions is selected; the counts are as sent", async () => {
    const api = seeded();
    api.sch.seasonCounts = { toCome: 40, cancelledToCome: 3, past: 7 };
    const r = await openPage(api);
    expect(r.focus.testID()).toBe("season-schedule-title");
    expect(textOf(r.byTestId("season-schedule-title"))).toBe("Fall 2027 schedule");
    expect(textOf(r.byTestId("season-schedule-counts"))).toBe("40 events to come · 3 cancelled");
    expect(stateOf(r.byTestId("season-schedule-division-all")).selected).toBe(true);
    expect(stateOf(r.byTestId(`season-schedule-division-${K2}`)).selected).toBe(false);
  });

  it("rows keep the server's order; a day heading groups Sat Sep 11's two events (the game first)", async () => {
    const r = await openPage();
    expect(rows(r)).toEqual([1, 11, 2, 3, 21, 22].map((n) => `season-schedule-row-${EV(n)}`));
    const days = r.view.queryAllByTestId(/^season-schedule-day-/);
    expect(days.map((d) => textOf(d))).toEqual([
      "Tue, Sep 7",
      "Wed, Sep 8",
      "Thu, Sep 9",
      "Sat, Sep 11",
      "Sat, Sep 25",
    ]);
  });

  it("a row: team, event line, '<location> · Home' / '· Away', 'Changed' and 'Cancelled · Lightning'", async () => {
    const r = await openPage();
    const g = rowText(r, 3);
    expect(g).toContain("3rd–4th Navy");
    expect(g).toContain("Game vs Helotes Hawks · 9:00 AM");
    expect(g).toContain("Boerne Champion HS Field · Home");
    expect(g).toContain("Changed");
    expect(rowText(r, 22)).toContain("Kerrville Tivy Field · Away");
    const c = rowText(r, 2);
    expect(c).toContain("Cancelled · Lightning");
    expect(spoken(r.byTestId(`season-schedule-row-${EV(2)}`))).toContain("Cancelled");
    expect(rowText(r, 1)).not.toContain("Changed");
    expect(rowText(r, 1)).toContain("Boerne Community Park, Field 2");
  });

  it("a row opens the event on its team: the admin event route", async () => {
    const r = await openPage();
    await userEvent.press(r.byTestId(`season-schedule-row-${EV(21)}`));
    await r.settle();
    expect(r.router.lastHref()).toBe(
      `${ADMIN_SEASON}/divisions/${K2}/teams/${RED}/events/${EV(21)}`,
    );
  });

  it("the empty season says 'Nothing on the schedule yet'; the seeded one has rows and no such line", async () => {
    const full = await openPage();
    expect(full.queryByTestId("season-schedule-empty")).toBeNull();
    const empty = await openPage(seeded({ rows: [] }));
    expect(textOf(empty.byTestId("season-schedule-empty"))).toBe("Nothing on the schedule yet");
  });

  it("a reader without schedules.read (404): the screen shows no rows, and the seeded admin sees them", async () => {
    const admin = await openPage();
    expect(rows(admin).length).toBeGreaterThan(0);
    const registrar = await openPage(
      schedulesOn(newApi(fullWorld()), { admin: { read: false, manage: false }, rows: ROWS() }),
    );
    expect(rows(registrar)).toEqual([]);
  });
});

describe("[US2-AS4, nav contract] the season schedule restores its scroll offset", () => {
  it("scrolled, opening an event and coming back keeps the same list and its filters, and focuses the row", async () => {
    const r = await openPage();
    const list = r.view.getByTestId("season-schedule-list");
    fireEvent.scroll(list, {
      nativeEvent: {
        contentOffset: { y: 420 },
        contentSize: { height: 2000, width: 390 },
        layoutMeasurement: { height: 844, width: 390 },
      },
    });
    await userEvent.press(r.byTestId(`season-schedule-row-${EV(1)}`));
    await r.settle();
    await r.nav.refocus();
    expect(r.view.getByTestId("season-schedule-list")).toBe(list);
    expect(r.focus.testID()).toBe(`season-schedule-row-${EV(1)}`);
  });
});

describe("[T100] an admin who lost schedule access", () => {
  const LOST = "You no longer have access to schedules for Boerne Youth Chargers.";
  it("the sentence is announced, `back()` follows, and the season page it returns to shows it once (never a team notice)", async () => {
    const api = seeded();
    const r = await openPage(api);
    expect(r.announcements).not.toContain(LOST);
    api.sch.admin = null;
    await r.queryClient.refetchQueries();
    await r.settle();
    expect(r.announcements).toContain(LOST);
    expect(r.router.wentBack()).toBe(true);
    const page = await openSeason(api);
    expect(textOf(page.byTestId("season-page-notice"))).toBe(LOST);
    await page.nav.refocus();
    expect(page.queryByTestId("season-page-notice")).toBeNull();
  });
});

describe("[US2-AS3] filters and Show past", () => {
  it("choosing a division asks for it, moves `selected`, and shows its teams; the counts follow what the server sends", async () => {
    const api = seeded();
    const r = await openPage(api);
    expect(textOf(r.byTestId("season-schedule-counts"))).toBe("5 events to come · 1 cancelled");
    expect(r.queryByTestId("season-schedule-team-all")).toBeNull();
    await press(r, `season-schedule-division-${K2}`);
    expect(lastRead(api)).toContain(`divisionId=${K2}`);
    expect(stateOf(r.byTestId(`season-schedule-division-${K2}`)).selected).toBe(true);
    expect(stateOf(r.byTestId("season-schedule-division-all")).selected).toBe(false);
    expect(rows(r)).toEqual([`season-schedule-row-${EV(21)}`]);
    expect(textOf(r.byTestId("season-schedule-counts"))).toBe("1 event to come");
    expect(textOf(r.byTestId("season-schedule-team-all"))).toBe("All 2 teams");
    expect(r.queryByTestId(`season-schedule-team-${RED}`)).not.toBeNull();
    expect(r.queryByTestId(`season-schedule-team-${NAVY}`)).toBeNull();
  });

  it("choosing a team asks for it; All teams goes back; All divisions clears both", async () => {
    const api = seeded();
    const r = await openPage(api);
    await press(r, `season-schedule-division-${ID.division}`);
    await press(r, `season-schedule-team-${GOLD}`);
    expect(lastRead(api)).toContain(`teamId=${GOLD}`);
    expect(stateOf(r.byTestId(`season-schedule-team-${GOLD}`)).selected).toBe(true);
    expect(rows(r)).toEqual([11, 22].map((n) => `season-schedule-row-${EV(n)}`));
    await press(r, "season-schedule-team-all");
    expect(lastRead(api)).not.toContain("teamId=");
    await press(r, "season-schedule-division-all");
    expect(lastRead(api)).not.toContain("divisionId=");
    expect(rows(r)).toHaveLength(6);
  });

  it("'Show past' is a switch exposing checked; on, it asks for past=true and the ended event joins the list, oldest first; the counts stay to-come counts", async () => {
    const api = seeded({ rows: [...PAST(), ...ROWS()] });
    const r = await openPage(api);
    expect(stateOf(r.byTestId("season-schedule-past")).checked).toBe(false);
    expect(r.queryByTestId(`season-schedule-row-${EV(91)}`)).toBeNull();
    const counts = textOf(r.byTestId("season-schedule-counts"));
    await press(r, "season-schedule-past");
    expect(lastRead(api)).toContain("past=true");
    expect(stateOf(r.byTestId("season-schedule-past")).checked).toBe(true);
    expect(rows(r)[0]).toBe(`season-schedule-row-${EV(91)}`);
    expect(rows(r)).toHaveLength(7);
    expect(textOf(r.byTestId("season-schedule-counts"))).toBe(counts);
  });

  it("the filters are screen state: a row pushed and Back leave them as they were", async () => {
    const api = seeded();
    const r = await openPage(api);
    await press(r, `season-schedule-division-${K2}`);
    await userEvent.press(r.byTestId(`season-schedule-row-${EV(21)}`));
    await r.settle();
    await r.nav.refocus();
    expect(stateOf(r.byTestId(`season-schedule-division-${K2}`)).selected).toBe(true);
    expect(rows(r)).toEqual([`season-schedule-row-${EV(21)}`]);
  });
});

describe("[US2-AS1] paging follows nextCursor", () => {
  it("a page of two rows, then the next two when the list reaches its end, then the last; the cursor is the server's, passed back as it came", async () => {
    const api = seeded({ pageSize: 2 });
    const r = await openPage(api);
    expect(rows(r)).toHaveLength(2);
    const list = r.byTestId("season-schedule-list");
    await act(async () => {
      fireEvent(list, "endReached");
    });
    await r.settle();
    expect(rows(r)).toHaveLength(4);
    const reads = api.sch.reads.filter((p) => p.startsWith(SCHEDULE));
    const cursor = new URL(`http://x${reads.at(-1)}`).searchParams.get("cursor");
    expect(cursor).toBeTruthy();
    await act(async () => {
      fireEvent(r.byTestId("season-schedule-list"), "endReached");
    });
    await r.settle();
    expect(rows(r)).toEqual([1, 11, 2, 3, 21, 22].map((n) => `season-schedule-row-${EV(n)}`));
    const before = api.sch.reads.length;
    await act(async () => {
      fireEvent(r.byTestId("season-schedule-list"), "endReached");
    });
    await r.settle();
    expect(api.sch.reads.length).toBe(before);
  });
});

describe("[XI] accessibility of the season schedule", () => {
  it("the title and the day headings are headers; filters, Show past and rows reach 44 pt", async () => {
    const r = await openPage();
    expectHeaders(r, "season-schedule-title", /^season-schedule-day-/);
    expectTapTargets(
      r,
      "season-schedule-division-all",
      `season-schedule-division-${K2}`,
      "season-schedule-past",
      /^season-schedule-row-/,
    );
  });
  itIsAccessibleLargest("[XI]", "the season schedule", async () => {
    const r = await openPage();
    expect(rows(r).length).toBeGreaterThan(0);
    return r;
  });
  itIsAccessibleLargest("[XI]", "the season page with the Schedule card", async () => {
    const r = await openSeason();
    expect(r.queryByTestId("season-schedule-card")).not.toBeNull();
    return r;
  });
});
