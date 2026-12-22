/**
 * 014 T005 [US1] [SC-001] [FR-004] Every screen that loads a list shows placeholder rows before its first data, never a blank
 * area, then rows. One table, one case per screen of tasks T015 (admin side) and T019 (family side).
 * Per screen: hold its first GET -> "Loading" shown once, no `*-empty`, no rows; release -> rows and no "Loading".
 * Also: cached data refetching shows the data (spec edge case), and a failed load shows the error box, not "Loading".
 * The "loaded" and "error" halves pass on today's code: they pin the table's own premises (seed, route, ids). The "held"
 * half is the new behaviour: it fails today because nothing says "Loading".
 *
 * Columns: `screen` (route or component), `hold` (the GET held, by path), `rows` (a test id that is on screen once loaded),
 * `empty` (the `*-empty` id that must not show while pending; a loaded page may show some, e.g. an empty division group),
 * `inside` (a card or section: its test id is on screen while pending and holds the placeholder; the rest of the page is as today).
 */
import { afterEach, describe, expect, it } from "@jest/globals";
import { act, waitFor, within } from "@testing-library/react-native";
import type { ReactElement } from "react";
import OrgActivity from "@/app/(tabs)/admin/[orgId]/activity";
import OrgPageRoute from "@/app/(tabs)/admin/[orgId]/index";
import DivisionPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/index";
import AdminTeam from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/index";
import AdminTeamSchedule from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/schedule";
import ArchivedTeams from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/archived";
import SeasonPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/index";
import RegistrationsPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/index";
import SeasonSchedule from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/schedule";
import ArchivedSeasons from "@/app/(tabs)/admin/[orgId]/seasons/archived";
import StaffPage from "@/app/(tabs)/admin/[orgId]/staff/index";
import AdminIndex from "@/app/(tabs)/admin/index";
import LeagueActivity from "@/app/(tabs)/admin/league/[leagueId]/activity";
import LeaguePageRoute from "@/app/(tabs)/admin/league/[leagueId]/index";
import LeagueMembers from "@/app/(tabs)/admin/league/[leagueId]/members";
import ChatIndex from "@/app/(tabs)/chat/index";
import ActivityTab from "@/app/(tabs)/home/activity/index";
import ChildActivity from "@/app/(tabs)/kids/[childId]/activity";
import ChildProfile from "@/app/(tabs)/kids/[childId]/index";
import GuardianSchedule from "@/app/(tabs)/kids/[childId]/teams/[teamId]/schedule";
import Kids from "@/app/(tabs)/kids/index";
import CoachEvent from "@/app/(tabs)/teams/[teamId]/events/[eventId]/index";
import CoachTeamPage from "@/app/(tabs)/teams/[teamId]/index";
import CoachSchedule from "@/app/(tabs)/teams/[teamId]/schedule";
import MyTeams from "@/app/(tabs)/teams/index";
import { TeamView } from "@/features/teams/TeamView";
import type { RenderedApp } from "../_helpers";
import { newApi, settleReads } from "../_support";
import { AID, adminWorld, chargers, colts, orgActivityFeed } from "../admin-fixtures";
import type { FakeApiImpl } from "../fake-api";
import { CH, chatOn, roomRow } from "../fake-api/chat";
import { hcyfl, LID, leagueApi, leagueWorld } from "../fake-api/leagues-fixtures";
import { DIVS, REG, registrationApi, regSeasonWorld, row } from "../fake-api/registrations";
import { rosterApi } from "../fake-api/rosters";
import { EV, ev, ID, schedulesOn, seasonRow } from "../fake-api/schedules";
import { activityFeed, aliceMe, c1AsAlice, c2AsAlice, ID as FID, notice } from "../fixtures";
import { officeWorld } from "../office-support";
import { renderApp } from "../render";
import { adminParams } from "../schedules-support";
import {
  archivedAt,
  fall26,
  fall27,
  fullWorld,
  G,
  ORG1,
  SID,
  seasonsWorld,
  TID,
  team,
  teamsWorld,
} from "../seasons-support";

/** Holds every matching GET until released. Wraps `handle`, so the held request is not "in flight" for `settle()`. */
function holdGets(api: FakeApiImpl, path: RegExp): { release: () => void } {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const inner = api.handle.bind(api);
  api.handle = async (input, init) => {
    const pathname = new URL(String(input), "http://fake.test").pathname;
    if ((init?.method ?? "GET") === "GET" && path.test(pathname)) await gate;
    return inner(input, init);
  };
  return { release };
}

