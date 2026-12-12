/**
 * [US5-AS1, US5-AS2, US5-AS5, US4-AS1, US4-AS6, US1-AS8, FR-007, FR-008, FR-017, SC-007, XI] The team schedule, in its three variants: admin
 * `.../teams/[teamId]/schedule`, coach `@/app/(tabs)/admin/teams/[teamId]/schedule`, guardian `@/app/(tabs)/kids/[childId]/teams/[teamId]/schedule`.
 * Wording (contracts/api.md "Wording" row "Team schedule"): title `<team>`; header guardian `<child> · <org> · <season>`, coach and admin `<org> · <season>`; week groups
 * from `today` (the response's, never the phone's): `This week · Sep 6 – 12`, `Next week · Sep 13 – 19`, `Week of Sep 20` (Monday to Sunday); rows: day, line, location,
 * `Cancelled · <Reason>`, `Changed: was …`; `Show past (<n>)` at the end (n as sent), newest first. Lost access on the next load (US4-AS6, US5-AS5): coach `You're no
 * longer a coach of <team>.` then `dismissTo('/(tabs)/admin')`; guardian `<child> is no longer on <team>.` then `dismissTo('/(tabs)/kids')`, the names from the last good load.
 * Data (`fake-api/schedules.ts`): today Tue Sep 7, 2027, so Monday Sep 6 starts this week: e1 Tue 9/7, e2 Thu 9/9 (cancelled, lightning), e3 Sat 9/11 (game, changed) are
 * this week; e4 Tue 9/14 next week; e5 Tue 9/21 and e6 Sat 9/25 the week of Sep 20. past: e91 Tue 8/31, e92 Sat 8/28 (counts.past 2 as sent).
 * Ids: `e2e/flows/TESTIDS.md` "011 Schedules test ids" (team-schedule-*). Every absent or hidden case is paired, in the same test, with a seeded present case
 * (the fake answers 404 for a route nobody seeded).
 */
