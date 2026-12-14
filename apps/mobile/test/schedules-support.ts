/**
 * 011 (specs/011-schedules T024-T032): shared helpers of the schedule screen tests. No app imports, so it compiles before the screens
 * exist. Ids are those of `e2e/flows/TESTIDS.md` "011 Schedules test ids".
 */
import { expect } from "@jest/globals";
import type { CoachTeamDetail, MeResponse, MyTeamsResponse } from "@sm/contracts";
import { act } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import type { TestInstance } from "test-renderer";
import type { RenderedApp } from "./_helpers";
import { newApi, press, tapSize, textOf } from "./_support";
import { type ChatApi, chatOn } from "./fake-api/chat";
import type { FamilyEventRow } from "./fake-api/family-events";
import { REG, registrationApi } from "./fake-api/registrations";
import { EV, ev, ID, ORG_NAME, type SchEvent, schedulesOn } from "./fake-api/schedules";
import { aliceMe, c1AsAlice, c2AsAlice, ID as FID } from "./fixtures";
import { ORG1, SID, TID } from "./seasons-support";

export { ID };

/** Route params of the admin team routes (`…/divisions/<d>/teams/<t>/…`). */
export const adminParams = (extra: Record<string, string> = {}) => ({
  orgId: ORG1,
  seasonId: SID.fall27,
  divisionId: ID.division,
  teamId: TID(1),
  ...extra,
});
export const ADMIN_TEAM = `/(tabs)/admin/${ORG1}/seasons/${SID.fall27}/divisions/${ID.division}/teams/${TID(1)}`;
export const ADMIN_SEASON = `/(tabs)/admin/${ORG1}/seasons/${SID.fall27}`;
export const COACH_TEAM = `/(tabs)/admin/teams/${ID.navy}`;
export const KID = `/(tabs)/kids/${ID.child}`;
export const KID_TEAM = `${KID}/teams/${ID.navy}`;

/** The accessibility state of an element (`selected`, `checked`, `disabled`). */
export const stateOf = (n: TestInstance) =>
  (n.props.accessibilityState ?? {}) as { selected?: boolean; checked?: boolean | "mixed" };

export const labelOf = (n: TestInstance): string =>
  typeof n.props.accessibilityLabel === "string" ? n.props.accessibilityLabel : "";

/** Text a screen reader gets from an element: its label, else its text. */
export const spoken = (n: TestInstance): string => labelOf(n) || textOf(n);

/** The roles of the elements whose testID matches: every one must be a header. */
export function expectHeaders(r: RenderedApp, ...ids: (string | RegExp)[]): void {
  for (const id of ids) {
    const nodes = r.view.queryAllByTestId(id);
    expect(nodes.length).toBeGreaterThan(0);
    for (const n of nodes) expect(n.props.accessibilityRole).toBe("header");
  }
}

/**
 * Every element with this testID is at least 44 pt tall: itself, or the pressable host it sits in or holds (a row's testID can be on a wrapper
 * of the pressable). A control's width is only checked by `expectAccessible` (full-width controls have no width of their own).
 */
export function expectTapTargets(r: RenderedApp, ...ids: (string | RegExp)[]): void {
  const tall = (n: TestInstance): boolean => tapSize(n).height >= 44;
  const within = (n: TestInstance): boolean =>
    tall(n) || (n.children ?? []).some((c) => typeof c !== "string" && within(c as TestInstance));
  for (const id of ids) {
    const nodes = r.view.queryAllByTestId(id);
    expect(nodes.length).toBeGreaterThan(0);
    for (const n of nodes) {
      const near = within(n) || (n.parent ? tall(n.parent) : false);
      expect(near).toBe(true);
    }
  }
}

/** Pick a time through the mocked picker (`TimeField`): the picker takes a UTC `Date` whose UTC hours and minutes are the time. */
export async function pickTime(r: RenderedApp, fieldTestID: string, hhmm: string): Promise<void> {
  await press(r, fieldTestID);
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  const d = new Date(Date.UTC(2000, 0, 1, h, m));
  const picker = r.byTestId(`${fieldTestID}-picker`);
  await act(async () => {
    (picker.props.onChange as (e: unknown, d: Date) => void)(
      { type: "set", nativeEvent: { timestamp: d.getTime(), utcOffset: 0 } },
      d,
    );
  });
  await press(r, `${fieldTestID}-done`);
}

