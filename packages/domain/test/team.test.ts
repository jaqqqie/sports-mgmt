import { describe, expect, it } from "vitest";
import {
  compareTeamNames,
  seasonTeamsLine,
  TEAM_LIMITS,
  teamCountLabel,
  validateTeamName,
} from "../src/team.js";

const t = (name: string, id = "a") => ({ id, name });
const sorted = (names: string[]) =>
  names
    .map((n) => t(n))
    .sort(compareTeamNames)
    .map((x) => x.name);

describe("team limits and order [005]", () => {
  it("limits", () => {
    expect(TEAM_LIMITS).toEqual({ nameMax: 40, maxPerDivision: 20 });
  });
  it("natural order", () => {
    expect(sorted(["Team 10", "Team 2"])).toEqual(["Team 2", "Team 10"]);
    expect(sorted(["3rd–4th Navy", "3rd–4th Gold"])).toEqual(["3rd–4th Gold", "3rd–4th Navy"]);
    expect(sorted(["Team 2", "Team 02"])).toHaveLength(2);
    expect(compareTeamNames(t("Team 02"), t("Team 3"))).toBeLessThan(0);
  });
  it("case-insensitive first, then raw, then id", () => {
    expect(compareTeamNames(t("team 2"), t("Team 3"))).toBeLessThan(0);
    expect(compareTeamNames(t("Team 2"), t("team 2"))).toBeLessThan(0);
    expect(compareTeamNames(t("Team 2", "a"), t("Team 2", "b"))).toBeLessThan(0);
    expect(compareTeamNames(t("Team 2", "b"), t("Team 2", "b"))).toBe(0);
  });
  it("validateTeamName trims", () => {
    expect(validateTeamName("")).toBe("required");
    expect(validateTeamName("   ")).toBe("required");
    expect(validateTeamName("x".repeat(40))).toBeNull();
    expect(validateTeamName("x".repeat(41))).toBe("too_long");
    expect(validateTeamName(` ${"x".repeat(40)} `)).toBeNull();
  });
  it("labels", () => {
    expect(teamCountLabel(0)).toBe("No teams");
    expect(teamCountLabel(1)).toBe("1 team");
    expect(teamCountLabel(3)).toBe("3 teams");
    expect(seasonTeamsLine(0, 4)).toBe("No teams yet");
    expect(seasonTeamsLine(1, 1)).toBe("1 team in 1 division");
    expect(seasonTeamsLine(8, 4)).toBe("8 teams in 4 divisions");
  });
});