import { describe, expect, it, jest } from "@jest/globals";
import { fireEvent, userEvent } from "@testing-library/react-native";
import AdminSchedule from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/schedule";
import CoachSchedule from "@/app/(tabs)/admin/teams/[teamId]/schedule";
import GuardianSchedule from "@/app/(tabs)/kids/[childId]/teams/[teamId]/schedule";
import type { RenderedApp } from "../_helpers";
import { itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { harness } from "../fake-api/harness";
import { rosterApi } from "../fake-api/rosters";
import { EV, ev, ID, navy, type SchInit, schedulesOn } from "../fake-api/schedules";
import { aliceMe, c1AsAlice } from "../fixtures";
import { renderApp } from "../render";
import {
  ADMIN_TEAM,
  adminParams,
  expectHeaders,
  expectTapTargets,
  KID_TEAM,
  spoken,
} from "../schedules-support";

const WEEK = (monday: string) => `team-schedule-week-${monday}`;
const GUARDIAN_ITEMS = [
  {
    registrationId: ID.reg,
    team: { id: ID.navy, name: "3rd–4th Navy" },
    next: null,
    nextOpen: null,
    hasPast: true,
  },
];
const openAdmin = (init: SchInit = { admin: true }) => {
  const api = schedulesOn(rosterApi(), init);
  return renderApp(<AdminSchedule />, { api, params: adminParams() }).then((r) => ({ r, api }));
};
const openCoach = (init: SchInit = { coach: true }) => {
  const api = schedulesOn(newApi({ me: aliceMe }), init);
  return renderApp(<CoachSchedule />, { api, params: { teamId: ID.navy } }).then((r) => ({
    r,
    api,
  }));
};
const openGuardian = (init: Partial<SchInit> = {}) => {
  const api = schedulesOn(newApi({ me: aliceMe, children: [c1AsAlice()] as never }), {
    guardian: { childId: ID.child, firstName: "Leo", items: GUARDIAN_ITEMS },
    ...init,
  });
  return renderApp(<GuardianSchedule />, {
    api,
    params: { childId: ID.child, teamId: ID.navy },
  }).then((r) => ({ r, api }));
};
const rowIds = (r: RenderedApp) =>
  r.view.queryAllByTestId(/^team-schedule-row-/).map((n) => String(n.props.testID).slice(18));
const ids = (...ns: number[]) => ns.map((n) => EV(n));
const dismissTos = (r: RenderedApp) =>
  r.router.calls.filter((c) => c.method === "dismissTo").map((c) => c.href);

describe("[US5-AS1, FR-007] titles and headers of the three variants", () => {
  it("admin and coach: title '3rd–4th Navy', header 'Boerne Youth Chargers · Fall 2027'; the title takes focus", async () => {
    const admin = await openAdmin();
    expect(admin.r.focus.testID()).toBe("team-schedule-title");
    expect(textOf(admin.r.byTestId("team-schedule-title"))).toBe("3rd–4th Navy");
    expect(textOf(admin.r.byTestId("team-schedule-header"))).toBe(
      "Boerne Youth Chargers · Fall 2027",
    );
    const coach = await openCoach();
    expect(textOf(coach.r.byTestId("team-schedule-title"))).toBe("3rd–4th Navy");
    expect(textOf(coach.r.byTestId("team-schedule-header"))).toBe(
      "Boerne Youth Chargers · Fall 2027",
    );
  });

  it("guardian: the same title and 'Leo · Boerne Youth Chargers · Fall 2027'", async () => {
    const { r } = await openGuardian();
    expect(textOf(r.byTestId("team-schedule-title"))).toBe("3rd–4th Navy");
    expect(textOf(r.byTestId("team-schedule-header"))).toBe(
      "Leo · Boerne Youth Chargers · Fall 2027",
    );
  });
});

describe("[US5-AS1, SC-007] week groups from the server's today", () => {
  it("'This week · Sep 6 – 12' (Monday to Sunday), 'Next week · Sep 13 – 19', 'Week of Sep 20', each with its events in order", async () => {
    const { r } = await openAdmin();
    expect(textOf(r.byTestId(WEEK("2027-09-06")))).toBe("This week · Sep 6 – 12");
    expect(textOf(r.byTestId(WEEK("2027-09-13")))).toBe("Next week · Sep 13 – 19");
    expect(textOf(r.byTestId(WEEK("2027-09-20")))).toBe("Week of Sep 20");
    expect(rowIds(r)).toEqual(ids(1, 2, 3, 4, 5, 6));
    expect(r.view.queryAllByTestId(/^team-schedule-week-/)).toHaveLength(3);
  });

  it("the weeks follow the response's `today`, not the phone's: with today a week later, Sep 13 – 19 is 'This week' and Sep 20 – 26 'Next week'", async () => {
    const later = navy();
    later.upcoming = later.upcoming.filter((e) => [4, 5, 6].includes(Number(e.id.slice(-12))));
    const { r } = await openAdmin({ admin: true, today: "2027-09-14", teams: [later] });
    expect(textOf(r.byTestId(WEEK("2027-09-13")))).toBe("This week · Sep 13 – 19");
    expect(textOf(r.byTestId(WEEK("2027-09-20")))).toBe("Next week · Sep 20 – 26");
    const same = await openAdmin();
    expect(textOf(same.r.byTestId(WEEK("2027-09-20")))).toBe("Week of Sep 20");
  });

  it("Sunday belongs to the week that began the Monday before: an event on Sun Sep 12 is 'This week', one on Mon Sep 13 is 'Next week'", async () => {
    const api = schedulesOn(rosterApi(), { admin: true });
    const t = api.sch.teams[0];
    if (t) {
      t.upcoming = [
        { ...t.upcoming[0], id: EV(31), date: "2027-09-12" },
        { ...t.upcoming[0], id: EV(32), date: "2027-09-13" },
      ] as never;
    }
    const r = await renderApp(<AdminSchedule />, { api, params: adminParams() });
    const inWeek = (monday: string) => textOf(r.byTestId(WEEK(monday)));
    expect(inWeek("2027-09-06")).toContain("This week");
    expect(inWeek("2027-09-13")).toContain("Next week");
    expect(rowIds(r)).toEqual(ids(31, 32));
  });
});

describe("[US5-AS1, FR-008] rows", () => {
  it("a row shows the day, the event line and the location; a game its opponent", async () => {
    const { r } = await openAdmin();
    const e1 = textOf(r.byTestId(`team-schedule-row-${EV(1)}`));
    expect(e1).toContain("Tue, Sep 7");
    expect(e1).toContain("Practice · 6:00–7:30 PM");
    expect(e1).toContain("Boerne Community Park, Field 2");
    const e6 = textOf(r.byTestId(`team-schedule-row-${EV(6)}`));
    expect(e6).toContain("Sat, Sep 25");
    expect(e6).toContain("Game vs Kerrville Kings · 9:00 AM");
    expect(e6).toContain("Kerrville Tivy Field");
  });

  it("a changed game reads 'Changed: was 10:00 AM'; a cancelled practice 'Cancelled · Lightning', also in its accessibility label", async () => {
    const { r } = await openAdmin();
    expect(textOf(r.byTestId(`team-schedule-row-${EV(3)}`))).toContain("Changed: was 10:00 AM");
    expect(textOf(r.byTestId(`team-schedule-row-${EV(1)}`))).not.toContain("Changed");
    expect(textOf(r.byTestId(`team-schedule-row-${EV(2)}`))).toContain("Cancelled · Lightning");
    expect(spoken(r.byTestId(`team-schedule-row-${EV(2)}`))).toContain("Cancelled");
    expect(spoken(r.byTestId(`team-schedule-row-${EV(1)}`))).not.toContain("Cancelled");
  });

  it("a row opens the event page of its variant", async () => {
    const admin = await openAdmin();
    await userEvent.press(admin.r.byTestId(`team-schedule-row-${EV(3)}`));
    await admin.r.settle();
    expect(admin.r.router.lastHref()).toBe(`${ADMIN_TEAM}/events/${EV(3)}`);
    const coach = await openCoach();
    await userEvent.press(coach.r.byTestId(`team-schedule-row-${EV(3)}`));
    await coach.r.settle();
    expect(coach.r.router.lastHref()).toBe(`/(tabs)/admin/teams/${ID.navy}/events/${EV(3)}`);
    const guardian = await openGuardian();
    await userEvent.press(guardian.r.byTestId(`team-schedule-row-${EV(3)}`));
    await guardian.r.settle();
    expect(guardian.r.router.lastHref()).toBe(`${KID_TEAM}/events/${EV(3)}`);
  });

  it("an empty schedule says 'Nothing on the schedule yet'; the seeded one shows rows and no such line", async () => {
    const full = await openAdmin();
    expect(full.r.queryByTestId("team-schedule-empty")).toBeNull();
    const { r } = await openAdmin({
      admin: true,
      teams: [
        navy({
          upcoming: [],
          past: [],
          counts: { toCome: 0, gamesToCome: 0, cancelledToCome: 0, past: 0 },
        }),
      ],
    });
    expect(textOf(r.byTestId("team-schedule-empty"))).toBe("Nothing on the schedule yet");
  });
});

describe("[SC-007] the clock change", () => {
  it("practices on Thu Nov 4 and Thu Nov 11, 2027 (either side of Sun Nov 7) both read '6:00–7:30 PM'", async () => {
    const team = navy({
      upcoming: [ev(41, { date: "2027-11-04" }), ev(42, { date: "2027-11-11" })],
      past: [],
    });
    const { r } = await openAdmin({ admin: true, today: "2027-11-01", teams: [team] });
    for (const n of [41, 42]) {
      expect(textOf(r.byTestId(`team-schedule-row-${EV(n)}`))).toContain("Practice · 6:00–7:30 PM");
    }
    expect(textOf(r.byTestId(`team-schedule-row-${EV(41)}`))).toContain("Thu, Nov 4");
    expect(textOf(r.byTestId(`team-schedule-row-${EV(42)}`))).toContain("Thu, Nov 11");
  });
});

describe("[US2-AS4, nav contract] the team schedule restores its scroll offset", () => {
  it("scrolled, opening an event and coming back keeps the same list, never scrolls it, and focuses the row", async () => {
    const { r } = await openAdmin();
    const list = r.view.getByTestId("screen").children[0];
    fireEvent.scroll(list as never, {
      nativeEvent: {
        contentOffset: { y: 420 },
        contentSize: { height: 2000, width: 390 },
        layoutMeasurement: { height: 844, width: 390 },
      },
    });
    const scrollTo = jest.fn();
    for (const ref of harness.scrollRefs)
      (ref.current as { scrollTo?: unknown }).scrollTo = scrollTo;
    await userEvent.press(r.byTestId(`team-schedule-row-${EV(3)}`));
    await r.settle();
    await r.nav.refocus();
    expect(r.view.getByTestId("screen").children[0]).toBe(list);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(r.focus.testID()).toBe(`team-schedule-row-${EV(3)}`);
  });
});

describe("[US5-AS2] Show past", () => {
  it("'Show past (2)' (as sent) at the end; tapping asks for past=true and adds the ended events after the weeks, newest first", async () => {
    const { r, api } = await openAdmin();
    expect(textOf(r.byTestId("team-schedule-past"))).toBe("Show past (2)");
    expect(rowIds(r)).toEqual(ids(1, 2, 3, 4, 5, 6));
    await press(r, "team-schedule-past");
    expect(api.sch.reads.at(-1)).toContain("past=true");
    expect(rowIds(r)).toEqual(ids(1, 2, 3, 4, 5, 6, 91, 92));
  });

  it("a guardian and a coach have it too", async () => {
    const guardian = await openGuardian();
    expect(textOf(guardian.r.byTestId("team-schedule-past"))).toBe("Show past (2)");
    await press(guardian.r, "team-schedule-past");
    expect(rowIds(guardian.r).slice(-2)).toEqual(ids(91, 92));
    const coach = await openCoach();
    await press(coach.r, "team-schedule-past");
    expect(rowIds(coach.r).slice(-2)).toEqual(ids(91, 92));
  });
});

describe("[US4-AS6] a coach who lost access", () => {
  it("a 404 on the next load announces 'You're no longer a coach of 3rd–4th Navy.' and goes to the Teams root", async () => {
    const { r, api } = await openCoach();
    expect(r.queryByTestId("team-schedule-title")).not.toBeNull();
    api.sch.coach = null;
    await r.queryClient.refetchQueries();
    await r.settle();
    expect(r.announcements).toContain("You're no longer a coach of 3rd–4th Navy.");
    expect(dismissTos(r)).toEqual(["/(tabs)/admin"]);
  });
});

describe("[T084] an admin who lost schedule access", () => {
  it("a 404 on the next load announces 'You no longer have access to schedules for Boerne Youth Chargers.' then back(); before it, nothing", async () => {
    const { r, api } = await openAdmin();
    expect(r.queryByTestId("team-schedule-title")).not.toBeNull();
    expect(r.announcements.join(" ")).not.toContain("no longer");
    expect(r.router.wentBack()).toBe(false);
    api.sch.admin = null;
    await r.queryClient.refetchQueries();
    await r.settle();
    expect(r.announcements).toContain(
      "You no longer have access to schedules for Boerne Youth Chargers.",
    );
    expect(r.router.wentBack()).toBe(true);
  });
});

describe("[US5-AS5] a guardian whose child is off the team", () => {
  it("a 404 on the next load announces 'Leo is no longer on 3rd–4th Navy.' (names from the last good load) and goes to the Kids root", async () => {
    const { r, api } = await openGuardian();
    expect(r.queryByTestId("team-schedule-title")).not.toBeNull();
    api.sch.guardian = null;
    await r.queryClient.refetchQueries();
    await r.settle();
    expect(r.announcements).toContain("Leo is no longer on 3rd–4th Navy.");
    expect(dismissTos(r)).toEqual(["/(tabs)/kids"]);
  });
});

describe("[XI] accessibility of the team schedule", () => {
  it("the title and the week headings are headers; the rows and Show past reach 44 pt", async () => {
    const { r } = await openAdmin();
    expectHeaders(r, "team-schedule-title", /^team-schedule-week-/);
    expectTapTargets(r, /^team-schedule-row-/, "team-schedule-past");
  });
  itIsAccessibleLargest("[XI]", "the admin team schedule", async () => {
    const { r } = await openAdmin();
    expect(rowIds(r).length).toBeGreaterThan(0);
    return r;
  });
  itIsAccessibleLargest("[XI]", "the coach team schedule", async () => {
    const { r } = await openCoach();
    expect(rowIds(r).length).toBeGreaterThan(0);
    return r;
  });
  itIsAccessibleLargest("[XI]", "the guardian team schedule", async () => {
    const { r } = await openGuardian();
    expect(rowIds(r).length).toBeGreaterThan(0);
    return r;
  });
});