/** Pick a calendar day through the mocked picker (as `seasons-support.pickDate`). */
export async function pickDay(r: RenderedApp, fieldTestID: string, iso: string): Promise<void> {
  await press(r, fieldTestID);
  const d = new Date(`${iso}T00:00:00.000Z`);
  const picker = r.byTestId(`${fieldTestID}-picker`);
  await act(async () => {
    (picker.props.onChange as (e: unknown, d: Date) => void)(
      { type: "set", nativeEvent: { timestamp: d.getTime(), utcOffset: 0 } },
      d,
    );
  });
  await press(r, `${fieldTestID}-done`);
}

/** Texts of every element whose testID matches, in order. */
export const textsOf = (r: RenderedApp, id: string | RegExp): string[] =>
  r.view.queryAllByTestId(id).map((n) => textOf(n));

/** Holds every answer of the fake until `release()` (a tap while the first write is in flight). */
export function holdAnswers(api: object): () => void {
  let release: () => void = () => {};
  const gate = new Promise<void>((res) => {
    release = res;
  });
  const impl = api as { handle: (...a: unknown[]) => Promise<unknown> };
  const handle = impl.handle.bind(impl);
  impl.handle = async (...a: unknown[]) => {
    await gate;
    return handle(...a);
  };
  return release;
}

type Walkable = { props?: Record<string, unknown>; children?: unknown[] };
/** The testIDs under a node, in document order (the node's own first). */
export function testIdsIn(node: unknown): string[] {
  const out: string[] = [];
  const walk = (n: unknown): void => {
    if (!n || typeof n !== "object") return;
    const w = n as Walkable;
    if (typeof w.props?.testID === "string") out.push(w.props.testID);
    for (const c of w.children ?? []) walk(c);
  };
  walk(node);
  return out;
}
/** How many header elements sit under a node. */
export function headersIn(node: unknown): number {
  let count = 0;
  const walk = (n: unknown): void => {
    if (!n || typeof n !== "object") return;
    const w = n as Walkable;
    if (w.props?.accessibilityRole === "header") count += 1;
    for (const c of w.children ?? []) walk(c);
  };
  walk(node);
  return count;
}

/* ---------------------------------------------------------------------------------------------------------------------- *
 * 015 family world (specs/015-home-tabs T004): Jo's family for Home and the Schedule tab, served by `GET /v1/family/events`
 * (`fake-api/family-events.ts`). Real quirks kept on purpose: two children, three teams in TWO orgs, a team both children are
 * on (a sibling event: one row naming both), an event that has already ended today, a cancelled, a changed, and an org whose
 * "today" is a day later than the other's (a family with teams in two time zones, spec edge case "Time zones").
 *
 * Today is Saturday 2027-09-11 (`freezeToday(FAM.today)` puts the phone there; `dayLabel("2027-09-11")` = "Sat, Sep 11").
 *   Ava (FID.c1): Hawks 10U (Chargers) and Riverside Rangers (Riverside League).  Ben (FID.c2): Comets K-2 (Chargers) and Rangers.
 * The default events, by start (what the service would send; `f0` has ended so the fake leaves it out, as the service does):
 *   f0 Sat 9/11  7:00-8:00 AM   Hawks practice, ENDED
 *   f1 Sat 9/11  9:00-10:30 AM  Hawks game vs Riverside, arrive 8:30 AM, Field 3         (Ava)
 *   f2 Sat 9/11 11:30 AM-1:00 PM Comets game vs Helotes, Field 1                          (Ben)
 *   f3 Sun 9/12  6:00-7:30 PM   Hawks practice, Field 2                                   (Ava)
 *   f4 Tue 9/14  5:00-6:30 PM   Comets practice, CANCELLED (lightning)                    (Ben)
 *   f5 Wed 9/15  9:00 AM        Hawks game vs Hornets, CHANGED (was 10:00)                (Ava)
 *   f6 Thu 9/16  5:00-6:00 PM   Rangers practice, Riverside Park                          (Ava and Ben)
 *   f7 Sat 9/18  9:00 AM        Hawks game vs Wimberley                                   (Ava)
 * ---------------------------------------------------------------------------------------------------------------------- */
