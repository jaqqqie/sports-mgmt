/** [018 FR-004, FR-005] `soonest` and `quickTeam` (features/children/soonest.ts): the child page's Next up and the quick actions' team. */
import { describe, expect, it } from "@jest/globals";
import { type ChildScheduleItem, quickTeam, soonest } from "@/features/children/soonest";
import { ev, game, ID } from "../fake-api/schedules";

const item = (
  team: { id: string; name: string },
  next: ReturnType<typeof ev> | null,
  over: Partial<ChildScheduleItem> = {},
): ChildScheduleItem =>
  ({
    registrationId: `a1000000-0000-4000-8000-00000000000${team.name.length % 10}`,
    team,
    next,
    nextOpen: null,
    hasPast: false,
    ...over,
  }) as ChildScheduleItem;
const navy = { id: ID.navy, name: "3rd–4th Navy" };
const gold = { id: ID.gold, name: "3rd–4th Gold" };

describe("soonest", () => {
  it("picks the earliest date across teams", () => {
    const pick = soonest([
      item(navy, ev(1, { date: "2027-09-14" })),
      item(gold, game(2, { date: "2027-09-11" })),
    ]);
    expect(pick?.team.id).toBe(ID.gold);
  });
  it("same date: the earlier start time", () => {
    const pick = soonest([
      item(navy, ev(1, { date: "2027-09-11", startTime: "18:00" })),
      item(gold, ev(2, { date: "2027-09-11", startTime: "09:00" })),
    ]);
    expect(pick?.team.id).toBe(ID.gold);
  });
  it("same date and time: by team name", () => {
    const at = { date: "2027-09-11", startTime: "09:00" };
    const pick = soonest([item(navy, ev(1, at)), item(gold, ev(2, at))]);
    expect(pick?.team.name).toBe("3rd–4th Gold");
  });
  it("keeps a cancelled soonest (the card strikes it and says what comes then)", () => {
    const cancelled = ev(1, {
      date: "2027-09-09",
      cancelled: { reason: "lightning", reasonText: null },
    });
    const pick = soonest([item(navy, cancelled), item(gold, game(2))]);
    expect(pick?.next.id).toBe(cancelled.id);
  });
  it("no items, or no team with anything to come: null", () => {
    expect(soonest([])).toBeNull();
    expect(soonest([item(navy, null), item(gold, null)])).toBeNull();
  });
});

describe("quickTeam", () => {
  it("the soonest event's team; with nothing to come, the first team; no team, null", () => {
    expect(quickTeam([item(navy, ev(1, { date: "2027-09-30" })), item(gold, game(2))])?.id).toBe(
      ID.gold,
    );
    expect(quickTeam([item(navy, null), item(gold, null)])?.id).toBe(ID.navy);
    expect(quickTeam([])).toBeNull();
  });
});
