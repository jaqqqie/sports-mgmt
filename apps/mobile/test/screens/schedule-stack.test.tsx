/**
 * 011 navigation-stack and focus tests (plan "Navigation-stack tests" 1 to 15), written with `stack-sim.ts`: the jest router mock only records calls, so each test feeds the
 * recorded calls through `applyNav` and checks the whole stack; focus is read from `focus` after `nav.refocus()` (the focus-effect hooks run again, as coming back by Back does).
 * Each screen that closes or replaces itself, in every way it can be reached; Back must never land on a stale or removed page. The Back bar's label is "Back" everywhere
 * and these tests never assert a label: only where Back goes and where focus lands.
 *
 *  1. [..., team T] + Add event + Save -> [..., team T] (no second team page); focus: the Schedule and chat heading; "Added a game on Sat, Sep 11." announced.
 *  2. The same with Cancel; nothing saved.
 *  3. Team page -> schedule -> event -> Edit -> Save -> [..., team T, schedule, event E]; focus: the event title; the event page announces "Saved.".
 *  4. Team page -> schedule -> event -> Delete confirm -> [..., team T, schedule]; focus: the schedule's title; "Deleted." announced.
 *  5. Season page -> season schedule -> event -> Back -> Back -> [..., season S]; focus: See schedule; the filters survive the first Back.
 *  6. Season schedule -> event -> Admin tab re-press -> ['/admin'].
 *  7. Coach: (tabs)/teams/T -> Add practice -> Save -> [teams, team T]; focus: the Schedule heading.
 *  8. Coach: event page, query 404 (assignment ended) -> "You're no longer a coach of 3rd–4th Navy."; the stack becomes ['/teams'].
 *  9. Guardian: child page -> See schedule -> event -> Back -> Back -> [kids, child C]; focus See schedule.
 * 10. Guardian: schedule query 404 (child taken off the team) -> "Leo is no longer on 3rd–4th Navy."; the stack becomes ['/kids'].
 * 11. Activity -> urgent child_event notice -> the event page; Back -> Activity (useOriginBack).
 * 12. Activity -> team_schedule notice -> the coach team schedule; Teams tab re-press -> ['/teams'].
 * 13. Cancel sheet: Keep it -> focus Cancel event; confirm -> the stack is unchanged, focus the title.
 * 14. The route move: `(tabs)/teams/T` is `[teamId]/index`; 006's `my_team` notice still opens it.
 * 15. Add event -> Admin tab re-press -> ['/admin']; nothing is saved.
 * Plus: the layouts declare the add and edit routes `fullScreenModal` (the real files are read, not a copy).
 * Cross-screen one-shots ("Saved.", "Deleted.") are read from the announcements of every screen rendered in the test, because each `renderApp` has its own query cache and the
 * only thing two screens share is module state (as 009's `goneNotice` does); the mark itself is the implementer's.
 */
import { describe, expect, it } from "@jest/globals";
import type { CoachTeamDetail, MeResponse, MyTeamsResponse, NoticeItem } from "@sm/contracts";
import { userEvent } from "@testing-library/react-native";
import { setFocusObserver } from "@/a11y/focus";
import { queryKeys } from "@/api/keys";
import AdminAddEvent from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/add-event";
import AdminEditEvent from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/events/[eventId]/edit";
import AdminEvent from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/events/[eventId]/index";
import AdminTeamPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/index";
import AdminSchedule from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/schedule";
import SeasonPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/index";
import SeasonScheduleScreen from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/schedule";
import NoticeDetail from "@/app/(tabs)/home/activity/[noticeId]";
import Activity from "@/app/(tabs)/home/activity/index";
import ChildProfile from "@/app/(tabs)/kids/[childId]/index";
import GuardianEvent from "@/app/(tabs)/kids/[childId]/teams/[teamId]/events/[eventId]";
import GuardianSchedule from "@/app/(tabs)/kids/[childId]/teams/[teamId]/schedule";
import CoachAddPractice from "@/app/(tabs)/teams/[teamId]/add-practice";
import CoachEvent from "@/app/(tabs)/teams/[teamId]/events/[eventId]/index";
import CoachTeamPage from "@/app/(tabs)/teams/[teamId]/index";
import CoachSchedule from "@/app/(tabs)/teams/[teamId]/schedule";
import { consumeOrigin } from "@/features/notices/origin";
import { newApi, press } from "../_support";
import { REG, registrationApi } from "../fake-api/registrations";
import { rosterApi } from "../fake-api/rosters";
import { EV, ev, ID, ORG_NAME, pinnedNotices, schedulesOn, seasonRow } from "../fake-api/schedules";
import { aliceMe, c1AsAlice, ID as FID, notice } from "../fixtures";
import { renderApp } from "../render";
import { adminParams, pickDay, pickTime, stateOf } from "../schedules-support";
import { fullWorld, ORG1, SID, TID } from "../seasons-support";
import { applyNav } from "../stack-sim";

