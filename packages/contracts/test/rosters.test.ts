import { describe, expect, it } from "vitest";
import {
  AddPlayersRequest,
  AddPlayersResponse,
  API_ERROR_CODES,
  ApiErrorSchema,
  ChildTeam,
  CoachRoster,
  CoachRosterPlayer,
  DivisionRoster,
  HTTP_STATUS_BY_ERROR_CODE,
  ROSTER_ADD_MAX,
  RosterPlayer,
  SetTeamRequest,
  SetTeamResponse,
  SM_CODES,
  SM_MAPPING,
} from "../src/index.js";

// 010 (specs/010-rosters T004; contracts/api.md "New file rosters.ts", "Changed schemas", "Errors").

// No @types/node in this package: a v4-shaped id from Math.random is enough for schema parsing.
const uuid = () =>
  "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () =>
    Math.floor(Math.random() * 16).toString(16),
  );
const at = "2027-06-01T15:00:00.000Z";
const item = (n = 1) => ({ registrationId: uuid(), expectedVersion: n });
const items = (n: number) => Array.from({ length: n }, () => item());

const player = (over: Record<string, unknown> = {}) => ({
  registrationId: uuid(),
  version: 2,
  child: { firstName: "Ella", lastName: "Brooks" },
  grade: "2",
  ageOnAsOf: 8,
  registeredAt: at,
  outsideRange: true,
  teamId: null,
  ...over,
});
const roster = (over: Record<string, unknown> = {}) => ({
  season: { id: uuid(), name: "Fall 2027", ageAsOf: "2027-09-01", archived: false },
  orgName: "Boerne Youth Chargers",
  division: { id: uuid(), name: "3rd–4th" },
  teams: [{ id: uuid(), name: "3rd–4th Navy", archived: false, playerCount: 5 }],
  players: [player()],
  noTeamCount: 3,
  needsDivisionCount: 2,
  can: { manage: true },
  ...over,
});

describe("ROSTER_ADD_MAX [plan gate answer 4]", () => {
  it("is 500", () => {
    expect(ROSTER_ADD_MAX).toBe(500);
  });
});

describe("DivisionRoster and RosterPlayer [FR-004, FR-011, contracts/api.md]", () => {
  it("parses the spec's shape, with and without a team on a player", () => {
    expect(DivisionRoster.safeParse(roster()).success).toBe(true);
    expect(
      DivisionRoster.safeParse(roster({ players: [player({ teamId: uuid() })] })).success,
    ).toBe(true);
  });
  it("needs every count and the can.manage flag", () => {
    for (const k of ["noTeamCount", "needsDivisionCount", "can", "teams", "players", "orgName"]) {
      const bad = roster() as Record<string, unknown>;
      delete bad[k];
      expect(DivisionRoster.safeParse(bad).success, `without ${k}`).toBe(false);
    }
  });
  it("refuses a negative count and an age below 0", () => {
    expect(DivisionRoster.safeParse(roster({ noTeamCount: -1 })).success).toBe(false);
    expect(RosterPlayer.safeParse(player({ ageOnAsOf: -1 })).success).toBe(false);
    expect(RosterPlayer.safeParse(player({ version: 0 })).success).toBe(false);
  });
  it("[FR-011] a player row carries no birth date: a sent one is dropped from the parsed value", () => {
    const out = RosterPlayer.parse(player({ dateOfBirth: "2019-01-01", dob: "2019-01-01" }));
    expect(Object.keys(out).sort()).toEqual([
      "ageOnAsOf",
      "child",
      "grade",
      "outsideRange",
      "registeredAt",
      "registrationId",
      "teamId",
      "version",
    ]);
  });
});

