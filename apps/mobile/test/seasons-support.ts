/**
 * Shared kit for the 004 mobile tests (T012). Everything the tests assume about the fake API's seasons
 * area (T040, `test/fake-api/seasons.ts`) is isolated HERE so T040 has one place to reconcile:
 *
 *   world:    `AdminWorld.seasons: Record<orgId, SeasonDetail[]>` and `AdminWorld.today: "YYYY-MM-DD"` (default "2027-08-10").
 *             The fake derives `OrgDetail.seasons`, every season read and every status from them.
 *   controls: `api.seasons` (see `SeasonsControls`).
 *   picker:   the mocked `@react-native-community/datetimepicker` default export spreads its props onto a host
 *             View whose testID is the one DateField passes: `<fieldTestID>-picker`.
 * Fixtures are built here (typed by `@sm/contracts`) so this file needs nothing from `admin-fixtures.ts`
 * beyond what 002 already exports.
 */
import type { Division, SeasonDetail, Team } from "@sm/contracts";
import { seasonStatus } from "@sm/domain";
import { act } from "@testing-library/react-native";
import { queryKeys } from "@/api/keys";
import { adminApi } from "@/features/admin/adminApi";
import { getGoneNotice, setGoneNotice } from "@/features/admin/goneNotice";
import type { FakeApi, RenderedApp } from "./_helpers";
import { expect, press } from "./_support";
import { AID, adminWorld, chargers, colts } from "./admin-fixtures";
import type { AdminWorld } from "./fake-api/admin";
import { deriveDivision, teamCan } from "./fake-api/seasons";

export const TODAY = "2027-08-10";
export const ORG1 = AID.org1;
export const ORG2 = AID.org2;

/** Ids: a = org 1 seasons, c = org 2 (Colts) seasons, d = divisions. */
export const SID = {
  fall27: "5e000000-0000-4000-8000-000000000001", // current, 5 divisions
  fall27cheer: "5e000000-0000-4000-8000-000000000002", // current too (two at once), empty
  fall28: "5e000000-0000-4000-8000-000000000003", // upcoming, empty
  spring27: "5e000000-0000-4000-8000-000000000004", // ended, 1 division
  fall26: "5e000000-0000-4000-8000-000000000005", // ARCHIVED, 2 divisions
  fall25: "5e000000-0000-4000-8000-000000000006", // ARCHIVED, 1 division, older
  coltsFall27: "5e000000-0000-4000-8000-0000000000c1", // org 2, 2 divisions
  coltsArchived: "5e000000-0000-4000-8000-0000000000c2", // org 2, archived
} as const;
export const DID = (n: number) => `d1000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const AT = "2027-08-01T15:04:05.000Z";

/** Ids for teams: `TID(n)`. */
export const TID = (n: number) => `e1000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/**
 * A team as the API answers it. `divisionId` is filled in by `division()` when the team is passed in its `teams`;
 * `can` follows `archived` (the season's archive state is applied by `season()`).
 */
export function team(over: Partial<Team> & Pick<Team, "id" | "name">): Team {
  const base = {
    divisionId: "",
    archived: null,
    version: 1,
    updatedAt: AT,
    updatedBy: null,
    playerCount: null,
    ...over,
  };
  return { ...base, can: over.can ?? teamCan(base, false), staff: over.staff ?? null };
}

/** An archived team (`archived.at` 2027-08-05, by nobody known unless given). */
export const archivedTeam = (over: Partial<Team> & Pick<Team, "id" | "name">): Team =>
  team({ archived: { at: "2027-08-05T15:00:00.000Z", by: null }, ...over });

/** `n` active teams named "Team 1" .. "Team n" with ids `TID(first + i)`. */
export const teamsOf = (n: number, first = 1000): Team[] =>
  Array.from({ length: n }, (_, i) => team({ id: TID(first + i), name: `Team ${i + 1}` }));

/**
 * A division as the API answers it: `teams` (default none) get this division's id, name order and `can`; `teamCount`,
 * `archivedTeamCount` and `can` follow from them (the season's archived state applies in `season()`).
 */
