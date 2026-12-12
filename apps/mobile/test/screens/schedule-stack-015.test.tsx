/**
 * 015 T005 [US3] [FR-002] [FR-011] Navigation-stack tests (`stack-sim.ts`) for the event page and the team schedule opened from the new
 * stacks (spec "Navigation and focus contract", research R7), beside schedule-stack.test.tsx (011), which keeps the Family stack:
 *  H1  Home -> event, the event is removed (410): the team's schedule takes the event's place IN THE HOME STACK: [home, event] -> [home, schedule];
 *      Back then lands on Home. Nothing is pushed into Family.
 *  H2  Home -> event, the child is taken off the team: the stack becomes [home].
 *  S1  Schedule -> event, removed: [schedule, event] -> [schedule, team schedule]; Back -> [schedule].
 *  S2  Schedule -> event, off the team: the stack becomes [schedule].
 *  K1  Family keeps today's: [kids, child, event] -> [kids] when off the team.
 *  M1  Manage: a coach loses the team while an event page, opened from My teams, is open: the stack becomes [manage root] (My teams).
 *  M2  The same from the team's schedule page.
 * "A page that closes or replaces itself lands where it lands today, inside the stack it was opened in" (spec). The names of the notices
 * shown on the page it lands on are read where those pages are tested (home.test, schedule-list.test, my-teams.test).
 */
import { afterEach, describe, expect, it } from "@jest/globals";
import { queryKeys } from "@/api/keys";
import ManageEvent from "@/app/(tabs)/admin/teams/[teamId]/events/[eventId]/index";
import ManageSchedule from "@/app/(tabs)/admin/teams/[teamId]/schedule";
import HomeRoot from "@/app/(tabs)/home/index";
import HomeEvent from "@/app/(tabs)/home/kids/[childId]/teams/[teamId]/events/[eventId]";
import KidsEvent from "@/app/(tabs)/kids/[childId]/teams/[teamId]/events/[eventId]";
import ScheduleRoot from "@/app/(tabs)/schedule/index";
import ScheduleEvent from "@/app/(tabs)/schedule/kids/[childId]/teams/[teamId]/events/[eventId]";
import { setGoneNotice } from "@/features/admin/goneNotice";
import { allText } from "../_support";
import { EV } from "../fake-api/schedules";
import { aliceMe, ID as FID } from "../fixtures";
import { renderApp } from "../render";
import {
  coachApi015,
  coachMe015,
  famApi,
  GUARDIAN_PARAMS015,
  guardianApi015,
  ID,
} from "../schedules-support";
import { applyNav } from "../stack-sim";

const BACK = { method: "back", href: null } as const;
const HOME = "/(tabs)/home";
const SCHEDULE = "/(tabs)/schedule";
const KIDS = "/(tabs)/kids";
const MANAGE = "/(tabs)/admin";
const on = (stack: "home" | "schedule", suffix: string) =>
  `/(tabs)/${stack}/kids/${FID.c1}/teams/${ID.navy}${suffix}`;
const KID = `${KIDS}/${FID.c1}`;
const calls = (r: {
  router: { calls: ReadonlyArray<{ method: string; href: string | null }> };
}) => [...r.router.calls];
const params = { ...GUARDIAN_PARAMS015, eventId: EV(1) };

/** The event page of the guardian's child, open; then `change` happens on the server and the next load answers. */
async function open(
  Page: () => React.ReactElement,
  change: (api: ReturnType<typeof guardianApi015>) => void,
) {
  const api = guardianApi015();
  const r = await renderApp(<Page />, { api, params });
  expect(r.queryByTestId("event-title")).not.toBeNull();
  // The page reads the child's name from what the lists left in the cache (as in schedule-stack.test.tsx [stack 10]).
  r.queryClient.setQueryData(queryKeys.child(FID.c1), { id: FID.c1, firstName: "Leo" });
  change(api);
  await r.queryClient.refetchQueries({ queryKey: queryKeys.childEvent(FID.c1, ID.navy, EV(1)) });
  await r.settle();
  return r;
}
const removeEvent = (api: ReturnType<typeof guardianApi015>) => {
  const team = api.sch.teams.find((t) => t.id === ID.navy);
  if (team) team.upcoming = team.upcoming.filter((e) => e.id !== EV(1));
};
const offTheTeam = (api: ReturnType<typeof guardianApi015>) => {
  api.sch.guardian = null;
};

afterEach(() => setGoneNotice(null));