export const FAM = {
  today: "2027-09-11",
  orgA: ID.org,
  orgB: "0a000000-0000-4000-8000-000000000002",
  orgAName: "Boerne Youth Chargers",
  orgBName: "Riverside League",
  hawks: "e1000000-0000-4000-8000-0000000000a1",
  comets: "e1000000-0000-4000-8000-0000000000a2",
  rangers: "e1000000-0000-4000-8000-0000000000b1",
  ava: FID.c1,
  ben: FID.c2,
} as const;
export type FamTeam = "hawks" | "comets" | "rangers";
const TEAM_NAME: Record<FamTeam, string> = {
  hawks: "Hawks 10U",
  comets: "Comets K–2",
  rangers: "Riverside Rangers",
};
const CHILDREN: Record<FamTeam, { id: string; name: string }[]> = {
  hawks: [{ id: FAM.ava, name: "Ava" }],
  comets: [{ id: FAM.ben, name: "Ben" }],
  rangers: [
    { id: FAM.ava, name: "Ava" },
    { id: FAM.ben, name: "Ben" },
  ],
};

/** One `FamilyEvent` row: the event `n` of `team` with the extras of the contract; `over` changes any field. */
export function famEvent(
  n: number,
  team: FamTeam,
  over: Partial<SchEvent> = {},
  extra: { orgToday?: string } = {},
): FamilyEventRow {
  return {
    ...ev(n, over),
    team: { id: FAM[team], name: TEAM_NAME[team] },
    orgToday: extra.orgToday ?? FAM.today,
    children: CHILDREN[team],
  };
}
const hawksGame = (n: number, over: Partial<SchEvent>) =>
  famEvent(n, "hawks", { kind: "game", opponent: "Riverside", homeAway: "home", ...over });

/** f0 to f7 above. */
export const famEvents = (): FamilyEventRow[] => [
  famEvent(10, "hawks", { date: FAM.today, startTime: "07:00", endTime: "08:00", ended: true }),
  hawksGame(11, {
    date: FAM.today,
    startTime: "09:00",
    endTime: "10:30",
    arriveTime: "08:30",
    location: "Field 3",
  }),
  famEvent(12, "comets", {
    kind: "game",
    opponent: "Helotes",
    homeAway: "away",
    date: FAM.today,
    startTime: "11:30",
    endTime: "13:00",
    location: "Field 1",
  }),
  famEvent(13, "hawks", {
    date: "2027-09-12",
    startTime: "18:00",
    endTime: "19:30",
    location: "Field 2",
  }),
  famEvent(14, "comets", {
    date: "2027-09-14",
    startTime: "17:00",
    endTime: "18:30",
    location: "Field 2",
    cancelled: { reason: "lightning", reasonText: null },
    version: 2,
  }),
  hawksGame(15, {
    date: "2027-09-15",
    startTime: "09:00",
    endTime: "10:30",
    opponent: "Hornets",
    location: "Field 3",
    changed: { was: { startTime: "10:00" } },
    version: 2,
  }),
  famEvent(16, "rangers", {
    date: "2027-09-16",
    startTime: "17:00",
    endTime: "18:00",
    location: "Riverside Park",
  }),
  hawksGame(17, {
    date: "2027-09-18",
    startTime: "09:00",
    endTime: "10:30",
    opponent: "Wimberley",
    location: "Field 3",
  }),
];
/** The ids of the default events: `FAM_EV.f1` is `EV(11)`. */
export const FAM_EV = {
  f0: EV(10),
  f1: EV(11),
  f2: EV(12),
  f3: EV(13),
  f4: EV(14),
  f5: EV(15),
  f6: EV(16),
  f7: EV(17),
} as const;

/**
 * `count` Hawks practices on consecutive days from `from`, and TWO events at the same start on every fifth day (a Hawks practice
 * and a Comets practice at 6:00 PM), ids `EV(300 + i)`: enough for several pages at a small `pageSize`, with ties on the start so
 * a keyset that ignores the id loses or repeats a row. Practices 6:00-7:30 PM, "Field <i>".
 */
export function famMany(count: number, from = "2027-10-01"): FamilyEventRow[] {
  const out: FamilyEventRow[] = [];
  const start = Date.parse(`${from}T00:00:00Z`);
  for (let i = 0; i < count; i++) {
    const date = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
    out.push(famEvent(300 + i, "hawks", { date, location: `Field ${i}` }));
    if (i % 5 === 0) out.push(famEvent(600 + i, "comets", { date, location: `Field ${i} east` }));
  }
  return out;
}