describe("AddPlayersRequest [FR-003, plan gate answer 4]", () => {
  it("one item and exactly 500 items parse", () => {
    expect(AddPlayersRequest.safeParse({ items: items(1) }).success).toBe(true);
    expect(AddPlayersRequest.safeParse({ items: items(500) }).success).toBe(true);
  });
  it("0 items and 501 items are refused", () => {
    expect(AddPlayersRequest.safeParse({ items: [] }).success).toBe(false);
    expect(AddPlayersRequest.safeParse({ items: items(501) }).success).toBe(false);
  });
  it("a duplicate registrationId is refused", () => {
    const a = item(1);
    const r = AddPlayersRequest.safeParse({ items: [a, item(2), { ...a, expectedVersion: 3 }] });
    expect(r.success).toBe(false);
  });
  it("an expectedVersion below 1, a non-integer one, a missing one and a bad id are refused", () => {
    for (const bad of [
      { registrationId: uuid(), expectedVersion: 0 },
      { registrationId: uuid(), expectedVersion: 1.5 },
      { registrationId: uuid(), expectedVersion: 2147483648 },
      { registrationId: uuid() },
      { registrationId: "not-a-uuid", expectedVersion: 1 },
    ])
      expect(AddPlayersRequest.safeParse({ items: [bad] }).success, JSON.stringify(bad)).toBe(
        false,
      );
  });
});

describe("AddPlayersResponse [FR-003: the announcement is built from `result`]", () => {
  const result = { added: 1, moved: 1, unchanged: 0 };
  it("is the division roster plus result {added, moved, unchanged}", () => {
    expect(AddPlayersResponse.safeParse({ ...roster(), result }).success).toBe(true);
  });
  it("needs result and all three of its counts, each a non-negative integer", () => {
    expect(AddPlayersResponse.safeParse(roster()).success).toBe(false);
    for (const k of ["added", "moved", "unchanged"]) {
      const bad = { ...result } as Record<string, unknown>;
      delete bad[k];
      expect(AddPlayersResponse.safeParse({ ...roster(), result: bad }).success, k).toBe(false);
      expect(
        AddPlayersResponse.safeParse({ ...roster(), result: { ...result, [k]: -1 } }).success,
        k,
      ).toBe(false);
    }
  });
});

describe("SetTeamRequest and SetTeamResponse [FR-001, US2-AS3]", () => {
  it("teamId is a uuid, or null for No team", () => {
    expect(SetTeamRequest.safeParse({ expectedVersion: 1, teamId: uuid() }).success).toBe(true);
    expect(SetTeamRequest.safeParse({ expectedVersion: 3, teamId: null }).success).toBe(true);
  });
  it("teamId must be present (undefined is not null), expectedVersion at least 1", () => {
    expect(SetTeamRequest.safeParse({ expectedVersion: 1 }).success).toBe(false);
    expect(SetTeamRequest.safeParse({ expectedVersion: 0, teamId: null }).success).toBe(false);
    expect(SetTeamRequest.safeParse({ teamId: null }).success).toBe(false);
    expect(SetTeamRequest.safeParse({ expectedVersion: 2147483647, teamId: null }).success).toBe(
      true,
    );
    expect(SetTeamRequest.safeParse({ expectedVersion: 2147483648, teamId: null }).success).toBe(
      false,
    );
    expect(SetTeamRequest.safeParse({ expectedVersion: 1, teamId: "x" }).success).toBe(false);
  });
  it("the response is the new version and the team (null after a take-off)", () => {
    expect(
      SetTeamResponse.safeParse({ version: 2, team: { id: uuid(), name: "3rd–4th Navy" } }).success,
    ).toBe(true);
    expect(SetTeamResponse.safeParse({ version: 3, team: null }).success).toBe(true);
    expect(SetTeamResponse.safeParse({ version: 0, team: null }).success).toBe(false);
  });
});

