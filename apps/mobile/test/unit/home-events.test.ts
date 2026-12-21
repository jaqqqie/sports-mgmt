/** 029 [A7] Home's choices: which event is Next up (ended, cancelled, child filter), the 7-day cut of This week, the day label, and the chat line. */
import { describe, expect, it } from "@jest/globals";
import type { FamilyEvent } from "@sm/contracts";
import {
  chatLineFor,
  fillTarget,
  forChild,
  nextUpDay,
  nextUpOf,
  thisWeekOf,
  weekEnd,
} from "@/features/home/homeEvents";
import { CH, roomRow } from "../fake-api/chat";
import { FAM, famEvent } from "../schedules-support";

const day = (n: number) => {
  const d = new Date(Date.UTC(2027, 8, 11 + n));
  return d.toISOString().slice(0, 10);
};
/** The family world's row, with the two instants the contract adds. */
const full = (row: ReturnType<typeof famEvent>): FamilyEvent => ({
  ...row,
  startsAt: `${row.date}T14:00:00Z`,
  endsAt: `${row.date}T15:00:00Z`,
});
const ev = (n: number, team: "hawks" | "comets" | "rangers", date: string, over = {}) =>
  full(famEvent(n, team, { date, ...over }));

describe("Next up", () => {
  it("is the first event that has not ended", () => {
    const events = [
      ev(1, "hawks", day(0), { ended: true }),
      ev(2, "hawks", day(0)),
      ev(3, "hawks", day(1)),
    ];
    expect(nextUpOf(events)?.id).toBe(events[1]?.id);
  });

  it("is a cancelled event when it is the first not ended", () => {
    const events = [
      ev(1, "hawks", day(1), { cancelled: { reason: "lightning", reasonText: null } }),
      ev(2, "hawks", day(2)),
    ];
    expect(nextUpOf(events)?.id).toBe(events[0]?.id);
  });

  it("is nothing when every event has ended", () => {
    expect(nextUpOf([ev(1, "hawks", day(0), { ended: true })])).toBeUndefined();
  });

  it("follows the child filter: a child's own next event, siblings under either child", () => {
    const events = [
      ev(1, "hawks", day(0)), // Ava
      ev(2, "comets", day(1)), // Ben
      ev(3, "rangers", day(2)), // both
    ];
    expect(nextUpOf(forChild(events, FAM.ben))?.id).toBe(events[1]?.id);
    expect(nextUpOf(forChild(events, FAM.ava))?.id).toBe(events[0]?.id);
    expect(forChild(events, FAM.ben).map((e) => e.id)).toContain(events[2]?.id);
    expect(forChild(events, null)).toHaveLength(3);
  });
});

describe("This week", () => {
  it("holds the not-ended events up to 7 days after the org's today, without Next up", () => {
    const events = [
      ev(1, "hawks", day(0)),
      ev(2, "hawks", day(3)),
      ev(3, "hawks", day(7)),
      ev(4, "hawks", day(8)),
      ev(5, "hawks", day(1), { ended: true }),
    ];
    const next = nextUpOf(events);
    expect(thisWeekOf(events, next).map((e) => e.id)).toEqual([events[1]?.id, events[2]?.id]);
  });

  it("counts each event's days from its own org's today", () => {
    const far = full(famEvent(9, "rangers", { date: day(8) }, { orgToday: day(2) }));
    expect(thisWeekOf([ev(1, "hawks", day(0)), far], undefined).map((e) => e.id)).toContain(far.id);
  });

  it("keeps a cancelled event in the list", () => {
    const events = [
      ev(1, "hawks", day(0)),
      ev(2, "hawks", day(2), { cancelled: { reason: "heat", reasonText: null } }),
    ];
    expect(thisWeekOf(events, nextUpOf(events))).toHaveLength(1);
  });

  it("asks the pages to reach 7 days past the latest org today", () => {
    expect(weekEnd([])).toBeNull();
    expect(weekEnd([ev(1, "hawks", day(0))])).toBe(day(7));
  });
});

describe("Next up's day", () => {
  it("says Today, Tomorrow, then the day", () => {
    expect(nextUpDay(ev(1, "hawks", day(0)))).toBe("Today");
    expect(nextUpDay(ev(1, "hawks", day(1)))).toBe("Tomorrow");
    expect(nextUpDay(ev(1, "hawks", day(2)))).toBe("Mon, Sep 13");
  });
});

describe("the chat line", () => {
  const post = {
    senderName: "Tanya Brooks",
    removed: false,
    preview: "Do they need cleats",
    at: "2027-09-11T16:12:00Z",
    localDate: "2027-09-11",
    localTime: "16:12",
  };
  it("is the latest post of the room of the event's team", () => {
    const rooms = [
      roomRow({ teamId: CH.gold, lastPost: { ...post, senderName: "Other", preview: "x" } }),
      roomRow({ teamId: CH.navy, lastPost: post }),
    ];
    expect(chatLineFor(rooms, CH.navy)).toBe("Tanya Brooks: Do they need cleats");
  });

  it("says the removed wording for a removed post", () => {
    const rooms = [
      roomRow({ teamId: CH.navy, lastPost: { ...post, removed: true, preview: null } }),
    ];
    expect(chatLineFor(rooms, CH.navy)).toBe("Tanya Brooks: Message removed");
  });

  it("is nothing without a room for the team, or without a post", () => {
    expect(chatLineFor([roomRow({ teamId: CH.gold })], CH.navy)).toBeNull();
    expect(chatLineFor(undefined, CH.navy)).toBeNull();
    expect(chatLineFor([roomRow({ teamId: CH.navy, lastPost: null })], CH.navy)).toBeNull();
  });
});

describe("how far the pages must load", () => {
  const events = [ev(1, "hawks", day(0)), ev(2, "hawks", day(1))]; // Ava only
  it("reads on while a picked child has nothing yet", () => {
    expect(fillTarget(events, FAM.ben)).toBe(day(1));
  });
  it("stops at the end of the week once the picked child has an event, or with Everyone", () => {
    expect(fillTarget(events, FAM.ava)).toBe(day(7));
    expect(fillTarget(events, null)).toBe(day(7));
  });
  it("is nothing before any page is loaded", () => {
    expect(fillTarget([], FAM.ben)).toBeNull();
  });
});