/** Ava and Ben as `GET /v1/children` lists them (Alice's two children, first names Ava and Ben). */
export const famChildren = () => [
  c1AsAlice({ firstName: "Ava", preferredName: null, lastName: "Rivera" }),
  c2AsAlice({ firstName: "Ben", preferredName: null, lastName: "Rivera" }),
];

export interface FamInit {
  events?: FamilyEventRow[];
  /** `false` = an adult with no children. */
  children?: boolean;
  /** The most events one page holds (default: the request's own limit). */
  pageSize?: number;
  me?: typeof aliceMe;
  badge?: { showTab: boolean; unread: number; mention: boolean };
  rooms?: import("@sm/contracts").ChatRoomRow[];
  /** 017: the children `GET /v1/children` lists instead of Ava and Ben (`famChildren017Three()`, one child, ...). */
  kids?: unknown[];
}
/** The fake API of Jo's family: the events, the two children, and (when `badge` or `rooms` is given) the chat reads. */
export function famApi(init: FamInit = {}): ChatApi {
  const base = newApi({
    me: init.me ?? aliceMe,
    children: init.children === false ? [] : ((init.kids ?? famChildren()) as never),
    family: {
      events: init.events ?? famEvents(),
      ...(init.pageSize !== undefined ? { pageSize: init.pageSize } : null),
    },
  });
  return chatOn(base, {
    ...(init.badge ? { badge: init.badge } : null),
    ...(init.rooms ? { list: { active: init.rooms, archived: [] } } : null),
  });
}
/** The `/v1/family/events` requests a test's fake received, with their query strings. */
export const familyReads = (api: { calls: readonly { method: string; path: string }[] }) =>
  api.calls.filter((c) => c.method === "GET" && c.path.startsWith("/v1/family/events"));

/* ---- 015: a coach (of 3rd-4th Navy, `ID.navy`) for the Manage tab tests ---- */
const coachRole = { key: "coach", label: "Coach", pluralLabel: "Coaches" };
const coachSeason = {
  id: ID.season,
  name: "Fall 2027",
  status: "current",
  startDate: "2027-08-03",
  endDate: "2027-11-14",
} as const;
export const COACH_DETAIL015 = {
  org: { id: ID.org, name: ORG_NAME },
  leagueName: null,
  team: { id: ID.navy, name: "3rd–4th Navy" },
  division: { name: "3rd–4th", basis: "grade", rangeFrom: 3, rangeTo: 4, weightLimitLb: 100 },
  season: { ...coachSeason, ageAsOf: "2027-09-01" },
  staff: [
    {
      name: "Luis Ortega",
      role: coachRole,
      position: { key: "head", label: "Head coach" },
      isMe: true,
    },
  ],
  admins: [{ name: "Dana Whitfield" }],
  me: { assignmentId: "a5000000-0000-4000-8000-000000000001", version: 1 },
  roster: { players: [] },
} as unknown as CoachTeamDetail;
export const COACH_TEAMS015 = {
  orgs: [
    {
      org: COACH_DETAIL015.org,
      seasons: [
        {
          season: coachSeason,
          teams: [
            {
              teamId: ID.navy,
              teamName: "3rd–4th Navy",
              role: coachRole,
              position: { key: "head", label: "Head coach" },
              others: [],
            },
          ],
        },
      ],
    },
  ],
} as unknown as MyTeamsResponse;
/** `me` of a coach (one team) who is also an admin of `orgs` orgs (default none). */
export const coachMe015 = (me: MeResponse, orgs = 0): MeResponse => ({
  ...me,
  admin: { orgCount: orgs, leagueCount: 0, receivesUpdates: false },
  teams: { count: 1, memberOrgCount: 1 },
});
/** The coach's fake API: their team, its schedule (coach routes), and the given `me`. */
export const coachApi015 = (me: MeResponse) =>
  schedulesOn(
    newApi({ me, coach: { teams: COACH_TEAMS015, details: { [ID.navy]: COACH_DETAIL015 } } }),
    { coach: true },
  );

/* ---- 015: a guardian (Alice, child Sam = FID.c1) on 3rd-4th Navy, to open an event page from Home, Schedule or Family ---- */
export const guardianApi015 = () =>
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
    {
      guardian: {
        childId: FID.c1,
        firstName: "Leo",
        items: [
          {
            registrationId: REG.regLeo,
            team: { id: ID.navy, name: "3rd–4th Navy" },
            next: ev(1, { date: "2027-09-07" }),
            nextOpen: null,
            hasPast: true,
          },
        ],
      },
    },
  );
