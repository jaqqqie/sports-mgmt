/**
 * [US1-AS1, US1-AS7, US4-AS1, US4-AS2, FR-001, FR-007, FR-008, FR-017, SC-004, SC-007, XI] The Schedule card on the admin team page
 * (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/index`) and on the coach team page
 * (`@/app/(tabs)/admin/teams/[teamId]/index`), above the Roster card.
 * Wording (contracts/api.md "Wording", "Schedule card"): heading `Schedule`; counts `<n> to come · <g> games` AS SENT (`1 game`; the `· <g> games`
 * part omitted at 0); up to three rows (day, event line, location; cancelled: `Cancelled · <Reason>`; changed: `Changed: was <values>`); buttons `Add event`,
 * `See full schedule`; empty `Nothing on the schedule yet`; read-only when the team or season is archived (no add button); coach: `Add practice` and
 * `Games are set by <org>.` (head), `<org> sets the schedule.` (assistant). The card is absent when the schedule read answers 404.
 * Ids: `e2e/flows/TESTIDS.md` "011 Schedules test ids" (schedule-*). Data: `fake-api/schedules.ts` (SC-004's team: counts 28 / 9 sent, six events in `upcoming`).
 * Every absent or hidden case is paired, in the same test, with a seeded present case: the fake answers 404 for a route nobody seeded.
 */
