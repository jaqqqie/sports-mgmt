/** 023 T002 [FR-003] [FR-004] [US2-1] The cards' team line and the child card's when-line split (plan D6). */
import { describe, expect, it } from "@jest/globals";
import { nextTeamLine, whenLine, whenParts } from "@/features/children/wording";
import { cardTeamLine } from "@/features/home/wording";
import { ev, game } from "../fake-api/schedules";
import { famEvent } from "../schedules-support";

describe("cardTeamLine (Home)", () => {
  it("a practice is the team's name", () => {
    expect(cardTeamLine(famEvent(1, "hawks"))).toBe("Hawks 10U");
  });
  it("a game is '<team> vs <opponent>'", () => {
    expect(cardTeamLine(famEvent(2, "hawks", { kind: "game", opponent: "Riverside" }))).toBe(
      "Hawks 10U vs Riverside",
    );
  });
  it("a game with no opponent yet is '<team> vs TBD'", () => {
    expect(cardTeamLine(famEvent(3, "comets", { kind: "game", opponent: null }))).toBe(
      "Comets K–2 vs TBD",
    );
  });
});

describe("nextTeamLine (child page)", () => {
  it("same rule: practice, game, game with no opponent", () => {
    expect(nextTeamLine("3rd–4th Navy", ev(1))).toBe("3rd–4th Navy");
    expect(nextTeamLine("3rd–4th Navy", game(2, { opponent: "Helotes Hawks" }))).toBe(
      "3rd–4th Navy vs Helotes Hawks",
    );
    expect(nextTeamLine("3rd–4th Navy", game(3, { opponent: null }))).toBe("3rd–4th Navy vs TBD");
  });
});

describe("whenParts", () => {
  it("a game: the lead up to the time, then the start time; lead + time is whenLine", () => {
    const e = game(1, { date: "2027-09-11" }); // 09:00
    expect(whenParts(e)).toEqual({ lead: "Game · Sat, Sep 11 · ", time: "9:00 AM" });
    expect(whenParts(e).lead + whenParts(e).time).toBe(whenLine(e));
  });
  it("a practice: the time part is the range", () => {
    const e = ev(1, { date: "2027-09-07" }); // 18:00-19:30
    expect(whenParts(e)).toEqual({ lead: "Practice · Tue, Sep 7 · ", time: "6:00–7:30 PM" });
    expect(whenParts(e).lead + whenParts(e).time).toBe(whenLine(e));
  });
});