export function division(over: Partial<Division> & Pick<Division, "id" | "name">): Division {
  return deriveDivision(
    {
      basis: "grade",
      rangeFrom: 3,
      rangeTo: 4,
      weightLimitLb: null,
      registeredCount: null,
      noTeamCount: null,
      placeLimit: null,
      placesHeld: null,
      waitingCount: null,
      version: 1,
      updatedAt: AT,
      updatedBy: null,
      teams: [],
      teamCount: 0,
      archivedTeamCount: 0,
      can: { addTeam: true, edit: true, remove: true },
      ...over,
    },
    false,
  );
}

/** Fall 2027's divisions, deliberately NOT in FR-008 order (grade by start, then age; ties by name, case-insensitive). */
export const fall27Divisions = (): Division[] => [
  division({ id: DID(1), name: "3rd–4th", rangeFrom: 3, rangeTo: 4, weightLimitLb: 100 }),
  division({ id: DID(5), name: "7U", basis: "age", rangeFrom: 7, rangeTo: 8 }),
  division({ id: DID(4), name: "B Team", rangeFrom: 5, rangeTo: 6 }),
  division({ id: DID(2), name: "K–2nd", rangeFrom: 0, rangeTo: 2 }),
  division({ id: DID(3), name: "a Team", rangeFrom: 5, rangeTo: 6 }),
];
/** The order the season page must show them in, with each row's summary line (domain `divisionSummary`). */
export const FALL27_ORDER = [
  { name: "K–2nd", summary: "Grades K–2" },
  { name: "3rd–4th", summary: "Grades 3–4 · Max 100 lb" },
  { name: "a Team", summary: "Grades 5–6" },
  { name: "B Team", summary: "Grades 5–6" },
  { name: "7U", summary: "Ages 7–8 · as of Sep 1, 2027" },
] as const;

export function season(
  over: Partial<SeasonDetail> & Pick<SeasonDetail, "id" | "name">,
  today = TODAY,
): SeasonDetail {
  const base = {
    organizationId: ORG1,
    sport: "tackle_football" as const,
    startDate: "2027-08-03",
    endDate: "2027-11-14",
    ageAsOf: "2027-09-01",
    archived: null,
    copiedFrom: null,
    version: 1,
    createdAt: AT,
    updatedAt: AT,
    updatedBy: null,
    registration: null,
    waitlist: { on: true, afterClose: false, offerDays: 3, version: 0 },
    divisions: [] as Division[],
    teamCount: 0,
    limits: { maxDivisions: 30, maxTeamsPerDivision: 20, maxStaffPerTeam: 6 },
    ...over,
  };
  const divisions = base.divisions.map((d) => deriveDivision(d, base.archived !== null));
  return {
    ...base,
    divisions,
    teamCount: divisions.reduce((n, d) => n + d.teamCount, 0),
    status: seasonStatus(base.startDate, base.endDate, today),
    today,
    can: {
      edit: !base.archived,
      addDivision: !base.archived && base.divisions.length < 30,
      archive: !base.archived,
      restore: !!base.archived,
      delete: !base.archived && base.divisions.length === 0,
    },
  };
}