import { describe, expect, it } from "@jest/globals";
import type { CoachTeamDetail, MeResponse, MyTeamsResponse } from "@sm/contracts";
import { userEvent } from "@testing-library/react-native";
import TeamPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/index";
import CoachTeamPage from "@/app/(tabs)/admin/teams/[teamId]/index";
import { itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { rosterApi } from "../fake-api/rosters";
import { EV, gold, navy, ORG_NAME, schedulesOn } from "../fake-api/schedules";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";
import {
  ADMIN_TEAM,
  adminParams,
  expectHeaders,
  expectTapTargets,
  ID,
  spoken,
  textsOf,
} from "../schedules-support";
import { testIdOrder } from "../seasons-support";

const openAdmin = (init: Parameters<typeof schedulesOn>[1] = { admin: true }) =>
  renderApp(<TeamPage />, { api: schedulesOn(rosterApi(), init), params: adminParams() });
const row = (r: Awaited<ReturnType<typeof openAdmin>>, n: number) =>
  textOf(r.byTestId(`schedule-row-${EV(n)}`));

describe("[US1-AS1, SC-004] what the admin card shows", () => {
  it("the heading 'Schedule' and the counts as sent: '28 to come · 9 games' while `upcoming` holds six events (the app never counts them)", async () => {
    const r = await openAdmin();
    expect(textOf(r.byTestId("schedule-heading"))).toBe("Schedule");
    expect(textOf(r.byTestId("schedule-counts"))).toBe("28 to come · 9 games");
  });

  it("'1 game' in the singular; the '· games' part is omitted at 0", async () => {
    const one = await openAdmin({
      admin: true,
      teams: [navy({ counts: { toCome: 5, gamesToCome: 1, cancelledToCome: 0, past: 0 } })],
    });
    expect(textOf(one.byTestId("schedule-counts"))).toBe("5 to come · 1 game");
    const none = await openAdmin({
      admin: true,
      teams: [navy({ counts: { toCome: 12, gamesToCome: 0, cancelledToCome: 0, past: 0 } })],
    });
    expect(textOf(none.byTestId("schedule-counts"))).toBe("12 to come");
  });

  it("shows the next three events, not the fourth: Tue Sep 7 practice, the cancelled Thu Sep 9 practice, the Sat Sep 11 game", async () => {
    const r = await openAdmin();
    const ids = r.view.queryAllByTestId(/^schedule-row-/).map((n) => String(n.props.testID));
    expect(ids).toEqual([1, 2, 3].map((n) => `schedule-row-${EV(n)}`));
    const first = row(r, 1);
    expect(first).toContain("Tue, Sep 7");
    expect(first).toContain("Practice · 6:00–7:30 PM");
    expect(first).toContain("Boerne Community Park, Field 2");
  });

  it("a game row reads 'Game vs Helotes Hawks · 9:00 AM' with 'Changed: was 10:00 AM' (the server's was.startTime, 10:00)", async () => {
    const r = await openAdmin();
    const g = row(r, 3);
    expect(g).toContain("Sat, Sep 11");
    expect(g).toContain("Game vs Helotes Hawks · 9:00 AM");
    expect(g).toContain("Boerne Champion HS Field");
    expect(g).toContain("Changed: was 10:00 AM");
    expect(row(r, 1)).not.toContain("Changed");
  });

  it("[XI] a cancelled row says 'Cancelled · Lightning' in its text, and a screen reader hears 'Cancelled', not only a strike-through", async () => {
    const r = await openAdmin();
    expect(row(r, 2)).toContain("Cancelled · Lightning");
    expect(spoken(r.byTestId(`schedule-row-${EV(2)}`))).toContain("Cancelled");
    expect(spoken(r.byTestId(`schedule-row-${EV(1)}`))).not.toContain("Cancelled");
  });

  it("a row opens the event page", async () => {
    const r = await openAdmin();
    await userEvent.press(r.byTestId(`schedule-row-${EV(3)}`));
    await r.settle();
    expect(r.router.lastHref()).toBe(`${ADMIN_TEAM}/events/${EV(3)}`);
  });

  it("the buttons: 'Add event' opens the form, 'See full schedule' opens the team schedule", async () => {
    const r = await openAdmin();
    expect(textOf(r.byTestId("schedule-add-event"))).toBe("Add event");
    expect(textOf(r.byTestId("schedule-see-all"))).toBe("See full schedule");
    await press(r, "schedule-add-event");
    expect(r.router.lastHref()).toBe(`${ADMIN_TEAM}/add-event`);
    await press(r, "schedule-see-all");
    expect(r.router.lastHref()).toBe(`${ADMIN_TEAM}/schedule`);
  });

  it("sits above the Roster card", async () => {
    const r = await openAdmin();
    const order = testIdOrder(r);
    expect(order.indexOf("schedule-card")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("schedule-card")).toBeLessThan(order.indexOf("roster-card"));
  });

  it("an empty schedule says 'Nothing on the schedule yet' and still offers Add event; the seeded team beside it shows rows", async () => {
    const full = await openAdmin();
    expect(full.queryByTestId("schedule-empty")).toBeNull();
    const r = await openAdmin({
      admin: true,
      teams: [
        navy({
          upcoming: [],
          past: [],
          counts: { toCome: 0, gamesToCome: 0, cancelledToCome: 0, past: 0 },
        }),
      ],
    });
    expect(textOf(r.byTestId("schedule-empty"))).toBe("Nothing on the schedule yet");
    expect(r.view.queryAllByTestId(/^schedule-row-/)).toHaveLength(0);
    expect(r.queryByTestId("schedule-add-event")).not.toBeNull();
  });
});

describe("[T101] the empty state follows the server's counts", () => {
  it("nothing to come but one cancelled (toCome 0, cancelledToCome 1) shows the counts line, not 'Nothing on the schedule yet'; all zeros shows the empty line", async () => {
    const cancelledOnly = await openAdmin({
      admin: true,
      teams: [
        navy({
          upcoming: [],
          past: [],
          counts: { toCome: 0, gamesToCome: 0, cancelledToCome: 1, past: 0 },
        }),
      ],
    });
    expect(cancelledOnly.queryByTestId("schedule-empty")).toBeNull();
    const none = await openAdmin({
      admin: true,
      teams: [
        navy({
          upcoming: [],
          past: [],
          counts: { toCome: 0, gamesToCome: 0, cancelledToCome: 0, past: 0 },
        }),
      ],
    });
    expect(none.queryByTestId("schedule-empty")).not.toBeNull();
  });
});

describe("[US1-AS7] read-only and hidden", () => {
  it("an archived team shows its events with no Add event; the live team has it", async () => {
    const live = await openAdmin();
    expect(live.queryByTestId("schedule-add-event")).not.toBeNull();
    const archived = await openAdmin({ admin: true, teams: [navy({ archived: true })] });
    expect(archived.queryByTestId("schedule-card")).not.toBeNull();
    expect(archived.view.queryAllByTestId(/^schedule-row-/)).toHaveLength(3);
    expect(archived.queryByTestId("schedule-add-event")).toBeNull();
  });

  it("an archived season: the same, read-only", async () => {
    const archived = await openAdmin({ admin: true, seasonArchived: true });
    expect(archived.queryByTestId("schedule-card")).not.toBeNull();
    expect(archived.queryByTestId("schedule-add-event")).toBeNull();
  });

  it("[FR-001] a reader without schedules.read (404): no card at all, and the page still renders; the seeded admin sees it", async () => {
    const seeded = await openAdmin();
    expect(seeded.queryByTestId("schedule-card")).not.toBeNull();
    const hidden = await openAdmin({ admin: { read: false, manage: false } });
    expect(hidden.queryByTestId("schedule-card")).toBeNull();
    expect(hidden.queryByTestId("schedule-heading")).toBeNull();
    expect(hidden.queryByTestId("roster-card")).not.toBeNull();
  });

  it("a reader who may read but not manage sees the rows and no Add event (can.addGame / can.addPractice are false)", async () => {
    const full = await openAdmin();
    expect(full.queryByTestId("schedule-add-event")).not.toBeNull();
    const reader = await openAdmin({ admin: { read: true, manage: false } });
    expect(reader.view.queryAllByTestId(/^schedule-row-/)).toHaveLength(3);
    expect(reader.queryByTestId("schedule-add-event")).toBeNull();
  });
});

describe("[XI] the admin card's accessibility", () => {
  it("the heading is a header; Add event, See full schedule and every row reach 44 pt", async () => {
    const r = await openAdmin();
    expectHeaders(r, "schedule-heading");
    expectTapTargets(r, "schedule-add-event", "schedule-see-all", /^schedule-row-/);
  });
  itIsAccessibleLargest("[XI]", "the admin team page with the Schedule card", async () => {
    const r = await openAdmin();
    expect(r.queryByTestId("schedule-card")).not.toBeNull();
    return r;
  });
});

/* ---------------------------------- the coach card ---------------------------------- */

const ORG = ID.org;
const TEAM = ID.navy;
const coachRole = { key: "coach", label: "Coach", pluralLabel: "Coaches" };
const head = { key: "head", label: "Head coach" } as const;
const season = {
  id: ID.season,
  name: "Fall 2027",
  status: "current",
  startDate: "2027-08-03",
  endDate: "2027-11-14",
} as const;
const DETAIL = {
  org: { id: ORG, name: ORG_NAME },
  leagueName: null,
  team: { id: TEAM, name: "3rd–4th Navy" },
  division: { name: "3rd–4th", basis: "grade", rangeFrom: 3, rangeTo: 4, weightLimitLb: 100 },
  season: { ...season, ageAsOf: "2027-09-01" },
  staff: [{ name: "Luis Ortega", role: coachRole, position: head, isMe: true }],
  admins: [{ name: "Dana Whitfield" }],
  me: { assignmentId: "a5000000-0000-4000-8000-000000000001", version: 1 },
  roster: { players: [] },
} as unknown as CoachTeamDetail;
const TEAMS = {
  orgs: [
    {
      org: DETAIL.org,
      seasons: [
        {
          season,
          teams: [
            {
              teamId: TEAM,
              teamName: "3rd–4th Navy",
              role: coachRole,
              position: head,
              others: [],
            },
          ],
        },
      ],
    },
  ],
} as unknown as MyTeamsResponse;
const coachMe: MeResponse = { ...aliceMe, teams: { count: 1, memberOrgCount: 1 } };
const openCoach = (init: Parameters<typeof schedulesOn>[1] = { coach: true }) =>
  renderApp(<CoachTeamPage />, {
    api: schedulesOn(
      newApi({ me: coachMe, coach: { teams: TEAMS, details: { [TEAM]: DETAIL } } }),
      init,
    ),
    params: { teamId: TEAM },
  });

describe("[US4-AS1, US4-AS2] the coach card", () => {
  it("the head coach: the same card with 'Add practice' and 'Games are set by Boerne Youth Chargers.'", async () => {
    const r = await openCoach({ coach: { head: true } });
    expect(textOf(r.byTestId("schedule-counts"))).toBe("28 to come · 9 games");
    expect(textOf(r.byTestId("schedule-add-practice"))).toBe("Add practice");
    expect(r.queryByTestId("schedule-add-event")).toBeNull();
    expect(textOf(r.byTestId("schedule-coach-line"))).toBe(
      "Games are set by Boerne Youth Chargers.",
    );
    await press(r, "schedule-add-practice");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/teams/${TEAM}/add-practice`);
  });

  it("an assistant: the rows and 'Boerne Youth Chargers sets the schedule.', no add button; the head coach beside has one", async () => {
    const headCoach = await openCoach({ coach: { head: true } });
    expect(headCoach.queryByTestId("schedule-add-practice")).not.toBeNull();
    const r = await openCoach({ coach: { head: false } });
    expect(r.view.queryAllByTestId(/^schedule-row-/)).toHaveLength(3);
    expect(r.queryByTestId("schedule-add-practice")).toBeNull();
    expect(textOf(r.byTestId("schedule-coach-line"))).toBe(
      "Boerne Youth Chargers sets the schedule.",
    );
  });

  it("'See full schedule' opens the coach schedule; a row opens the coach event page", async () => {
    const r = await openCoach();
    await press(r, "schedule-see-all");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/teams/${TEAM}/schedule`);
    await userEvent.press(r.byTestId(`schedule-row-${EV(1)}`));
    await r.settle();
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/teams/${TEAM}/events/${EV(1)}`);
  });

  it("a 404 (nothing seeded, or the assignment ended) shows no card; the seeded coach sees it", async () => {
    const seeded = await openCoach();
    expect(seeded.queryByTestId("schedule-card")).not.toBeNull();
    const hidden = await openCoach({ coach: false });
    expect(hidden.queryByTestId("schedule-card")).toBeNull();
    expect(hidden.queryByTestId("coach-team-heading")).not.toBeNull();
  });

  it("[XI] the coach card's heading is a header; its buttons and rows reach 44 pt; a cancelled row says 'Cancelled'", async () => {
    const r = await openCoach();
    expectHeaders(r, "schedule-heading");
    expectTapTargets(r, "schedule-add-practice", "schedule-see-all", /^schedule-row-/);
    expect(spoken(r.byTestId(`schedule-row-${EV(2)}`))).toContain("Cancelled");
    expect(textsOf(r, `schedule-row-${EV(2)}`)[0]).toContain("Cancelled · Lightning");
  });
  itIsAccessibleLargest("[XI]", "the coach team page with the Schedule card", async () => {
    const r = await openCoach();
    expect(r.queryByTestId("schedule-card")).not.toBeNull();
    return r;
  });
});

describe("[FR-009] nothing is shared across teams", () => {
  it("the card shows this team's events only: Gold's practice never appears on Navy's card", async () => {
    const r = await openAdmin({ admin: true, teams: [navy(), gold()] });
    expect(r.queryByTestId(`schedule-row-${EV(11)}`)).toBeNull();
  });
});