const ROOT = "/(tabs)/admin";
const ORG = `${ROOT}/${ORG1}`;
const SEASON = `${ORG}/seasons/${SID.fall27}`;
const DIVISION = `${SEASON}/divisions/${ID.division}`;
const TEAM = `${DIVISION}/teams/${TID(1)}`;
const ADMIN_STACK = [ROOT, ORG, SEASON, DIVISION, TEAM];
const SCHEDULE = `${TEAM}/schedule`;
const EVENT = (n: number) => `${TEAM}/events/${EV(n)}`;
const TEAMS = "/(tabs)/teams";
const COACH_TEAM = `${TEAMS}/${ID.navy}`;
const KIDS = "/(tabs)/kids";
const KID = `${KIDS}/${FID.c1}`;
const BACK = { method: "back", href: null } as const;
const REPRESS = { method: "dismissAll", href: null } as const;
const calls = (r: {
  router: { calls: ReadonlyArray<{ method: string; href: string | null }> };
}) => [...r.router.calls];
type Rendered = Awaited<ReturnType<typeof renderApp>>;
/** A later `renderApp` takes over the focus observer, so a test that comes back to an earlier screen watches focus itself. */
const watchFocus = (): string[] => {
  const seen: string[] = [];
  setFocusObserver((node) => {
    const id = (node as { props?: { testID?: string } }).props?.testID;
    if (id) seen.push(id);
  });
  return seen;
};
const said = (...rs: Rendered[]) => rs.flatMap((r) => r.announcements);

/* ---------------------------------- the worlds ---------------------------------- */

const adminApi = () => schedulesOn(rosterApi(), { admin: true });
const teamPage = (api = adminApi()) => renderApp(<AdminTeamPage />, { api, params: adminParams() });
const addPage = (api: ReturnType<typeof adminApi>) =>
  renderApp(<AdminAddEvent />, { api, params: adminParams() });
const eventPage = (api: ReturnType<typeof adminApi>, n: number) =>
  renderApp(<AdminEvent />, { api, params: adminParams({ eventId: EV(n) }) });
/** The team page's Schedule row, then an event's row on the full schedule (040: the team page lists no events itself). */
async function openEvent(api: ReturnType<typeof adminApi>, n: number) {
  const page = await teamPage(api);
  await press(page, "schedule-see-all");
  const list = await renderApp(<AdminSchedule />, { api, params: adminParams() });
  await userEvent.press(list.byTestId(`team-schedule-row-${EV(n)}`));
  await list.settle();
  return { list, before: applyNav(ADMIN_STACK, [...calls(page), ...calls(list)]) };
}
async function fillGame(r: Rendered) {
  await pickDay(r, "add-event-date", "2027-09-11");
  await pickTime(r, "add-event-start", "09:00");
  await pickTime(r, "add-event-end", "10:30");
  await pickTime(r, "add-event-arrive", "08:15");
  await userEvent.type(r.byTestId("add-event-opponent"), "Helotes Hawks");
  await press(r, "add-event-home");
  await userEvent.type(r.byTestId("add-event-location"), "Boerne Champion HS Field");
}