/** Makes every matching GET fail as a transport error (the fake's own `fail` is not seen by the chat and schedule fakes). */
function failGets(api: FakeApiImpl, path: RegExp): void {
  const inner = api.handle.bind(api);
  api.handle = async (input, init) => {
    const pathname = new URL(String(input), "http://fake.test").pathname;
    if ((init?.method ?? "GET") === "GET" && path.test(pathname))
      throw new TypeError("Network request failed");
    return inner(input, init);
  };
}

type Case = {
  screen: string;
  ui: () => ReactElement;
  params?: Record<string, string>;
  api: () => FakeApiImpl;
  hold: RegExp;
  rows: string | RegExp;
  empty?: string;
  inside?: string;
};
const asImpl = (api: unknown) => api as FakeApiImpl;

const seasonParams = { orgId: ORG1, seasonId: SID.fall27 };
const SEASON_DETAIL = /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+$/;

/** 3rd–4th: two active teams and one archived. Mirrors archived-teams.test.tsx. */
const archivedWorld = () =>
  seasonsWorld({
    org1: [
      fall27({
        g34: [
          team({ id: TID(1), name: "3rd–4th Navy", divisionId: G.g34 }),
          team({ id: TID(6), name: "3rd–4th Red", divisionId: G.g34, archived: archivedAt }),
        ],
      }),
      fall26(),
    ],
  });

const GUARDIAN_ITEMS = [
  {
    registrationId: ID.reg,
    team: { id: ID.navy, name: "3rd–4th Navy" },
    next: null,
    nextOpen: null,
    hasPast: true,
  },
];

const seasonScheduleApi = () => {
  const api = schedulesOn(newApi(fullWorld()), {
    admin: true,
    rows: [seasonRow(ev(1), "3rd–4th Navy", ID.navy, ID.division, "3rd–4th")],
  });
  api.sch.divisions = [
    {
      id: ID.division,
      name: "3rd–4th",
      teams: [{ id: ID.navy, name: "3rd–4th Navy", archived: false }],
    },
  ];
  return asImpl(api);
};

const coachWorld = () => {
  const role = { key: "coach", label: "Coach", pluralLabel: "Coaches" };
  const head = { key: "head", label: "Head coach" };
  const season = {
    id: SID.fall27,
    name: "Fall 2027",
    status: "current",
    startDate: "2027-08-01",
    endDate: "2027-11-12",
  } as const;
  const detail = {
    org: { id: AID.org1, name: "Boerne Youth Chargers" },
    leagueName: "HCYFL",
    team: { id: ID.navy, name: "3rd–4th Navy" },
    division: { name: "3rd–4th", basis: "grade", rangeFrom: 3, rangeTo: 4, weightLimitLb: 100 },
    season: { ...season, ageAsOf: "2027-09-01" },
    staff: [{ name: "Luis Ortega", role, position: head, isMe: true }],
    admins: [{ name: "Dana Whitfield" }],
    me: { assignmentId: "a5000000-0000-4000-8000-000000000001", version: 1 },
    roster: { players: [] },
  };
  return {
    me: { ...aliceMe, teams: { count: 1, memberOrgCount: 1 } },
    coach: {
      teams: {
        orgs: [
          {
            org: detail.org,
            seasons: [
              {
                season,
                teams: [
                  { teamId: ID.navy, teamName: "3rd–4th Navy", role, position: head, others: [] },
                ],
              },
            ],
          },
        ],
      },
      details: { [ID.navy]: detail },
    },
  } as never;
};