export const SEASONS = {
  fall27: () => season({ id: SID.fall27, name: "Fall 2027", divisions: fall27Divisions() }),
  fall27cheer: () =>
    season({
      id: SID.fall27cheer,
      name: "Fall 2027 Cheer",
      sport: "cheer",
      startDate: "2027-08-01",
      endDate: "2027-11-20",
    }),
  fall28: () =>
    season({
      id: SID.fall28,
      name: "Fall 2028",
      startDate: "2028-08-01",
      endDate: "2028-11-12",
      ageAsOf: "2028-09-01",
    }),
  spring27: () =>
    season({
      id: SID.spring27,
      name: "Spring 2027 Flag",
      sport: "flag_football",
      startDate: "2027-02-01",
      endDate: "2027-05-15",
      ageAsOf: "2027-03-01",
      divisions: [division({ id: DID(20), name: "1st–2nd", rangeFrom: 1, rangeTo: 2 })],
    }),
  fall26: () =>
    season({
      id: SID.fall26,
      name: "Fall 2026",
      startDate: "2026-08-04",
      endDate: "2026-11-15",
      ageAsOf: "2026-09-01",
      archived: { at: "2026-11-20T12:00:00.000Z", by: { name: "Alice Rivera", isMe: true } },
      divisions: [
        division({ id: DID(30), name: "3rd–4th", rangeFrom: 3, rangeTo: 4 }),
        division({ id: DID(31), name: "5th–6th", rangeFrom: 5, rangeTo: 6 }),
      ],
    }),
  fall25: () =>
    season({
      id: SID.fall25,
      name: "Fall 2025",
      startDate: "2025-08-05",
      endDate: "2025-11-16",
      ageAsOf: "2025-09-01",
      archived: { at: "2025-12-01T12:00:00.000Z", by: null },
      divisions: [division({ id: DID(40), name: "K–2nd", rangeFrom: 0, rangeTo: 2 })],
    }),
  /** Org 2 (Comfort Colts): a second tenant whose seasons must never show in org 1's screens. */
  coltsFall27: () =>
    season({
      id: SID.coltsFall27,
      organizationId: ORG2,
      name: "Colts Fall 2027",
      divisions: [
        division({ id: DID(50), name: "Colts 3rd–4th" }),
        division({ id: DID(51), name: "Colts 5th–6th", rangeFrom: 5, rangeTo: 6 }),
      ],
    }),
  coltsArchived: () =>
    season({
      id: SID.coltsArchived,
      organizationId: ORG2,
      name: "Colts Fall 2026",
      startDate: "2026-08-04",
      endDate: "2026-11-15",
      archived: { at: "2026-11-20T12:00:00.000Z", by: null },
      divisions: [division({ id: DID(52), name: "Colts K–2nd", rangeFrom: 0, rangeTo: 2 })],
    }),
};

/** 30 divisions (the cap), unique names. */
export const thirtyDivisions = (): Division[] =>
  Array.from({ length: 30 }, (_, i) =>
    division({ id: DID(100 + i), name: `Division ${i + 1}`, rangeFrom: i % 13, rangeTo: i % 13 }),
  );

export interface SeasonsWorldOptions {
  org1?: SeasonDetail[];
  org2?: SeasonDetail[];
  today?: string;
  /** Org 1 admins etc.; default `chargers()`. */
  chargersOver?: Parameters<typeof chargers>[0];
}

/** A world where Alice administers the Chargers (org 1) and the Colts (org 2), each with the given seasons. */
export function seasonsWorld(o: SeasonsWorldOptions = {}) {
  return adminWorld([chargers(o.chargersOver), colts()], {
    seasons: { [ORG1]: o.org1 ?? [], [ORG2]: o.org2 ?? [] },
    today: o.today ?? TODAY,
  } as Partial<AdminWorld>);
}

/** The usual org 1 set: two current, one upcoming, one ended, two archived; org 2 has its own. */
export const fullWorld = () =>
  seasonsWorld({
    org1: [
      SEASONS.fall26(),
      SEASONS.spring27(),
      SEASONS.fall28(),
      SEASONS.fall27cheer(),
      SEASONS.fall27(),
      SEASONS.fall25(),
    ],
    org2: [SEASONS.coltsFall27(), SEASONS.coltsArchived()],
  });

/** Test controls of the fake API's seasons area (T040 brief). Route names are the `seasonsApi` method names. */
export interface SeasonsControls {
  /** The next request to this route commits, but the client sees a network error (retry tests). */
  commitThenDropResponse(
    route:
      | "create"
      | "update"
      | "archive"
      | "restore"
      | "delete"
      | "addDivision"
      | "updateDivision"
      | "removeDivision"
      | "addTeam"
      | "updateTeam"
      | "archiveTeam"
      | "restoreTeam"
      | "deleteTeam"
      | "createInvite"
      | "assignStaff"
      | "positionStaff"
      | "unassignStaff",
  ): void;
  /** Another admin saved a season, division or team (a team id with `patch.divisionId` moves it): bumps its version, sets updatedBy/updatedAt (`by: null` = unknown), applies `patch` to its fields. */
  changeAsOtherAdmin(
    id: string,
    o: { by: { name: string; isMe: boolean } | null; at: string; patch?: Record<string, unknown> },
  ): void;
  /** Another admin deleted the season / removed the division / deleted the team: later requests for it answer 410 gone. */
  removeAsOtherAdmin(id: string): void;
}
export const controls = (api: FakeApi): SeasonsControls =>
  (api as unknown as { seasons: SeasonsControls }).seasons;

