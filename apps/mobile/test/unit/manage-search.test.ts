/**
 * 020 [US1 AS-6] `search` (`@/features/manage/searchResults`): at least 2 letters; names matching anywhere, case ignored; three
 * groups, each in name order and capped at 20; a team in both the admin's seasons and My teams listed once, opening the admin page.
 */
import { describe, expect, it } from "@jest/globals";
import type { MyTeamsResponse, SeasonDetail, SeasonRegistrationsResponse } from "@sm/contracts";
import { GROUP_CAP, search, searchKey } from "@/features/manage/searchResults";

const row = (
  id: string,
  first: string,
  last: string,
  guardians: string[],
  team: string | null = null,
) => ({
  id,
  child: { firstName: first, lastName: last },
  grade: "3",
  guardianNames: guardians,
  registeredAt: "2027-05-01T10:00:00.000Z",
  outsideRange: false,
  team: team ? { id: `t-${team}`, name: team } : null,
});
const list = (rows: ReturnType<typeof row>[]): SeasonRegistrationsResponse =>
  ({
    season: { id: "s1", name: "Fall 2027", ageAsOf: "2027-09-01" },
    orgName: "Boerne Youth Chargers",
    needsDivision: [],
    divisions: [{ division: {}, rows, noTeamCount: 0 }],
    total: rows.length,
    noTeamTotal: 0,
  }) as unknown as SeasonRegistrationsResponse;
const seasonWith = (teams: { id: string; name: string; archived?: boolean }[]): SeasonDetail =>
  ({
    id: "s1",
    name: "Fall 2027",
    divisions: [
      {
        id: "d1",
        name: "3rd–4th",
        teams: teams.map((t) => ({ ...t, archived: t.archived ? { at: "x", by: null } : null })),
      },
    ],
  }) as unknown as SeasonDetail;
const myTeams = (id: string, name: string): MyTeamsResponse =>
  ({
    orgs: [
      {
        org: { id: "o9", name: "Other" },
        seasons: [{ season: { name: "Spring 2028" }, teams: [{ teamId: id, teamName: name }] }],
      },
    ],
  }) as unknown as MyTeamsResponse;

const source = (
  o: {
    rows?: ReturnType<typeof row>[];
    teams?: { id: string; name: string; archived?: boolean }[];
    mine?: MyTeamsResponse;
  } = {},
) => ({
  seasons: [{ orgId: "o1", season: seasonWith(o.teams ?? []) }],
  registrations: [{ orgId: "o1", seasonId: "s1", list: list(o.rows ?? []) }],
  myTeams: o.mine,
});

describe("searchKey", () => {
  it("needs 2 letters after trimming; lower case", () => {
    expect(searchKey(" L ")).toBeNull();
    expect(searchKey(" LE ")).toBe("le");
  });
});

describe("search", () => {
  it("players by part of the name, case ignored, with team or 'No team' and the season", () => {
    const r = search(
      "ORT",
      source({
        rows: [
          row("r1", "Leo", "Ortega", ["Priya Ortega"], "3rd–4th Gold"),
          row("r2", "Lily", "Tran", []),
        ],
      }),
    );
    expect(r?.players.map((p) => [p.title, p.subtitle])).toEqual([
      ["Leo Ortega", "3rd–4th Gold · Fall 2027"],
    ]);
    expect(
      search("tran", source({ rows: [row("r2", "Lily", "Tran", [])] }))?.players[0]?.subtitle,
    ).toBe("No team · Fall 2027");
  });

  it("families by guardian name, each opening the child's registration", () => {
    const r = search(
      "priya",
      source({ rows: [row("r1", "Leo", "Ortega", ["Sam Ortega", "Priya Ortega"])] }),
    );
    expect(r?.families).toEqual([
      {
        id: "family-r1-1",
        title: "Priya Ortega",
        subtitle: "Guardian of Leo Ortega",
        target: { kind: "registration", orgId: "o1", seasonId: "s1", registrationId: "r1" },
      },
    ]);
  });

  it("teams of the season (not archived) and the adult's own; one in both opens the admin page", () => {
    const r = search(
      "navy",
      source({
        teams: [
          { id: "t1", name: "3rd–4th Navy" },
          { id: "t2", name: "Old Navy", archived: true },
        ],
        mine: {
          orgs: [...myTeams("t1", "3rd–4th Navy").orgs, ...myTeams("t5", "5th Navy").orgs],
        } as MyTeamsResponse,
      }),
    );
    expect(r?.teams.map((t) => [t.id, t.target.kind, t.subtitle])).toEqual([
      ["team-t1", "adminTeam", "3rd–4th · Fall 2027"],
      ["team-t5", "coachTeam", "Spring 2028"],
    ]);
  });

  it("each group in name order, at most 20", () => {
    const rows = Array.from({ length: 25 }, (_, i) =>
      row(`r${i}`, `Kid${String(25 - i).padStart(2, "0")}`, "Smith", []),
    );
    const r = search("smith", source({ rows }));
    expect(r?.players).toHaveLength(GROUP_CAP);
    expect(r?.players[0]?.title).toBe("Kid01 Smith");
  });

  it("too short: null", () => {
    expect(search("a", source())).toBeNull();
  });
});
