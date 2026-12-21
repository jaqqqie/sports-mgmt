/** 035 A4, A5, A1: which event the room's strip shows, where it leads from each place a room opens in, and whose mark a room carries. */
import { describe, expect, it } from "@jest/globals";
import { nextForFamily, nextForStaff, nextLine, nextTarget } from "@/features/chat/nextEvent";
import { kidsByTeam } from "@/features/chat/useTeamKids";
import { EV, ev } from "../fake-api/schedules";
import { FAM } from "../schedules-support";

const kid = { id: "c1", name: "Leo", colorSlot: 0 };
const cancelled = { cancelled: { reason: "lightning" as const, reasonText: null } };

describe("[035 A4] the next event", () => {
  it("a parent: from their child on the team; an ended one is not next, a cancelled one is", () => {
    const over = (n: number, x = {}) => ({ ...kid, next: ev(n, x) }) as never;
    expect(nextForFamily([over(1, { ended: true }), over(3, cancelled)], FAM.today)).toMatchObject({
      id: EV(3),
      cancelled: true,
    });
    expect(nextForFamily([{ ...kid, next: null }], FAM.today)).toBeNull();
    expect(nextForFamily([], FAM.today)).toBeNull();
  });

  it("the team's staff: from the team's schedule; nothing before it is read or when nothing is coming", () => {
    const upcoming = [ev(4, { ended: true }), ev(5)] as never;
    expect(nextForStaff({ today: FAM.today, upcoming })).toMatchObject({
      id: EV(5),
      childId: null,
    });
    expect(nextForStaff({ today: FAM.today, upcoming: [] })).toBeNull();
    expect(nextForStaff(undefined)).toBeNull();
  });

  it("a cancelled event always says so, at large text too", () => {
    const e = nextForFamily([{ ...kid, next: ev(3, cancelled) } as never], FAM.today);
    if (!e) throw new Error("no event");
    for (const compact of [false, true]) expect(nextLine(e, compact)).toMatch(/cancelled/i);
  });
});

describe("[035 A5] where the strip leads", () => {
  const base = {
    id: EV(1),
    kind: "practice",
    date: FAM.today,
    startTime: "18:00",
    location: "Field 3",
    cancelled: false,
    orgToday: FAM.today,
  } as const;
  const parent = { ...base, childId: "c1" };
  const coach = { ...base, childId: null };

  it("a parent's sheet opens in the room's own stack and knows the room is under it", () => {
    for (const [context, path] of [
      ["chat", "/chat/kids/"],
      ["home", "/home/kids/"],
      ["activity", "/home/kids/"],
      ["schedule", "/schedule/kids/"],
      ["family", "/kids/"],
    ] as const) {
      const { href, otherTab } = nextTarget(parent, "t1", context);
      expect(href.pathname).toContain(path);
      expect([otherTab, href.params.over]).toEqual([false, "room"]);
    }
  });

  it("a page in another tab does not claim to be over the room", () => {
    for (const [e, context] of [
      [parent, "manage"],
      [parent, "admin"],
      [coach, "chat"],
      [coach, "home"],
    ] as const) {
      const { href, otherTab } = nextTarget(e, "t1", context);
      expect(otherTab).toBe(true);
      expect(href.params.over).not.toBe("room");
    }
    expect(nextTarget(coach, "t1", "manage")).toMatchObject({
      otherTab: false,
      href: { params: { over: "room" } },
    });
  });
});

describe("[035 A1] whose mark a room carries", () => {
  it("each of the adult's children once per team, with or without an event; none for a child not read", () => {
    const item = (id: string) => ({ team: { id, name: id }, next: null });
    const mia = { id: "c2", name: "Mia", colorSlot: 1 };
    const teams = kidsByTeam([
      { kid, teams: [item("t1"), item("t1"), item("t2")] },
      { kid: mia, teams: [item("t1")] },
      { kid: { id: "c3", name: "Sam", colorSlot: 2 }, teams: undefined },
    ]);
    expect(teams.get("t1")?.map((k) => k.name)).toEqual(["Leo", "Mia"]);
    expect(teams.get("t2")?.map((k) => k.name)).toEqual(["Leo"]);
  });
});
