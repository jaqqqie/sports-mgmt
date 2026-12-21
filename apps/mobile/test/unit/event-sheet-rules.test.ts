/** 030 [A6] The event sheet's rules: the next event of a cancelled one, the reply button, and the children shown. */
import { describe, expect, it } from "@jest/globals";
import type { FamilyEvent } from "@sm/contracts";
import {
  canReplyInChat,
  nextAfterCancelled,
  roomHref,
  sheetChildren,
} from "@/features/schedules/eventSheetRules";
import { CH, roomRow } from "../fake-api/chat";
import { FAM, famEvent } from "../schedules-support";

const full = (row: ReturnType<typeof famEvent>): FamilyEvent => ({
  ...row,
  startsAt: `${row.date}T14:00:00Z`,
  endsAt: `${row.date}T15:00:00Z`,
});
const ev = (n: number, date: string, over = {}, team: "hawks" | "comets" = "hawks") =>
  full(famEvent(n, team, { date, startTime: "18:00", ...over }));

const cancelled = { reason: "lightning" as const, reasonText: null };
const current = (over = {}) => ({
  id: "this",
  kind: "practice" as const,
  date: "2027-09-14",
  startTime: "18:00",
  cancelled,
  ...over,
});

describe("[030 A5] nextAfterCancelled", () => {
  it("is the team's next event of the same kind after the cancelled one", () => {
    const events = [ev(1, "2027-09-13"), ev(2, "2027-09-16"), ev(3, "2027-09-15")];
    expect(nextAfterCancelled(events, current(), FAM.hawks)?.id).toBe(events[2]?.id);
  });

  it("skips another kind, another team, a cancelled or ended one, and the event itself", () => {
    const events = [
      ev(1, "2027-09-15", { kind: "game" }),
      ev(2, "2027-09-15", {}, "comets"),
      ev(3, "2027-09-15", { cancelled }),
      ev(4, "2027-09-15", { ended: true }),
      ev(5, "2027-09-15", { id: "this" }),
      ev(6, "2027-09-20"),
    ];
    expect(nextAfterCancelled(events, current(), FAM.hawks)?.id).toBe(events[5]?.id);
  });

  it("is the same day when it starts later, and not one that starts earlier", () => {
    const later = ev(1, "2027-09-14", { startTime: "19:00" });
    const earlier = ev(2, "2027-09-14", { startTime: "17:00" });
    expect(nextAfterCancelled([earlier, later], current(), FAM.hawks)?.id).toBe(later.id);
    expect(nextAfterCancelled([earlier], current(), FAM.hawks)).toBeUndefined();
  });

  it("is nothing for an event that is not cancelled, or when none is loaded", () => {
    const events = [ev(1, "2027-09-16")];
    expect(nextAfterCancelled(events, current({ cancelled: null }), FAM.hawks)).toBeUndefined();
    expect(nextAfterCancelled([], current(), FAM.hawks)).toBeUndefined();
  });
});

describe("[030 A4] canReplyInChat and roomHref", () => {
  it("shows for a team with an active room, and not for another team or before the rooms are read", () => {
    const rooms = { active: [roomRow({ teamId: CH.navy })] };
    expect(canReplyInChat(rooms, CH.navy)).toBe(true);
    expect(canReplyInChat(rooms, FAM.hawks)).toBe(false);
    expect(canReplyInChat({ active: [] }, CH.navy)).toBe(false);
    expect(canReplyInChat(undefined, CH.navy)).toBe(false);
  });

  it("opens the room in the stack the sheet is in", () => {
    expect(roomHref("home", "t1")).toEqual({
      pathname: "/(tabs)/home/chat/[teamId]",
      params: { teamId: "t1" },
    });
    expect(roomHref("schedule", "t1").pathname).toBe("/(tabs)/schedule/chat/[teamId]");
    expect(roomHref(undefined, "t1").pathname).toBe("/(tabs)/kids/chat/[teamId]");
  });
});

describe("[030 A3] sheetChildren", () => {
  const slots = new Map([
    ["a", 0],
    ["b", 1],
  ]);
  it("is the children on the event in the family events, each with its colour", () => {
    const event = {
      children: [
        { id: "a", name: "Ava" },
        { id: "b", name: "Ben" },
      ],
    };
    expect(sheetChildren(event, { id: "a", name: "Ava" }, slots)).toEqual([
      { id: "a", name: "Ava", colorSlot: 0 },
      { id: "b", name: "Ben", colorSlot: 1 },
    ]);
  });

  it("is the child the sheet was opened for when the event is not in the family events", () => {
    expect(sheetChildren(undefined, { id: "b", name: "Ben" }, slots)).toEqual([
      { id: "b", name: "Ben", colorSlot: 1 },
    ]);
  });

  it("has no colour for a child the Kids list has not given, and nothing when no child is known", () => {
    expect(sheetChildren(undefined, { id: "z", name: "Zed" }, slots)[0]?.colorSlot).toBeNull();
    expect(sheetChildren(undefined, undefined, slots)).toEqual([]);
  });
});