const CASES: Case[] = [
  // ---- family side (T019)
  {
    screen: "Kids tab (app/(tabs)/kids/index)",
    ui: () => <Kids />,
    api: () => asImpl(newApi({ me: aliceMe, children: [c1AsAlice()] })),
    hold: /^\/v1\/children$/,
    rows: `kid-row-${FID.c1}`,
    empty: "kids-empty",
  },
  {
    screen: "Activity tab (app/(tabs)/home/activity/index)",
    ui: () => <ActivityTab />,
    api: () => asImpl(newApi({ me: aliceMe, notices: [notice({ id: FID.notice1 })] })),
    hold: /^\/v1\/notices$/,
    rows: `notice-row-${FID.notice1}`,
    empty: "activity-empty",
  },
  {
    screen: "Chat list (app/(tabs)/chat/index, ChatListScreen)",
    ui: () => <ChatIndex />,
    api: () =>
      asImpl(
        chatOn(newApi({ me: aliceMe }), {
          badge: { showTab: true, unread: 0, mention: false },
          list: { active: [roomRow({})], archived: [] },
        }),
      ),
    hold: /^\/v1\/chat\/rooms$/,
    rows: `chat-room-row-${CH.navy}`,
    empty: "chat-empty",
  },
  {
    screen: "My teams (app/(tabs)/teams/index)",
    ui: () => <MyTeams />,
    api: () =>
      asImpl(
        newApi({
          me: { ...aliceMe, teams: { count: 1, memberOrgCount: 1 } },
          coach: {
            teams: {
              orgs: [
                {
                  org: { id: AID.org1, name: "Boerne Youth Chargers" },
                  seasons: [
                    {
                      season: {
                        id: SID.fall27,
                        name: "Fall 2027",
                        status: "current",
                        startDate: "2027-08-01",
                        endDate: "2027-11-12",
                      },
                      teams: [
                        {
                          teamId: ID.navy,
                          teamName: "3rd–4th Navy",
                          role: { key: "coach", label: "Coach" },
                          position: { key: "head", label: "Head coach" },
                          others: [],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            details: {},
          },
        } as never),
      ),
    hold: /^\/v1\/teams$/,
    rows: "my-teams-row",
    empty: "my-teams-empty",
  },
  {
    screen: "Team schedule, coach (app/(tabs)/teams/[teamId]/schedule, TeamSchedulePage)",
    ui: () => <CoachSchedule />,
    params: { teamId: ID.navy },
    api: () => asImpl(schedulesOn(newApi({ me: aliceMe }), { coach: true })),
    hold: /^\/v1\/teams\/[^/]+\/schedule$/,
    rows: `team-schedule-row-${EV(1)}`,
    empty: "team-schedule-empty",
  },
  {
    screen: "Team schedule, guardian (app/(tabs)/kids/[childId]/teams/[teamId]/schedule)",
    ui: () => <GuardianSchedule />,
    params: { childId: ID.child, teamId: ID.navy },
    api: () =>
      asImpl(
        schedulesOn(newApi({ me: aliceMe, children: [c1AsAlice()] as never }), {
          guardian: { childId: ID.child, firstName: "Leo", items: GUARDIAN_ITEMS },
        }),
      ),
    hold: /^\/v1\/children\/[^/]+\/teams\/[^/]+\/schedule$/,
    rows: `team-schedule-row-${EV(1)}`,
    empty: "team-schedule-empty",
  },
  {
    screen: "Child activity (app/(tabs)/kids/[childId]/activity)",
    ui: () => <ChildActivity />,
    params: { childId: FID.c1 },
    api: () =>
      asImpl(
        newApi({ me: aliceMe, children: [c1AsAlice()], activity: { [FID.c1]: activityFeed(7) } }),
      ),
    hold: /^\/v1\/children\/[^/]+\/activity$/,
    rows: /^activity-item-/,
    empty: "child-activity-empty",
  },
  {
    screen: "Schedule card on the admin team page (ScheduleCard)",
    ui: () => <AdminTeam />,
    params: adminParams(),
    api: () => asImpl(schedulesOn(rosterApi(), { admin: true })),
    hold: /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+\/teams\/[^/]+\/schedule$/,
    rows: `schedule-row-${EV(1)}`,
    empty: "schedule-empty",
    inside: "schedule-card",
  },
  // ---- admin side (T015)
  {
    screen: "Team schedule, admin (…/teams/[teamId]/schedule)",
    ui: () => <AdminTeamSchedule />,
    params: adminParams(),
    api: () => asImpl(schedulesOn(rosterApi(), { admin: true })),
    hold: /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+\/teams\/[^/]+\/schedule$/,
    rows: `team-schedule-row-${EV(1)}`,
    empty: "team-schedule-empty",
  },
  {
    screen: "Admin mode's Season screen (app/(tabs)/admin/index)",
    ui: () => <AdminIndex />,
    api: () => asImpl(newApi(seasonsWorld({ org1: [fall27()] }))),
    hold: SEASON_DETAIL,
    rows: "admin-link-divisions",
    empty: "admin-no-season",
  },
  {
    screen: "Staff (app/(tabs)/admin/[orgId]/staff/index, StaffPage)",
    ui: () => <StaffPage />,
    params: { orgId: ORG1 },
    api: () => asImpl(newApi(officeWorld())),
    hold: /^\/v1\/admin\/orgs\/[^/]+\/staff$/,
    rows: "staff-section",
  },
  {
    screen: "Season page (…/seasons/[seasonId]/index, SeasonPage)",
    ui: () => <SeasonPage />,
    params: seasonParams,
    api: () => asImpl(newApi(fullWorld())),
    hold: SEASON_DETAIL,
    rows: "season-division-row",
    empty: "season-divisions-empty",
  },
  {
    screen: "Season schedule card on the season page (SeasonScheduleCard)",
    ui: () => <SeasonPage />,
    params: seasonParams,
    api: seasonScheduleApi,
    hold: /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+\/schedule\/summary$/,
    rows: "season-schedule-card-counts",
    empty: "season-schedule-card-empty",
    inside: "season-schedule-card",
  },
  {
    screen: "Division page (…/divisions/[divisionId]/index, DivisionPage)",
    ui: () => <DivisionPage />,
    params: { ...seasonParams, divisionId: G.g34 },
    api: () => asImpl(newApi(teamsWorld())),
    hold: SEASON_DETAIL,
    rows: "division-team-row",
    empty: "division-teams-empty",
  },
  {
    screen: "Archived seasons (…/seasons/archived, ArchivedSeasons)",
    ui: () => <ArchivedSeasons />,
    params: { orgId: ORG1 },
    api: () => asImpl(newApi(fullWorld())),
    hold: /^\/v1\/admin\/orgs\/[^/]+\/seasons\/archived$/,
    rows: "archived-season-row",
  },
  {
    screen: "Archived teams (…/divisions/[divisionId]/teams/archived, ArchivedTeams)",
    ui: () => <ArchivedTeams />,
    params: { ...seasonParams, divisionId: G.g34 },
    api: () => asImpl(newApi(archivedWorld())),
    hold: SEASON_DETAIL,
    rows: "archived-team-row",
  },
  {
    screen: "Registrations (…/seasons/[seasonId]/registrations/index, RegistrationsList)",
    ui: () => <RegistrationsPage />,
    params: seasonParams,
    api: () =>
      asImpl(
        registrationApi(regSeasonWorld(), {
          rows: [
            row({ id: REG.regLeo, childId: REG.leo, firstName: "Leo", lastName: "Ortega" }),
            row({
              id: REG.regSofia,
              childId: REG.sofia,
              firstName: "Sofia",
              lastName: "Ortega",
              grade: "5",
              divisionId: DIVS[2].id,
            }),
          ],
        }),
      ),
    hold: /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+\/registrations$/,
    rows: "registrations-row",
    empty: "registrations-group-empty",
  },
  {
    screen: "Org activity (…/[orgId]/activity)",
    ui: () => <OrgActivity />,
    params: { orgId: AID.org1 },
    api: () =>
      asImpl(newApi(adminWorld([chargers()], { activity: { [AID.org1]: orgActivityFeed(7) } }))),
    hold: /^\/v1\/admin\/orgs\/[^/]+\/activity$/,
    rows: "org-activity-item",
    empty: "org-activity-empty",
  },
  {
    screen: "League activity (admin/league/[leagueId]/activity)",
    ui: () => <LeagueActivity />,
    params: { leagueId: LID.hcyfl },
    api: () => asImpl(leagueApi(leagueWorld([], 1), { entries: [hcyfl()] })),
    hold: /^\/v1\/admin\/leagues\/[^/]+\/activity$/,
    rows: "league-activity-item",
    empty: "league-activity-empty",
  },
  {
    screen: "Season schedule (…/seasons/[seasonId]/schedule, SeasonSchedulePage)",
    ui: () => <SeasonSchedule />,
    params: seasonParams,
    api: seasonScheduleApi,
    hold: /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+\/schedule$/,
    rows: `season-schedule-row-${EV(1)}`,
    empty: "season-schedule-empty",
  },
  // ---- 014 review round: whole pages and cards that were blank while loading
  {
    screen: "Org page (app/(tabs)/admin/[orgId]/index, OrgPage)",
    ui: () => <OrgPageRoute />,
    params: { orgId: AID.org1 },
    api: () => asImpl(newApi(adminWorld([chargers(), colts()]))),
    hold: /^\/v1\/admin\/orgs\/[^/]+$/,
    rows: "org-name-heading",
  },
  {
    screen: "League page (admin/league/[leagueId]/index, LeaguePage)",
    ui: () => <LeaguePageRoute />,
    params: { leagueId: LID.hcyfl },
    api: () => asImpl(leagueApi(leagueWorld([], 1), { entries: [hcyfl()] })),
    hold: /^\/v1\/admin\/leagues\/[^/]+$/,
    rows: "league-name-heading",
  },
  {
    screen: "League members (admin/league/[leagueId]/members)",
    ui: () => <LeagueMembers />,
    params: { leagueId: LID.hcyfl },
    api: () => asImpl(leagueApi(leagueWorld([], 1), { entries: [hcyfl()] })),
    hold: /^\/v1\/admin\/leagues\/[^/]+$/,
    rows: "league-member-row",
  },
  {
    screen: "Child profile (kids/[childId]/index)",
    ui: () => <ChildProfile />,
    params: { childId: FID.c1 },
    api: () =>
      asImpl(
        newApi({
          me: aliceMe,
          children: [c1AsAlice(), c2AsAlice()],
          activity: { [FID.c1]: activityFeed(7) },
        }),
      ),
    hold: /^\/v1\/children\/[^/]+$/,
    rows: "child-heading",
  },
  {
    // 018: Teams & seasons (the Activity preview moved to More options › Activity, the "Child activity" case above).
    screen: "Teams & seasons on the child page (SeasonsCard)",
    ui: () => <ChildProfile />,
    params: { childId: FID.c1 },
    api: () =>
      asImpl(
        registrationApi(
          {
            me: aliceMe,
            children: [c1AsAlice(), c2AsAlice()] as never,
            activity: { [FID.c1]: [] },
          },
          { childItems: { [FID.c1]: [childRegistration()] as never } },
        ),
      ),
    hold: /^\/v1\/children\/[^/]+\/registrations$/,
    rows: "child-season-row",
    empty: "child-seasons-none",
    inside: "child-seasons-card",
  },
  {
    screen: "Next up card on the child page (ChildNextCard)",
    ui: () => <ChildProfile />,
    params: { childId: FID.c1 },
    api: () =>
      asImpl(
        schedulesOn(
          registrationApi(
            { me: aliceMe, children: [c1AsAlice()] as never, activity: { [FID.c1]: [] } },
            { childItems: { [FID.c1]: [childRegistration()] as never } },
          ),
          {
            guardian: {
              childId: FID.c1,
              firstName: "Sam",
              items: [
                {
                  registrationId: REG.regLeo,
                  team: { id: ID.navy, name: "3rd–4th Navy" },
                  next: ev(1, { date: "2027-09-07" }),
                  nextOpen: null,
                  hasPast: false,
                },
              ],
            },
          },
        ),
      ),
    hold: /^\/v1\/children\/[^/]+\/schedules$/,
    rows: "child-next-card",
    empty: "child-next-empty",
  },
  {
    screen: "Coach team page (app/(tabs)/teams/[teamId]/index, CoachTeamPage)",
    ui: () => <CoachTeamPage />,
    params: { teamId: ID.navy },
    api: () => asImpl(newApi(coachWorld())),
    hold: /^\/v1\/teams\/[^/]+$/,
    rows: "coach-team-heading",
  },
  {
    screen: "Event page, coach (teams/[teamId]/events/[eventId], EventPage)",
    ui: () => <CoachEvent />,
    params: { teamId: ID.navy, eventId: EV(1) },
    api: () => asImpl(schedulesOn(rosterApi(), { coach: { head: true } })),
    hold: /^\/v1\/teams\/[^/]+\/events\/[^/]+$/,
    rows: "event-title",
  },
  {
    screen: "Roster card on the admin team page (RosterCard)",
    ui: () => <AdminTeam />,
    params: adminParams(),
    api: () => asImpl(rosterApi()),
    hold: /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+\/divisions\/[^/]+\/roster$/,
    rows: "roster-card",
    empty: "roster-empty",
  },
  {
    screen: "Team view, archived team (features/teams/TeamView)",
    ui: () => <TeamView orgId={ORG1} seasonId={SID.fall27} divisionId={G.g34} teamId={TID(6)} />,
    api: () => asImpl(newApi(archivedWorld())),
    hold: SEASON_DETAIL,
    rows: "team-view-heading",
  },
];

/** One registration on a team, as `GET /v1/children/{id}/registrations` sends it (009/010). */
function childRegistration() {
  return {
    id: REG.regLeo,
    seasonName: "Fall 2027",
    orgName: "Boerne Youth Chargers",
    division: { name: "3rd–4th" },
    registeredBy: { name: "Priya Ortega", isMe: false },
    registeredAt: "2027-06-01T15:00:00.000Z",
    seasonStartDate: "2027-08-03",
    can: { withdraw: true },
    fee: null,
    team: { name: "3rd–4th Navy", staffGroups: [] },
  };
}

const present = (r: RenderedApp, id: string | RegExp) => r.view.queryAllByTestId(id).length > 0;
const scope = (r: RenderedApp, c: Case) => (c.inside ? within(r.byTestId(c.inside)) : r.view);
const loadingLabels = (r: RenderedApp, c: Case) =>
  c.inside
    ? within(r.byTestId(c.inside)).queryAllByLabelText("Loading")
    : r.view.queryAllByLabelText("Loading");
const open = async (c: Case, api: FakeApiImpl) => {
  const r = await renderApp(c.ui(), { api, ...(c.params ? { params: c.params } : null) });
  // A page whose reads wait for each other (admin mode's Season screen) needs more than one round.
  if (c.rows === "admin-link-divisions") await settleReads(r);
  return r;
};

const pending: Array<() => void> = [];
afterEach(() => {
  for (const release of pending.splice(0)) release();
});

describe.each(CASES.map((c) => [c.screen, c] as const))("[SC-001] %s", (_name, c) => {
  it("premise: loaded, it shows its rows and no 'Loading'", async () => {
    const r = await open(c, c.api());
    expect(present(r, c.rows)).toBe(true);
    // A screen with several reads (the child page) can still have one in flight when `settle` returns under load.
    await waitFor(() => expect(r.view.queryAllByLabelText("Loading")).toHaveLength(0));
  });

  it("[FR-004] first response held: one 'Loading' placeholder, no empty box, no rows; released: rows, no 'Loading'", async () => {
    const api = c.api();
    const held = holdGets(api, c.hold);
    pending.push(held.release);
    const r = await open(c, api);
    // scoped to the card for card cases: the page around it is as today
    expect(loadingLabels(r, c)).toHaveLength(1);
    if (!c.inside) expect(r.view.queryAllByLabelText("Loading")).toHaveLength(1);
    if (c.empty) expect(r.view.queryAllByTestId(c.empty)).toHaveLength(0);
    expect(scope(r, c).queryAllByTestId(c.rows)).toHaveLength(0);

    await act(async () => {
      held.release();
    });
    await r.settle();
    expect(present(r, c.rows)).toBe(true);
    expect(r.view.queryAllByLabelText("Loading")).toHaveLength(0);
  });

  it("spec edge: refetching with data on screen keeps the rows and shows no placeholder", async () => {
    const api = c.api();
    const r = await open(c, api);
    expect(present(r, c.rows)).toBe(true);
    const held = holdGets(api, c.hold);
    pending.push(held.release);
    await act(async () => {
      void r.queryClient.invalidateQueries();
    });
    await r.settle();
    expect(present(r, c.rows)).toBe(true);
    expect(r.view.queryAllByLabelText("Loading")).toHaveLength(0);
  });

  it("[FR-006] a failed first load shows the error box with its retry, not 'Loading' and not the empty box", async () => {
    const api = c.api();
    failGets(api, c.hold);
    const r = await open(c, api);
    expect(r.view.queryAllByLabelText("Loading")).toHaveLength(0);
    if (c.empty) expect(r.view.queryAllByTestId(c.empty)).toHaveLength(0);
    expect(r.view.queryAllByTestId("banner-retry").length).toBeGreaterThan(0);
  });
});