const coachRole = { key: "coach", label: "Coach", pluralLabel: "Coaches" };
const head = { key: "head", label: "Head coach" } as const;
const coachSeason = {
  id: ID.season,
  name: "Fall 2027",
  status: "current",
  startDate: "2027-08-03",
  endDate: "2027-11-14",
} as const;
const COACH_DETAIL = {
  org: { id: ID.org, name: ORG_NAME },
  leagueName: null,
  team: { id: ID.navy, name: "3rd–4th Navy" },
  division: { name: "3rd–4th", basis: "grade", rangeFrom: 3, rangeTo: 4, weightLimitLb: 100 },
  season: { ...coachSeason, ageAsOf: "2027-09-01" },
  staff: [{ name: "Luis Ortega", role: coachRole, position: head, isMe: true }],
  admins: [{ name: "Dana Whitfield" }],
  me: { assignmentId: "a5000000-0000-4000-8000-000000000001", version: 1 },
  roster: { players: [] },
} as unknown as CoachTeamDetail;
const COACH_TEAMS = {
  orgs: [
    {
      org: COACH_DETAIL.org,
      seasons: [
        {
          season: coachSeason,
          teams: [
            {
              teamId: ID.navy,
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
const coachApi = () =>
  schedulesOn(
    newApi({ me: coachMe, coach: { teams: COACH_TEAMS, details: { [ID.navy]: COACH_DETAIL } } }),
    { coach: true },
  );

const GUARDIAN_ITEM = {
  registrationId: REG.regLeo,
  team: { id: ID.navy, name: "3rd–4th Navy" },
  next: ev(1, { date: "2027-09-07" }),
  nextOpen: null,
  hasPast: true,
};
const guardianApi = () =>
  schedulesOn(
    registrationApi(
      { me: aliceMe, children: [c1AsAlice()] as never, activity: { [FID.c1]: [] } },
      {
        childItems: {
          [FID.c1]: [
            {
              id: REG.regLeo,
              seasonName: "Fall 2027",
              orgName: ORG_NAME,
              division: { name: "3rd–4th" },
              registeredBy: { name: "Priya Ortega", isMe: false },
              registeredAt: "2027-06-01T15:00:00.000Z",
              seasonStartDate: "2027-08-03",
              can: { withdraw: true },
              fee: null,
              team: { name: "3rd–4th Navy", staffGroups: [] },
            },
          ] as never,
        },
      },
    ),
    { guardian: { childId: FID.c1, firstName: "Leo", items: [GUARDIAN_ITEM] } },
  );
const guardianParams = { childId: FID.c1, teamId: ID.navy };

/* ---------------------------------- admin: add, edit, delete ---------------------------------- */

describe("[stack 1] Add event + Save leaves the team page, not a second one", () => {
  it("[..., team T] + push Add event + Save -> [..., team T]; focus returns to the Schedule heading; 'Added a game on Sat, Sep 11.'", async () => {
    const api = adminApi();
    const page = await teamPage(api);
    await press(page, "schedule-add-event");
    const pageCalls = calls(page);
    const add = await addPage(api);
    await fillGame(add);
    await press(add, "add-event-save");
    expect(pageCalls.map((c) => c.href)).toEqual([`${TEAM}/add-event`]);
    expect(applyNav(ADMIN_STACK, [...pageCalls, ...calls(add)])).toEqual(ADMIN_STACK);
    expect(add.announcements).toContain("Added a game on Sat, Sep 11.");
    await add.view.unmount();
    const seen = watchFocus();
    await page.nav.refocus();
    expect(seen.at(-1)).toBe("team-links-heading");
    await page.settle();
    expect(page.queryByTestId("schedule-see-all")).not.toBeNull();
  });
});

describe("[stack 2] Cancel", () => {
  it("[..., team T] + Add event + Cancel -> [..., team T]; focus on the Schedule heading; nothing saved", async () => {
    const api = adminApi();
    const page = await teamPage(api);
    await press(page, "schedule-add-event");
    const pageCalls = calls(page);
    const add = await addPage(api);
    await fillGame(add);
    await press(add, "add-event-cancel");
    expect(applyNav(ADMIN_STACK, [...pageCalls, ...calls(add)])).toEqual(ADMIN_STACK);
    expect(api.sch.requests).toEqual([]);
    await add.view.unmount();
    const seen = watchFocus();
    await page.nav.refocus();
    expect(seen.at(-1)).toBe("team-links-heading");
  });
});

describe("[stack 3] Edit -> Save returns to the event page", () => {
  it("[..., team T] -> schedule -> event -> Edit -> Save -> [..., schedule, event E]; focus on the event title; 'Saved.' announced", async () => {
    const api = adminApi();
    const { before } = await openEvent(api, 3);
    const event = await eventPage(api, 3);
    await press(event, "event-edit");
    const edit = await renderApp(<AdminEditEvent />, {
      api,
      params: adminParams({ eventId: EV(3) }),
    });
    await pickTime(edit, "add-event-start", "11:00");
    await press(edit, "add-event-save");
    const stack = applyNav(before, [...calls(event), ...calls(edit)]);
    expect(stack).toEqual([...ADMIN_STACK, SCHEDULE, EVENT(3)]);
    await edit.view.unmount();
    const seen = watchFocus();
    await event.nav.refocus();
    await event.settle();
    expect(seen.at(-1)).toBe("event-title");
    expect(said(edit, event)).toContain("Saved.");
  });
});

describe("[stack 4] Delete from the event page", () => {
  it("[..., team T] -> schedule -> event -> Delete confirm -> [..., team T, schedule]; focus on its title; 'Deleted.' announced", async () => {
    const api = adminApi();
    const { list, before } = await openEvent(api, 1);
    const event = await eventPage(api, 1);
    await press(event, "event-delete");
    await press(event, "event-delete-confirm");
    expect(calls(event).at(-1)?.method).toBe("back");
    expect(applyNav(before, calls(event))).toEqual([...ADMIN_STACK, SCHEDULE]);
    await event.view.unmount();
    const seen = watchFocus();
    await list.nav.refocus();
    await list.settle();
    expect(seen.at(-1)).toBe("team-schedule-title");
    expect(said(event, list)).toContain("Deleted.");
    expect(list.queryByTestId(`team-schedule-row-${EV(1)}`)).toBeNull();
  });
});

/* ---------------------------------- admin: season schedule ---------------------------------- */

const K2 = "d1000000-0000-4000-8000-000000000002";
function seasonApi() {
  const api = schedulesOn(newApi(fullWorld()), {
    admin: true,
    rows: [
      seasonRow(ev(1, { date: "2027-09-07" })),
      seasonRow(ev(21, { date: "2027-09-11" }), "K–2nd Red", TID(6), K2, "K–2nd"),
    ],
  });
  api.sch.divisions = [
    {
      id: ID.division,
      name: "3rd–4th",
      teams: [{ id: ID.navy, name: "3rd–4th Navy", archived: false }],
    },
    { id: K2, name: "K–2nd", teams: [{ id: TID(6), name: "K–2nd Red", archived: false }] },
  ];
  api.sch.summary = { toCome: 2, cancelledToCome: 0 };
  return api;
}
const SEASON_STACK = [ROOT, ORG, SEASON];
const seasonParams = { orgId: ORG1, seasonId: SID.fall27 };

describe("[stack 5] season page -> season schedule -> event", () => {
  it("Back, Back -> [..., season S]; the filters survive the first Back; focus on 'See schedule'", async () => {
    const api = seasonApi();
    const season = await renderApp(<SeasonPage />, { api, params: seasonParams });
    await press(season, "season-schedule-card-open");
    expect(calls(season).at(-1)?.href).toBe(`${SEASON}/schedule`);
    const schedule = await renderApp(<SeasonScheduleScreen />, { api, params: seasonParams });
    await press(schedule, `season-schedule-division-${K2}`);
    await userEvent.press(schedule.byTestId(`season-schedule-row-${EV(21)}`));
    await schedule.settle();
    const pushed = `${SEASON}/divisions/${K2}/teams/${TID(6)}/events/${EV(21)}`;
    expect(calls(schedule).at(-1)?.href).toBe(pushed);
    const stack = applyNav(SEASON_STACK, [...calls(season), ...calls(schedule)]);
    expect(stack).toEqual([...SEASON_STACK, `${SEASON}/schedule`, pushed]);
    // Back from the event: the schedule is where it was, with its filter.
    expect(applyNav(stack, [BACK])).toEqual([...SEASON_STACK, `${SEASON}/schedule`]);
    // The harness runs every mounted screen's focus effects on a refocus, so the season page (still mounted
    // under the schedule) spends its remembered opener here; a real stack refocuses only the top screen.
    const seen = watchFocus();
    await schedule.nav.refocus();
    expect(stateOf(schedule.byTestId(`season-schedule-division-${K2}`)).selected).toBe(true);
    expect(stateOf(schedule.byTestId("season-schedule-division-all")).selected).toBe(false);
    // Back again: the season page, focus on the card's See schedule.
    expect(applyNav(stack, [BACK, BACK])).toEqual(SEASON_STACK);
    await schedule.view.unmount();
    await season.nav.refocus();
    expect(seen).toContain("season-schedule-card-open");
  });
});

describe("[stack 6] season schedule -> event -> the Admin tab pressed again", () => {
  it("-> ['/admin']; the event page holds nobody back", async () => {
    const api = seasonApi();
    const schedule = await renderApp(<SeasonScheduleScreen />, { api, params: seasonParams });
    await userEvent.press(schedule.byTestId(`season-schedule-row-${EV(1)}`));
    await schedule.settle();
    const event = await eventPage(api, 1);
    await event.nav.requestBack();
    expect(event.nav.left).toBe(true);
    const stack = applyNav(SEASON_STACK, [
      { method: "push", href: `${SEASON}/schedule` },
      ...calls(schedule),
    ]);
    expect(stack.at(-1)).toBe(
      `${SEASON}/divisions/${ID.division}/teams/${ID.navy}/events/${EV(1)}`,
    );
    expect(applyNav(stack, [REPRESS])).toEqual([ROOT]);
  });
});

/* ---------------------------------- coach ---------------------------------- */

describe("[stack 7] coach: Add practice + Save", () => {
  it("[teams, team T] + push Add practice + Save -> [teams, team T]; focus on the Schedule heading", async () => {
    const api = coachApi();
    const page = await renderApp(<CoachTeamPage />, { api, params: { teamId: ID.navy } });
    await press(page, "schedule-add-practice");
    const pageCalls = calls(page);
    expect(pageCalls.at(-1)?.href).toBe(`${COACH_TEAM}/add-practice`);
    const add = await renderApp(<CoachAddPractice />, { api, params: { teamId: ID.navy } });
    await pickDay(add, "add-event-date", "2027-09-14");
    await pickTime(add, "add-event-start", "18:00");
    await pickTime(add, "add-event-end", "19:30");
    await userEvent.type(add.byTestId("add-event-location"), "Boerne Community Park, Field 2");
    await press(add, "add-event-save");
    const base = [TEAMS, COACH_TEAM];
    expect(applyNav(base, [...pageCalls, ...calls(add)])).toEqual(base);
    expect(add.announcements).toContain("Added a practice on Tue, Sep 14.");
    await add.view.unmount();
    const seen = watchFocus();
    await page.nav.refocus();
    expect(seen.at(-1)).toBe("schedule-heading");
  });
});

describe("[stack 8] coach: the assignment ended while the event page was open", () => {
  it("the lost-access sentence is announced and the stack becomes ['/teams']", async () => {
    const api = coachApi();
    const r = await renderApp(<CoachEvent />, {
      api,
      params: { teamId: ID.navy, eventId: EV(1) },
    });
    expect(r.queryByTestId("event-title")).not.toBeNull();
    api.sch.coach = null;
    await r.queryClient.refetchQueries();
    await r.settle();
    expect(r.announcements).toContain("You're no longer a coach of 3rd–4th Navy.");
    const stack = applyNav([TEAMS, COACH_TEAM, `${COACH_TEAM}/events/${EV(1)}`], calls(r));
    expect(stack).toEqual([TEAMS]);
  });
});

/* ---------------------------------- guardian ---------------------------------- */

describe("[stack 9] guardian: child -> See schedule -> event, Back twice", () => {
  it("-> [kids, child C]; focus on 'See schedule'", async () => {
    const api = guardianApi();
    const child = await renderApp(<ChildProfile />, { api, params: { childId: FID.c1 } });
    await press(child, "next-see-schedule");
    expect(calls(child).at(-1)?.href).toBe(`${KID}/teams/${ID.navy}/schedule`);
    const schedule = await renderApp(<GuardianSchedule />, { api, params: guardianParams });
    await userEvent.press(schedule.byTestId(`team-schedule-row-${EV(1)}`));
    await schedule.settle();
    expect(calls(schedule).at(-1)?.href).toBe(`${KID}/teams/${ID.navy}/events/${EV(1)}`);
    const base = [KIDS, KID];
    const stack = applyNav(base, [...calls(child), ...calls(schedule)]);
    expect(stack).toEqual([
      ...base,
      `${KID}/teams/${ID.navy}/schedule`,
      `${KID}/teams/${ID.navy}/events/${EV(1)}`,
    ]);
    expect(applyNav(stack, [BACK, BACK])).toEqual(base);
    await schedule.view.unmount();
    const seen = watchFocus();
    await child.nav.refocus();
    expect(seen.at(-1)).toBe("next-see-schedule");
  });
});

describe("[stack 10] guardian: the child is taken off the team", () => {
  it("'Leo is no longer on 3rd–4th Navy.' and the stack becomes ['/kids']", async () => {
    const api = guardianApi();
    const r = await renderApp(<GuardianSchedule />, { api, params: guardianParams });
    expect(r.queryByTestId("team-schedule-title")).not.toBeNull();
    api.sch.guardian = null;
    await r.queryClient.refetchQueries();
    await r.settle();
    expect(r.announcements).toContain("Leo is no longer on 3rd–4th Navy.");
    expect(applyNav([KIDS, KID, `${KID}/teams/${ID.navy}/schedule`], calls(r))).toEqual([KIDS]);
  });

  it("the same on an event page", async () => {
    const api = guardianApi();
    const r = await renderApp(<GuardianEvent />, {
      api,
      params: { ...guardianParams, eventId: EV(1) },
    });
    expect(r.queryByTestId("event-title")).not.toBeNull();
    // The page fetches no schedule for the name: it reads what Kids and the child's page left in the cache.
    r.queryClient.setQueryData(queryKeys.child(FID.c1), { id: FID.c1, firstName: "Leo" });
    api.sch.guardian = null;
    await r.queryClient.refetchQueries({ queryKey: queryKeys.childEvent(FID.c1, ID.navy, EV(1)) });
    await r.settle();
    expect(r.announcements).toContain("Leo is no longer on 3rd–4th Navy.");
    expect(api.callsTo("GET", `/v1/children/${FID.c1}/teams/${ID.navy}/schedule`)).toHaveLength(0);
    expect(applyNav([KIDS, KID, `${KID}/teams/${ID.navy}/events/${EV(1)}`], calls(r))).toEqual([
      KIDS,
    ]);
  });
});

describe("[stack 16] guardian: the Kids tab pressed again", () => {
  it("[kids, child C, team schedule] and [kids, child C, schedule, event] both become ['/kids']", async () => {
    const api = guardianApi();
    const child = await renderApp(<ChildProfile />, { api, params: { childId: FID.c1 } });
    await press(child, "next-see-schedule");
    const schedule = await renderApp(<GuardianSchedule />, { api, params: guardianParams });
    const base = [KIDS, KID];
    const onSchedule = applyNav(base, calls(child));
    expect(onSchedule).toEqual([...base, `${KID}/teams/${ID.navy}/schedule`]);
    expect(applyNav(onSchedule, [REPRESS])).toEqual([KIDS]);
    await userEvent.press(schedule.byTestId(`team-schedule-row-${EV(1)}`));
    await schedule.settle();
    const onEvent = applyNav(base, [...calls(child), ...calls(schedule)]);
    expect(onEvent).toEqual([
      ...base,
      `${KID}/teams/${ID.navy}/schedule`,
      `${KID}/teams/${ID.navy}/events/${EV(1)}`,
    ]);
    expect(applyNav(onEvent, [REPRESS])).toEqual([KIDS]);
  });
});

/* ---------------------------------- from Activity ---------------------------------- */

const nid = (n: number) => `b0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const scheduleNotice = (over: Record<string, unknown>): NoticeItem =>
  notice({
    id: nid(1),
    kind: "schedule_event_cancelled",
    audience: "guardian",
    childId: FID.c1,
    createdAt: "2027-09-07T16:52:00.000Z",
    params: {
      orgName: ORG_NAME,
      teamName: "3rd–4th Navy",
      eventKind: "practice",
      eventDate: "2027-09-07",
      startTime: "18:00",
      cancelReason: "lightning",
      childFirstNames: ["Leo"],
    },
    target: { type: "child_event", childId: FID.c1, teamId: ID.navy, eventId: EV(1) },
    urgent: true,
    ...over,
  } as never);

describe("[stack 11] an urgent notice opens the guardian's event page; Back returns to Activity", () => {
  it("Activity -> event page -> Back -> Activity (useOriginBack), and the page is the one the notice named", async () => {
    const api = pinnedNotices(guardianApi());
    api.seed({ notices: [scheduleNotice({})] });
    const activity = await renderApp(<Activity />, { api });
    await press(activity, `notice-row-${nid(1)}`);
    const pushed = `${KID}/teams/${ID.navy}/events/${EV(1)}`;
    expect(activity.router.lastHref()).toBe(pushed);
    expect(activity.router.calls.map((c) => c.method)).toEqual(["push"]);
    const event = await renderApp(<GuardianEvent />, {
      api,
      params: { ...guardianParams, eventId: EV(1) },
    });
    await event.nav.requestBack("POP");
    expect(event.nav.left).toBe(true);
    expect(event.router.hrefs().filter((h) => h === "/(tabs)/home/activity")).toHaveLength(1);
  });

  it("opened any other way (no mark), the same page keeps the default Back", async () => {
    const api = guardianApi();
    consumeOrigin(ID.navy);
    const event = await renderApp(<GuardianEvent />, {
      api,
      params: { ...guardianParams, eventId: EV(1) },
    });
    await event.nav.requestBack("POP");
    expect(event.nav.left).toBe(true);
    expect(event.router.hrefs().filter((h) => h === "/(tabs)/home/activity")).toEqual([]);
  });
});

describe("[stack 17] Delete on an event opened from Activity", () => {
  it("'Deleted.' is announced by the event page itself; the next list that gains focus does not announce it again", async () => {
    const api = pinnedNotices(coachApi());
    api.seed({
      notices: [
        scheduleNotice({
          kind: "staff_schedule_event_added",
          audience: "subject",
          childId: null,
          urgent: false,
          target: { type: "team_event", teamId: ID.navy, eventId: EV(1) },
        }),
      ],
    });
    const activity = await renderApp(<Activity />, { api });
    await press(activity, `notice-row-${nid(1)}`);
    expect(activity.router.lastHref()).toBe(`${COACH_TEAM}/events/${EV(1)}`);
    const event = await renderApp(<CoachEvent />, {
      api,
      params: { teamId: ID.navy, eventId: EV(1) },
    });
    await press(event, "event-delete");
    await press(event, "event-delete-confirm");
    expect(event.announcements).toContain("Deleted.");
    const schedule = await renderApp(<CoachSchedule />, { api, params: { teamId: ID.navy } });
    await schedule.nav.refocus();
    await schedule.settle();
    expect(schedule.announcements).not.toContain("Deleted.");
  });
});

describe("[stack 12] a team_schedule notice opens the coach's schedule; the Teams tab pressed again", () => {
  it("Activity -> coach team schedule -> Teams tab re-press -> ['/teams']", async () => {
    const api = pinnedNotices(coachApi());
    api.seed({
      notices: [
        scheduleNotice({
          kind: "staff_schedule_event_added",
          audience: "subject",
          childId: null,
          urgent: false,
          target: { type: "team_schedule", teamId: ID.navy },
        }),
      ],
    });
    const activity = await renderApp(<Activity />, { api });
    await press(activity, `notice-row-${nid(1)}`);
    expect(activity.router.lastHref()).toBe(`${COACH_TEAM}/schedule`);
    const schedule = await renderApp(<CoachSchedule />, { api, params: { teamId: ID.navy } });
    expect(schedule.queryByTestId("team-schedule-title")).not.toBeNull();
    const stack = applyNav([TEAMS], calls(activity), { crossTab: true });
    expect(stack).toEqual([TEAMS, `${COACH_TEAM}/schedule`]);
    expect(applyNav(stack, [REPRESS])).toEqual([TEAMS]);
  });
});

/* ---------------------------------- the sheet, the route move, the layouts ---------------------------------- */

describe("[stack 13] the cancel sheet is not a route", () => {
  it("Keep it: focus on Cancel event; confirm: the stack is unchanged and focus is on the title", async () => {
    const api = adminApi();
    const keep = await eventPage(api, 1);
    await press(keep, "event-cancel");
    await press(keep, "cancel-sheet-reason-weather");
    await press(keep, "cancel-sheet-keep");
    expect(keep.focus.testID()).toBe("event-cancel");
    expect(calls(keep)).toEqual([]);
    expect(api.sch.requests).toEqual([]);
    await press(keep, "event-cancel");
    await press(keep, "cancel-sheet-reason-weather");
    await press(keep, "cancel-sheet-confirm");
    expect(keep.focus.testID()).toBe("event-title");
    const base = [...ADMIN_STACK, EVENT(1)];
    expect(applyNav(base, calls(keep))).toEqual(base);
    expect(keep.announcements).toContain("Cancelled. Families have been told.");
  });
});

describe("[stack 14] the Teams route moved to [teamId]/index", () => {
  it("006's my_team notice still opens /(tabs)/teams/<id>, and that route is the coach team page", async () => {
    const detail = await renderApp(<NoticeDetail />, {
      api: newApi({
        me: coachMe,
        notices: [
          notice({
            id: nid(7),
            kind: "staff_assigned",
            audience: "subject",
            childId: null,
            params: {
              orgName: ORG_NAME,
              roleLabel: "Coach",
              teamName: "3rd–4th Navy",
              seasonName: "Fall 2027",
              positionLabel: "Head coach",
              position: "head",
              isAdminRole: false,
            } as never,
            target: { type: "my_team", teamId: ID.navy } as never,
          }),
        ],
      }),
      params: { noticeId: nid(7) },
    });
    await press(detail, "notice-open-team");
    expect(detail.router.lastHref()).toBe(COACH_TEAM);
    expect(applyNav([TEAMS], calls(detail), { crossTab: true })).toEqual([TEAMS, COACH_TEAM]);
    const page = await renderApp(<CoachTeamPage />, {
      api: coachApi(),
      params: { teamId: ID.navy },
    });
    expect(page.queryByTestId("coach-team-heading")).not.toBeNull();
  });
});

describe("[stack 15] Add event, then the Admin tab pressed again", () => {
  it("[..., team T, Add event] -> ['/admin']; no discard question; nothing saved", async () => {
    const api = adminApi();
    const page = await teamPage(api);
    await press(page, "schedule-add-event");
    const pageCalls = calls(page);
    const add = await addPage(api);
    await fillGame(add);
    expect(add.queryByTestId("discard-dialog")).toBeNull();
    await add.nav.requestBack();
    expect(add.nav.left).toBe(true);
    expect(add.queryByTestId("discard-dialog")).toBeNull();
    const stack = applyNav(ADMIN_STACK, pageCalls);
    expect(stack).toEqual([...ADMIN_STACK, `${TEAM}/add-event`]);
    expect(applyNav(stack, [REPRESS])).toEqual([ROOT]);
    expect(api.sch.requests).toEqual([]);
  });
});

describe("[plan Flows] the layouts declare the full-screen routes", () => {
  const read = (rel: string) =>
    (require("node:fs") as { readFileSync(p: string, enc: string): string }).readFileSync(
      `${process.cwd()}/src/app/(tabs)/${rel}`,
      "utf8",
    );
  /** The `<Stack.Screen …/>` elements of a layout file, as text. */
  const screens = (src: string) => src.split("<Stack.Screen").slice(1);
  const declared = (src: string, name: RegExp) =>
    screens(src).find((s) => name.test(s.split("/>")[0] ?? ""));

  it("admin/_layout.tsx: add-event and events/[eventId]/edit are fullScreenModal, as add-players is", () => {
    const src = read("admin/_layout.tsx");
    for (const name of [
      /teams\/\[teamId\]\/add-event"/,
      /teams\/\[teamId\]\/events\/\[eventId\]\/edit"/,
    ]) {
      const s = declared(src, name);
      expect(s).toBeDefined();
      expect(s).toContain('presentation: "fullScreenModal"');
    }
    expect(declared(src, /add-players"/)).toContain('presentation: "fullScreenModal"');
  });

  it("038: the coach routes are in teams/_layout.tsx: add-practice and the event edit are fullScreenModal", () => {
    const src = read("teams/_layout.tsx");
    for (const name of [/\[teamId\]\/add-practice"/, /\[teamId\]\/events\/\[eventId\]\/edit"/]) {
      const s = declared(src, name);
      expect(s).toBeDefined();
      expect(s).toContain('presentation: "fullScreenModal"');
    }
  });
});
