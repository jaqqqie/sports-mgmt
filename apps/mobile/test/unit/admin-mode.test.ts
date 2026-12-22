/** 038: admin mode's rules: which season shows, what is "to sort out", which tabs an adult gets, and which page is a tab's first. */
import { describe, expect, it } from "@jest/globals";
import type { PermissionKey, SeasonFees, StaffPage } from "@sm/contracts";
import { type Club, resolveChoice } from "@/features/adminMode/choice";
import { sortOut, tabCounts } from "@/features/adminMode/sortOut";
import { activeTab, firstPageOf, tabsFor } from "@/features/adminMode/tabs";
import { seasonLine } from "@/features/adminMode/wording";
import "../_support";
import { JORDAN_INVITE, officeSeason } from "../office-support";
import { DID, division, G, SEASONS, SID, season, TID } from "../seasons-support";

const club = (id: string, ...seasons: ReturnType<typeof season>[]): Club =>
  ({ org: { id, name: id }, seasons }) as unknown as Club;
const past = (id: string, endDate: string) =>
  season({ id, name: id, startDate: "2026-01-01", endDate });

describe("[A5] the season shown", () => {
  it("first: a season going on now, in any club, before the next one", () => {
    expect(resolveChoice([club("a", SEASONS.fall28()), club("b", SEASONS.fall27())], null)).toEqual(
      {
        orgId: "b",
        seasonId: SID.fall27,
      },
    );
  });
  it("else the next to start; else the last to end", () => {
    const later = season({
      id: "later",
      name: "x",
      startDate: "2029-01-01",
      endDate: "2029-02-01",
    });
    expect(resolveChoice([club("a", later, SEASONS.fall28())], null)?.seasonId).toBe(SID.fall28);
    expect(
      resolveChoice([club("a", past("old", "2026-05-01"), past("new", "2026-09-01"))], null)
        ?.seasonId,
    ).toBe("new");
  });
  it("a choice is kept while it exists, also while its club is being read; a deleted one falls back within its club", () => {
    const wanted = { orgId: "b", seasonId: SID.fall28 };
    const a = club("a", SEASONS.fall27());
    expect(resolveChoice([a, club("b", SEASONS.fall28())], wanted)).toEqual(wanted);
    expect(resolveChoice([a, { ...club("b"), seasons: undefined }], wanted)).toEqual(wanted);
    expect(resolveChoice([a, club("b", SEASONS.spring27())], wanted)).toEqual({
      orgId: "b",
      seasonId: SID.spring27,
    });
    expect(resolveChoice([a, club("b")], wanted)).toEqual({ orgId: "b", seasonId: null });
  });
  it("a choice from another sign-in is dropped; no club is no choice", () => {
    expect(resolveChoice([club("a", SEASONS.fall27())], { orgId: "z", seasonId: "z" })?.orgId).toBe(
      "a",
    );
    expect(resolveChoice([], null)).toBeNull();
  });
});

const COACH_ROLE = { key: "coach", label: "Coach" };
const reads = (over: Partial<Parameters<typeof sortOut>[0]> = {}) =>
  sortOut({
    season: undefined,
    teamRole: COACH_ROLE,
    staff: undefined,
    registrations: undefined,
    fees: undefined,
    ...over,
  });
const registered = (needsDivisionCount: number) => ({ needsDivisionCount }) as never;