export const seasonsPath = (org = ORG1) => `/v1/admin/orgs/${org}/seasons`;

/* ---- screen helpers ---- */

/** Pick a date through the mocked picker on iOS: open the field's sheet, change the picker, press Done. */
export async function pickDate(r: RenderedApp, fieldTestID: string, iso: string): Promise<void> {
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

/** testIDs in document order (for "A is above B"). */
export function testIdOrder(r: RenderedApp): string[] {
  const out: string[] = [];
  const walk = (n: unknown): void => {
    if (!n || typeof n !== "object") return;
    const node = n as { props?: { testID?: string }; children?: unknown[] };
    if (typeof node.props?.testID === "string") out.push(node.props.testID);
    for (const c of node.children ?? []) walk(c);
  };
  walk(r.view.container);
  return out;
}

/** Label plus visible text of a row, for "row says X" checks. */
export const rowText = (n: { props: Record<string, unknown>; children?: unknown }): string =>
  `${String(n.props.accessibilityLabel ?? "")} | ${flat(n)}`;
function flat(n: unknown): string {
  if (typeof n === "string") return n;
  const c = (n as { children?: unknown[] }).children;
  return Array.isArray(c) ? c.map(flat).join(" ") : "";
}

/** The Admin tab was tapped while this screen is open: no discard dialog, the screen is left (spec: the tab tap counts as leaving). */
export async function expectLeavesViaAdminTab(r: RenderedApp): Promise<void> {
  // Loaded lazily (and untyped) so this kit typechecks before T040 adds the module; it is a runtime dependency of the tests.
  const { markLeavingViaTab } = require("@/features/common/leaveViaTab") as {
    markLeavingViaTab: () => void;
  };
  markLeavingViaTab();
  await r.nav.requestBack();
  expect(r.queryByTestId("discard-dialog")).toBeNull();
  expect(r.nav.left).toBe(true);
}

/** Navigation ended at `href` (a push/replace/navigate, or a plain back for screens that go back). */
export const wentTo = (r: RenderedApp, href: string): boolean =>
  r.router.hrefs().includes(href) || r.router.wentBack();

/* ---- "no longer an admin" (002's pattern: the API answers 404 to every admin request of the org) ---- */

export const NO_LONGER_ADMIN = "You're no longer an admin of Boerne Youth Chargers.";

/** From now on every admin request answers 404 not_found (reads and writes), as after being removed from the org. */
export function removeMeFromOrg(api: FakeApi): void {
  const gone = { status: 404, code: "not_found" } as const;
  api.fail("GET", /\/v1\/admin\/orgs\//, gone, Number.POSITIVE_INFINITY);
  for (const method of ["POST", "PATCH"] as const) {
    api.fail(method, /\/v1\/admin\/orgs\//, gone, Number.POSITIVE_INFINITY);
  }
}

/**
 * The screen is open, the org page under it is cached (as it is in the app), then the caller is removed from the
 * org and `queryKey` is refetched, which is what the screen sees on regaining focus or Retry.
 */
export async function loseAdminAccess(
  r: RenderedApp,
  api: FakeApi,
  queryKey: readonly unknown[],
): Promise<void> {
  await r.queryClient.prefetchQuery({
    queryKey: queryKeys.org(ORG1),
    queryFn: () => adminApi.org(ORG1),
  });
  removeMeFromOrg(api);
  await r.queryClient.refetchQueries({ queryKey });
  await r.settle();
}

/** The caller was told they are no longer an admin and was sent to Kids. */
export function expectNoLongerAdmin(r: RenderedApp): void {
  expect(r.router.lastHref()).toBe("/(tabs)/home");
  expect(r.announcements).toContain(NO_LONGER_ADMIN);
  expect(getGoneNotice()).toBe(NO_LONGER_ADMIN);
  setGoneNotice(null);
}

/* ---- teams fixtures shared by the division page, team form and archived teams tests (005) ---- */

export const G = {
  k2: DID(2),
  g34: DID(1),
  g5: DID(3),
  g6: DID(4),
  u7: DID(5),
  arch: DID(30),
  colts: DID(50),
};

export const archivedAt = {
  at: "2027-11-02T12:00:00.000Z",
  by: { name: "Alice Rivera", isMe: true },
};

export const div = (
  over: Partial<Division> & Pick<Division, "id" | "name">,
  teams: Team[],
): Division => division({ ...over, teams });

export const fall27 = (extra: Partial<Record<keyof typeof G, Team[]>> = {}): SeasonDetail => {
  const divisions = [
    div({ id: G.k2, name: "K–2nd", rangeFrom: 0, rangeTo: 2 }, extra.k2 ?? []),
    // Seeded out of name order on purpose: the page must list Gold, Navy, White (FR-005).
    div(
      { id: G.g34, name: "3rd–4th", rangeFrom: 3, rangeTo: 4, weightLimitLb: 100 },
      extra.g34 ?? [
        team({ id: TID(1), name: "3rd–4th Navy", divisionId: G.g34 }),
        team({ id: TID(2), name: "3rd–4th Gold", divisionId: G.g34 }),
        team({ id: TID(3), name: "3rd–4th White", divisionId: G.g34 }),
      ],
    ),
    div(
      { id: G.g5, name: "5th", rangeFrom: 5, rangeTo: 5 },
      extra.g5 ?? [
        team({ id: TID(4), name: "5th Navy", divisionId: G.g5 }),
        team({ id: TID(5), name: "5th Gold", divisionId: G.g5 }),
      ],
    ),
    div({ id: G.g6, name: "6th", rangeFrom: 6, rangeTo: 6 }, extra.g6 ?? []),
    div({ id: G.u7, name: "7U", basis: "age", rangeFrom: 7, rangeTo: 8 }, extra.u7 ?? []),
  ];
  return season({
    id: SID.fall27,
    name: "Fall 2027",
    divisions,
    teamCount: divisions.reduce((n, d) => n + d.teamCount, 0),
  });
};

/** Archived Fall 2026: one active and one archived team; everything read-only. */
export const fall26 = (): SeasonDetail => {
  const divisions = [
    div({ id: G.arch, name: "3rd–4th", rangeFrom: 3, rangeTo: 4 }, [
      team({ id: TID(30), name: "Fall26 Navy", divisionId: G.arch }),
      team({ id: TID(31), name: "Fall26 Old", divisionId: G.arch, archived: archivedAt }),
    ]),
  ];
  return season({
    id: SID.fall26,
    name: "Fall 2026",
    archived: { at: "2026-11-20T12:00:00.000Z", by: null },
    divisions,
    teamCount: 1,
  });
};

export const coltsSeason = (): SeasonDetail =>
  season({
    id: SID.coltsFall27,
    organizationId: ORG2,
    name: "Colts Fall 2027",
    divisions: [
      div({ id: G.colts, name: "Colts 3rd–4th" }, [
        team({ id: TID(50), name: "Colts Navy", divisionId: G.colts }),
      ]),
    ],
    teamCount: 1,
  });

export const teamsWorld = (s: SeasonDetail = fall27()) =>
  seasonsWorld({ org1: [s, fall26()], org2: [coltsSeason()] });

export const SEASON_HREF = `/(tabs)/admin/${ORG1}/seasons/${SID.fall27}`;
export const divHref = (id: string, seasonId: string = SID.fall27) =>
  `/(tabs)/admin/${ORG1}/seasons/${seasonId}/divisions/${id}`;
export const dismissTos = (r: RenderedApp) =>
  r.router.calls.filter((c) => c.method === "dismissTo").map((c) => c.href);
