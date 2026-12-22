/**
 * [US1-AS1, US1-AS7, US4-AS1, US4-AS2, FR-001, FR-007, FR-008, FR-017, SC-004, SC-007, XI] The schedule row on the admin team page (040)
 * (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/index`) and the Schedule card on the coach team page
 * (`@/app/(tabs)/teams/[teamId]/index`), above the Roster card.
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
import CoachTeamPage from "@/app/(tabs)/teams/[teamId]/index";
import { itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { rosterApi } from "../fake-api/rosters";
import { EV, navy, ORG_NAME, schedulesOn } from "../fake-api/schedules";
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

const openAdmin = (init: Parameters<typeof schedulesOn>[1] = { admin: true }) =>
  renderApp(<TeamPage />, { api: schedulesOn(rosterApi(), init), params: adminParams() });
const lines = (r: Awaited<ReturnType<typeof openAdmin>>) => textOf(r.byTestId("schedule-see-all"));
const counts = (toCome: number, gamesToCome = 0, cancelledToCome = 0) => ({
  toCome,
  gamesToCome,
  cancelledToCome,
  past: 0,
});

describe("[040 A4] the admin team page's schedule row", () => {
  it("the next event and the counts as sent (28 and 9 while `upcoming` holds six: the app never counts them); no list of events", async () => {
    const r = await openAdmin();
    expect(lines(r)).toContain("28 to come · 9 games");
    expect(lines(r)).toMatch(/practice Tue, Sep 7, 6:00 PM/i);
    expect(r.view.queryAllByTestId(/^schedule-row-/)).toHaveLength(0);
  });

  it("the next event is one that is on: a cancelled one is passed over", async () => {
    const [first, ...rest] = navy().upcoming;
    if (!first) throw new Error("fixture");
    const cancelled = rest.find((e) => e.cancelled);
    if (!cancelled) throw new Error("no cancelled event in the fixture");
    const later = rest.filter((e) => e !== cancelled);
    const r = await openAdmin({ admin: true, teams: [navy({ upcoming: [cancelled, ...later] })] });
    expect(lines(r)).toMatch(/game Sat, Sep 11/i);
  });

  it("opens the full schedule; Add event opens the form", async () => {
    const r = await openAdmin();
    await press(r, "schedule-see-all");
    expect(r.router.lastHref()).toBe(`${ADMIN_TEAM}/schedule`);
    await press(r, "schedule-add-event");
    expect(r.router.lastHref()).toBe(`${ADMIN_TEAM}/add-event`);
  });

  it("[T101] all zeros says nothing is planned and still offers Add event; one cancelled event is not nothing", async () => {
    const none = await openAdmin({
      admin: true,
      teams: [navy({ upcoming: [], past: [], counts: counts(0) })],
    });
    expect(lines(none)).toMatch(/nothing/i);
    expect(none.queryByTestId("schedule-add-event")).not.toBeNull();
    const cancelledOnly = await openAdmin({
      admin: true,
      teams: [navy({ upcoming: [], past: [], counts: counts(0, 0, 1) })],
    });
    expect(lines(cancelledOnly)).not.toMatch(/nothing/i);
  });

  it("[US1-AS7] read-only: an archived team, an archived season and a reader keep the row, without Add event", async () => {
    for (const init of [
      { admin: true, teams: [navy({ archived: true })] },
      { admin: true, seasonArchived: true },
      { admin: { read: true, manage: false } },
    ] as Parameters<typeof schedulesOn>[1][]) {
      const r = await openAdmin(init);
      expect(r.queryByTestId("schedule-see-all")).not.toBeNull();
      expect(r.queryByTestId("schedule-add-event")).toBeNull();
      await r.view.unmount();
    }
  });

  it("[FR-001] a reader without schedules.read (404): no row, and the page still renders", async () => {
    const hidden = await openAdmin({ admin: { read: false, manage: false } });
    expect(hidden.queryByTestId("schedule-see-all")).toBeNull();
    expect(hidden.queryByTestId("schedule-add-event")).toBeNull();
    expect(hidden.queryByTestId("roster-card")).not.toBeNull();
  });

  it("[040 A6] events to come block move and archive, any event blocks delete, before a tap", async () => {
    const blocked = (r: Awaited<ReturnType<typeof openAdmin>>) =>
      ["team-move", "team-archive", "team-delete"].map(
        (id) =>
          (r.byTestId(id).props.accessibilityState as { disabled?: boolean } | undefined)
            ?.disabled === true,
      );
    const world = rosterApi();
    for (const x of world.ros.rows) x.teamId = null; // no players: only the events count
    const at = (c: ReturnType<typeof counts>) =>
      renderApp(<TeamPage />, {
        api: schedulesOn(world, { admin: true, teams: [navy({ upcoming: [], counts: c })] }),
        params: adminParams(),
      });
    expect(blocked(await at(counts(2)))).toEqual([true, true, true]);
    expect(blocked(await at({ ...counts(0), past: 1 }))).toEqual([false, false, true]);
    expect(blocked(await at(counts(0)))).toEqual([false, false, false]);
  });

  itIsAccessibleLargest("[XI]", "the admin team page with the schedule row", () => openAdmin());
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
    expect(r.router.lastHref()).toBe(`/(tabs)/teams/${TEAM}/add-practice`);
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
    expect(r.router.lastHref()).toBe(`/(tabs)/teams/${TEAM}/schedule`);
    await userEvent.press(r.byTestId(`schedule-row-${EV(1)}`));
    await r.settle();
    expect(r.router.lastHref()).toBe(`/(tabs)/teams/${TEAM}/events/${EV(1)}`);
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