describe("[A3] to sort out", () => {
  it("nothing read, nothing listed", () => {
    expect(reads()).toEqual([]);
  });
  it("several teams with no coach open Staff by team; one opens its own page", () => {
    const [row] = reads({ season: officeSeason() });
    expect(row).toMatchObject({ id: "uncoached", target: { to: "staffByTeam" } });
    const one = officeSeason();
    one.divisions = one.divisions.filter((d) => d.id === G.g5);
    expect(reads({ season: one })[0]?.target).toEqual({
      to: "team",
      divisionId: G.g5,
      teamId: TID(4),
    });
  });
  it("an open invite counts as a coach; staff the role can't read is no gap", () => {
    const s = officeSeason();
    for (const d of s.divisions)
      for (const t of d.teams)
        t.staff = t.id === TID(8) ? [{ kind: "invite", roleKey: "coach" } as never] : null;
    expect(reads({ season: s }).some((r) => r.id === "uncoached")).toBe(false);
  });
  it("children: those with no division and those with no team together; one child opens the sign-up, several the No team list", () => {
    const s = season({
      id: "s",
      name: "s",
      registration: registered(2),
      divisions: [division({ id: DID(1), name: "3rd", noTeamCount: 3, teamCount: 1 })],
    });
    expect(tabCounts(s, "coach").signUps).toBe(5);
    expect(reads({ season: s }).find((r) => r.id === "children")?.target.to).toBe("noTeamList");
    const single = { ...s, registration: registered(1), divisions: [] };
    const list = {
      needsDivision: [{ id: "r1", child: { firstName: "Mia", lastName: "Tran" }, team: null }],
      divisions: [],
    } as never;
    expect(reads({ season: single, registrations: list })[0]).toMatchObject({
      title: expect.stringContaining("Mia Tran"),
      target: { to: "registration", registrationId: "r1" },
    });
    // The list isn't here (yet): the row still leads somewhere.
    expect(reads({ season: single })[0]?.target.to).toBe("noTeamList");
  });
  it("divisions with no team, unanswered invites, and Stripe needing details", () => {
    const rows = reads({
      season: SEASONS.fall27(),
      staff: { invites: [JORDAN_INVITE] } as unknown as StaffPage,
      fees: { stripe: "needs_details" } as SeasonFees,
    });
    expect(rows.map((r) => [r.id, r.target.to])).toEqual([
      ["divisions", "teams"],
      ["invites", "people"],
      ["stripe", "fees"],
    ]);
  });
  it("a season that has ended has nothing to place or staff, on the page or the tabs", () => {
    const over = { ...officeSeason(), status: "ended" as const };
    expect(reads({ season: over })).toEqual([]);
    expect(tabCounts(over, "coach")).toEqual({ signUps: 0, teams: 0 });
  });
});

describe("[A1] the tabs", () => {
  const names = (permissions: PermissionKey[], seasonId: string | null = "s") =>
    tabsFor(permissions, { orgId: "o", seasonId }).map((t) => t.tab);
  it("only what the role can read", () => {
    expect(names(["season_setup.read"])).toEqual(["season", "teams"]);
    expect(names(["season_setup.read", "registrations.read", "staff.read"])).toEqual([
      "season",
      "signUps",
      "teams",
      "people",
    ]);
  });
  it("a club with no season has no sign-ups or teams to show", () => {
    expect(names(["season_setup.read", "registrations.read", "staff.read"], null)).toEqual([
      "season",
      "people",
    ]);
  });
  it("a first page is one sitting right on the root; the same page deeper is an ordinary page", () => {
    const at = (...routes: string[]) => ({
      routes: routes.map((name, i) => ({ name, key: `k${i}` })),
    });
    const staff = "[orgId]/staff/index";
    expect(firstPageOf(at("index", staff), "k1")).toBe("people");
    expect(firstPageOf(at("index", staff, "[orgId]/staff/[adultId]"), "k2")).toBeNull();
    expect(firstPageOf(at("index", "[orgId]/index", staff), "k2")).toBeNull();
    expect(activeTab(at("index", staff, "[orgId]/staff/[adultId]"))).toBe("people");
    expect(activeTab(at("index", "[orgId]/index", staff))).toBe("season");
    expect(activeTab(undefined)).toBe("season");
  });
});

describe("[A2] the season's line", () => {
  const dates = { startDate: "2027-08-03", endDate: "2027-11-14" };
  it("counts the weeks of a season going on, first and last day included", () => {
    expect(seasonLine({ ...dates, status: "current", today: "2027-08-03" })).toContain(
      "week 1 of 15",
    );
    expect(seasonLine({ ...dates, status: "current", today: "2027-08-10" })).toContain(
      "week 2 of 15",
    );
    expect(seasonLine({ ...dates, status: "current", today: "2027-11-14" })).toContain(
      "week 15 of 15",
    );
    expect(seasonLine({ ...dates, status: "upcoming", today: "2027-01-01" })).not.toContain("week");
  });
});