describe("CoachRosterPlayer and CoachRoster [FR-012, SC-005: 0 fields beyond FR-012]", () => {
  const ella = { firstName: "Ella", lastName: "Brooks", grade: "2", ageOnAsOf: 8 };
  it("exactly four keys parse", () => {
    expect(CoachRosterPlayer.safeParse(ella).success).toBe(true);
    expect(CoachRoster.safeParse({ players: [ella] }).success).toBe(true);
    expect(CoachRoster.safeParse({ players: [] }).success).toBe(true);
  });
  it("a fifth key fails, whatever it is (the API's own test parse must catch a leak)", () => {
    for (const extra of [
      { dateOfBirth: "2019-01-01" },
      { outsideRange: true },
      { registeredAt: at },
      { registrationId: uuid() },
      { guardianNames: ["Priya Ortega"] },
      { teamId: uuid() },
    ])
      expect(
        CoachRosterPlayer.safeParse({ ...ella, ...extra }).success,
        JSON.stringify(extra),
      ).toBe(false);
    expect(CoachRoster.safeParse({ players: [{ ...ella, outsideRange: false }] }).success).toBe(
      false,
    );
  });
  it("a missing key fails, and a grade outside the school grades", () => {
    for (const k of ["firstName", "lastName", "grade", "ageOnAsOf"]) {
      const bad = { ...ella } as Record<string, unknown>;
      delete bad[k];
      expect(CoachRosterPlayer.safeParse(bad).success, k).toBe(false);
    }
    expect(CoachRosterPlayer.safeParse({ ...ella, grade: "13" }).success).toBe(false);
  });
});

describe("ChildTeam [FR-013, P2]", () => {
  const coaches = {
    label: "Coach",
    pluralLabel: "Coaches",
    people: [
      { firstName: "Luis", lastName: "Ortega", isHead: true },
      { firstName: "Kendra", lastName: "Price", isHead: false },
    ],
  };
  it("a team name with staff groups, and with none", () => {
    expect(ChildTeam.safeParse({ name: "3rd–4th Navy", staffGroups: [coaches] }).success).toBe(
      true,
    );
    expect(ChildTeam.safeParse({ name: "3rd–4th White", staffGroups: [] }).success).toBe(true);
  });
  it("each person is a name and isHead: nothing else survives parsing (no contact, no ids)", () => {
    const out = ChildTeam.parse({
      name: "3rd–4th Navy",
      staffGroups: [
        {
          ...coaches,
          people: [
            {
              firstName: "Luis",
              lastName: "Ortega",
              isHead: true,
              email: "l@example.test",
              phone: "+15125550100",
              adultId: uuid(),
            },
          ],
        },
      ],
    });
    expect(Object.keys(out.staffGroups[0]?.people[0] ?? {}).sort()).toEqual([
      "firstName",
      "isHead",
      "lastName",
    ]);
  });
  it("needs label and pluralLabel in each group", () => {
    expect(
      ChildTeam.safeParse({
        name: "x",
        staffGroups: [{ pluralLabel: "Coaches", people: [] }],
      }).success,
    ).toBe(false);
    expect(
      ChildTeam.safeParse({ name: "x", staffGroups: [{ label: "Coach", people: [] }] }).success,
    ).toBe(false);
  });
});

describe("SM046 team_has_players [FR-008, contracts/api.md Errors]", () => {
  it("SM046 is the 46th code and maps to a 409 team_has_players", () => {
    expect(SM_CODES).toContain("SM046");
    expect(SM_MAPPING.SM046).toEqual({
      name: "team_has_players",
      code: "team_has_players",
      status: 409,
    });
  });
  it("team_has_players is a public error code with status 409", () => {
    expect(API_ERROR_CODES).toContain("team_has_players");
    expect(HTTP_STATUS_BY_ERROR_CODE.team_has_players).toBe(409);
  });
  it("the error envelope carries playerCount (at least 1), like staffCount", () => {
    const body = (playerCount: number) => ({
      error: {
        code: "team_has_players",
        message: "Take this team's players off it first.",
        playerCount,
      },
    });
    const ok = ApiErrorSchema.safeParse(body(2));
    expect(ok.success).toBe(true);
    expect((ok.data as { error: { playerCount?: number } } | undefined)?.error.playerCount).toBe(2);
    expect(ApiErrorSchema.safeParse(body(0)).success).toBe(false);
  });
});