describe("[stack H1] Home -> event, removed while open", () => {
  it("the team's schedule takes the event's place in the Home stack; Back lands on Home", async () => {
    const r = await open(HomeEvent, removeEvent);
    expect(r.announcements).toContain("This event was removed from the schedule.");
    const stack = applyNav([HOME, on("home", `/events/${EV(1)}`)], calls(r));
    expect(stack).toEqual([HOME, on("home", "/schedule")]);
    expect(applyNav(stack, [BACK])).toEqual([HOME]);
    for (const c of calls(r)) expect(c.href ?? "").not.toContain(`${KIDS}/`);
  });
});

describe("[stack H2] Home -> event, the child is taken off the team", () => {
  it("'Leo is no longer on 3rd–4th Navy.' and the stack becomes [home]", async () => {
    const r = await open(HomeEvent, offTheTeam);
    expect(r.announcements).toContain("Leo is no longer on 3rd–4th Navy.");
    expect(applyNav([HOME, on("home", `/events/${EV(1)}`)], calls(r))).toEqual([HOME]);
    expect(calls(r).map((c) => c.href)).not.toContain(KIDS);
  });
});

describe("[stack S1] Schedule -> event, removed while open", () => {
  it("the team's schedule takes the event's place in the Schedule stack; Back lands on the Schedule list", async () => {
    const r = await open(ScheduleEvent, removeEvent);
    expect(r.announcements).toContain("This event was removed from the schedule.");
    const stack = applyNav([SCHEDULE, on("schedule", `/events/${EV(1)}`)], calls(r));
    expect(stack).toEqual([SCHEDULE, on("schedule", "/schedule")]);
    expect(applyNav(stack, [BACK])).toEqual([SCHEDULE]);
    for (const c of calls(r)) expect(c.href ?? "").not.toContain(`${KIDS}/`);
  });
});

describe("[stack S2] Schedule -> event, the child is taken off the team", () => {
  it("the stack becomes [schedule]", async () => {
    const r = await open(ScheduleEvent, offTheTeam);
    expect(r.announcements).toContain("Leo is no longer on 3rd–4th Navy.");
    expect(applyNav([SCHEDULE, on("schedule", `/events/${EV(1)}`)], calls(r))).toEqual([SCHEDULE]);
  });
});

describe("[FR-002] the notice of lost access shows on the root the guardian lands on", () => {
  const SAID = "Leo is no longer on 3rd–4th Navy.";

  it("Home -> event, off the team: Home shows the sentence in the page, not only to the screen reader", async () => {
    await open(HomeEvent, offTheTeam);
    const home = await renderApp(<HomeRoot />, { api: famApi() });
    expect(allText(home)).toContain(SAID);
  });

  it("Schedule -> event, off the team: the Schedule list shows it", async () => {
    await open(ScheduleEvent, offTheTeam);
    const list = await renderApp(<ScheduleRoot />, { api: famApi() });
    expect(allText(list)).toContain(SAID);
  });
});

describe("[stack K1] Family keeps today's exits", () => {
  it("off the team from an event page: [kids, child, event] -> [kids]", async () => {
    const r = await open(KidsEvent, offTheTeam);
    expect(applyNav([KIDS, KID, `${KID}/teams/${ID.navy}/events/${EV(1)}`], calls(r))).toEqual([
      KIDS,
    ]);
  });
});

describe("[stack M1] [stack M2] Manage: a coach loses the team", () => {
  const coach = () => coachApi015(coachMe015(aliceMe));
  const TEAM = `${MANAGE}/teams/${ID.navy}`;

  it("from an event page: the stack becomes [manage root], announced as today", async () => {
    const api = coach();
    const r = await renderApp(<ManageEvent />, {
      api,
      params: { teamId: ID.navy, eventId: EV(1) },
    });
    expect(r.queryByTestId("event-title")).not.toBeNull();
    api.sch.coach = null;
    await r.queryClient.refetchQueries();
    await r.settle();
    expect(r.announcements).toContain("You're no longer a coach of 3rd–4th Navy.");
    expect(applyNav([MANAGE, TEAM, `${TEAM}/events/${EV(1)}`], calls(r))).toEqual([MANAGE]);
  });

  it("from the team's schedule page: the same", async () => {
    const api = coach();
    const r = await renderApp(<ManageSchedule />, { api, params: { teamId: ID.navy } });
    expect(r.queryByTestId("team-schedule-title")).not.toBeNull();
    api.sch.coach = null;
    await r.queryClient.refetchQueries();
    await r.settle();
    expect(applyNav([MANAGE, TEAM, `${TEAM}/schedule`], calls(r))).toEqual([MANAGE]);
  });
});