/** Route params of the guardian pages: Sam (`FID.c1`) on 3rd-4th Navy. */
export const GUARDIAN_PARAMS015 = { childId: FID.c1, teamId: ID.navy };

/* ---- 015: helpers of the Home, banner and Schedule list tests ---- */
type Host = { type?: unknown; props?: Record<string, unknown>; children?: unknown[] };
/** Every host node under `root` (itself included) for which `pred` holds, in document order. */
export function findAll(root: unknown, pred: (n: Host) => boolean): TestInstance[] {
  const out: TestInstance[] = [];
  const walk = (n: unknown): void => {
    if (!n || typeof n !== "object") return;
    const h = n as Host;
    if (h.props && pred(h)) out.push(n as TestInstance);
    for (const c of h.children ?? []) walk(c);
  };
  walk(root);
  return out;
}
/** The texts under a node that are drawn struck through (`StruckText`: `textDecorationLine: "line-through"`). */
export function struckTexts(node: unknown): string[] {
  return findAll(node, (n) => {
    const style = (n.props as { style?: unknown }).style;
    const flat = (StyleSheet.flatten(style as never) ?? {}) as { textDecorationLine?: string };
    return flat.textDecorationLine === "line-through";
  }).map((n) => textOf(n));
}
/** Holds every GET whose path matches until `release()`; the held request is not "in flight" for `settle()`. */
export function holdGets(api: object, path: RegExp): { release: () => void } {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const impl = api as unknown as {
    handle: (input: unknown, init?: { method?: string }) => Promise<unknown>;
  };
  const inner = impl.handle.bind(impl);
  impl.handle = async (input, init) => {
    const pathname = new URL(String(input), "http://fake.test").pathname;
    if ((init?.method ?? "GET") === "GET" && path.test(pathname)) await gate;
    return inner(input, init);
  };
  return { release };
}
/** The hrefs a screen opened for an event of a guardian's child, from the stack it lives in (research R7). */
export const eventHref = (
  stack: "home" | "schedule" | "kids",
  childId: string,
  teamId: string,
  eventId: string,
): string =>
  stack === "kids"
    ? `/(tabs)/kids/${childId}/teams/${teamId}/events/${eventId}`
    : `/(tabs)/${stack}/kids/${childId}/teams/${teamId}/events/${eventId}`;

/* ---------------------------------------------------------------------------------------------------------------------- *
 * 017 (specs/017-schedule-month T003): Jo's family a month and two months on, for the Month view and the child chips.
 * Appended to `famEvents()` (f0..f7 in September 2027, today Sat 9/11):
 *   m1 Sat 10/2  9:00 AM    Hawks game vs Kerrville, Field 3                  (Ava)
 *   m2 Sat 10/9  5:00 PM    Comets practice, CANCELLED (weather)              (Ben)   the only event that day: a hollow dot
 *   m3 Sat 11/6  5:00 PM    Rangers practice, Riverside Park                  (Ava and Ben)
 * ---------------------------------------------------------------------------------------------------------------------- */
export const famEvents017 = (): FamilyEventRow[] => [
  ...famEvents(),
  hawksGame(20, {
    date: "2027-10-02",
    startTime: "09:00",
    endTime: "10:30",
    opponent: "Kerrville",
    location: "Field 3",
  }),
  famEvent(21, "comets", {
    date: "2027-10-09",
    startTime: "17:00",
    endTime: "18:30",
    location: "Field 2",
    cancelled: { reason: "weather", reasonText: null },
    version: 2,
  }),
  famEvent(22, "rangers", {
    date: "2027-11-06",
    startTime: "17:00",
    endTime: "18:00",
    location: "Riverside Park",
  }),
];
export const FAM_EV017 = { m1: EV(20), m2: EV(21), m3: EV(22) } as const;

/** One child (Ava) as `GET /v1/children` lists her: no chips. */
export const famChildren017One = () => [famChildren()[0]];
/** Three children, two with the same display name ("Ben"): their chips say "Ben Rivera" and "Ben Okafor". */
export const famChildren017Three = () => [
  ...famChildren(),
  c1AsAlice({ id: FID.c3, firstName: "Ben", preferredName: null, lastName: "Okafor" }),
];
