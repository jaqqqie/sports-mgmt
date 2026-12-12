/**
 * 017 T028 [US2] [FR-007] [SC-004] `features/home/phoneCalendar.ts` with `expo-calendar` replaced by a fake: what is written per event,
 * write-only access asked only when something is new, refusal adds nothing, a second add never duplicates (ids kept per adult, last 500).
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { FamilyEvent } from "@sm/contracts";

const mockCreated: Record<string, unknown>[] = [];
const mockFailAt = { n: 0 };
const mockPermission = { granted: true };
const mockRequest = jest.fn(async (_writeOnly?: boolean) => ({ ...mockPermission }));
jest.mock("expo-calendar", () => ({
  requestCalendarPermissions: (w?: boolean) => mockRequest(w),
  getDefaultCalendarSync: () => ({
    createEvent: async (details: Record<string, unknown>) => {
      if (mockFailAt.n > 0 && mockCreated.length + 1 === mockFailAt.n) throw new Error("EventKit");
      mockCreated.push(details);
      return { id: `cal-${mockCreated.length}` };
    },
  }),
}));

import { ADULT_KEYS, getAdultSecure } from "@/auth/secure-storage";
import { addToPhoneCalendar, CALENDAR_MEMORY } from "@/features/home/phoneCalendar";

const ADULT = "00000000-0000-4000-8000-0000000000a1";
const ev = (n: number, over: Partial<FamilyEvent> = {}): FamilyEvent =>
  ({
    id: `e0000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    version: 1,
    kind: "game",
    date: "2027-09-18",
    startTime: "09:00",
    endTime: "10:30",
    arriveTime: null,
    location: "Field 3",
    opponent: "Wimberley",
    homeAway: "home",
    notes: null,
    cancelled: null,
    changed: null,
    ended: false,
    team: { id: "e1000000-0000-4000-8000-0000000000a1", name: "Hawks 10U" },
    orgToday: "2027-09-11",
    children: [
      { id: "c1111111-0000-4000-8000-000000000001", name: "Ava" },
      { id: "c2222222-0000-4000-8000-000000000002", name: "Ben" },
    ],
    startsAt: "2027-09-18T14:00:00.000Z",
    endsAt: "2027-09-18T15:30:00.000Z",
    ...over,
  }) as FamilyEvent;

beforeEach(() => {
  mockCreated.length = 0;
  mockFailAt.n = 0;
  mockPermission.granted = true;
  mockRequest.mockClear();
});

describe("[US2 AS-3] what is written", () => {
  it("title '<team> · <event title>', the place, the server's instants, notes '<children> · from the Sports app'", async () => {
    const r = await addToPhoneCalendar(`${ADULT}-w`, [ev(1)]);
    expect(r).toEqual({ added: 1, already: 0 });
    expect(mockRequest).toHaveBeenCalledWith(true); // write-only
    expect(mockCreated).toHaveLength(1);
    const c = mockCreated[0] as { startDate: Date; endDate: Date } & Record<string, unknown>;
    expect(c.title).toBe("Hawks 10U · Game vs Wimberley");
    expect(c.location).toBe("Field 3");
    expect(c.notes).toBe("Ava and Ben · from the Sports app");
    expect(c.startDate.toISOString()).toBe("2027-09-18T14:00:00.000Z");
    expect(c.endDate.toISOString()).toBe("2027-09-18T15:30:00.000Z");
    expect(Object.keys(c).sort()).toEqual(["endDate", "location", "notes", "startDate", "title"]);
  });
});

describe("[US2 AS-4] [SC-004] adding twice never duplicates", () => {
  it("the second add writes only the new ones and counts the rest as already there", async () => {
    const a = `${ADULT}-twice`;
    expect(await addToPhoneCalendar(a, [ev(1), ev(2)])).toEqual({ added: 2, already: 0 });
    expect(await addToPhoneCalendar(a, [ev(1), ev(2), ev(3)])).toEqual({ added: 1, already: 2 });
    expect(mockCreated).toHaveLength(3);
  });

  it("everything added before: nothing written, no mockPermission asked", async () => {
    const a = `${ADULT}-all`;
    await addToPhoneCalendar(a, [ev(1)]);
    mockRequest.mockClear();
    expect(await addToPhoneCalendar(a, [ev(1)])).toEqual({ added: 0, already: 1 });
    expect(mockRequest).not.toHaveBeenCalled();
    expect(mockCreated).toHaveLength(1);
  });

  it("the memory is per adult", async () => {
    await addToPhoneCalendar(`${ADULT}-one`, [ev(1)]);
    expect(await addToPhoneCalendar(`${ADULT}-two`, [ev(1)])).toEqual({ added: 1, already: 0 });
  });

  it(`keeps only the last ${CALENDAR_MEMORY} ids, event ids only`, async () => {
    const a = `${ADULT}-cap`;
    await addToPhoneCalendar(
      a,
      Array.from({ length: CALENDAR_MEMORY + 5 }, (_, i) => ev(i + 1)),
    );
    const kept = JSON.parse(
      (await getAdultSecure(ADULT_KEYS.calendarAdded, a)) ?? "[]",
    ) as string[];
    expect(kept).toHaveLength(CALENDAR_MEMORY);
    expect(kept[0]).toBe(ev(6).id);
  });
});

describe("[plan D14] a write that fails part way", () => {
  it("keeps the ids written before it, so the retry adds only the rest", async () => {
    const a = `${ADULT}-partial`;
    mockFailAt.n = 3;
    await expect(addToPhoneCalendar(a, [ev(1), ev(2), ev(3), ev(4)])).rejects.toThrow("EventKit");
    expect(mockCreated).toHaveLength(2);
    mockFailAt.n = 0;
    expect(await addToPhoneCalendar(a, [ev(1), ev(2), ev(3), ev(4)])).toEqual({
      added: 2,
      already: 2,
    });
    expect(mockCreated).toHaveLength(4);
  });
});

describe("[US2 AS-5] access refused", () => {
  it("adds nothing and says denied", async () => {
    mockPermission.granted = false;
    expect(await addToPhoneCalendar(`${ADULT}-denied`, [ev(1)])).toEqual({ denied: true });
    expect(mockCreated).toHaveLength(0);
  });
});
