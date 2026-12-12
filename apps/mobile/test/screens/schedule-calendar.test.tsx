/**
 * 017 T028 [US2] [FR-007] "Add these to my phone's calendar" on Schedule, with `features/home/phoneCalendar` replaced by a fake
 * (its own rules are in unit/phone-calendar.test.ts). AS-1 (List: every upcoming, not cancelled event matching the chip, read to the
 * last page first with "Getting events…"; Month: the shown month's), AS-2 (none to add: no button), AS-3/AS-4 (the result line,
 * announced), AS-5 (refused: the Settings box), AS-6 (the question says later changes won't follow).
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { userEvent, waitFor } from "@testing-library/react-native";
import { Linking } from "react-native";
import Schedule from "@/app/(tabs)/schedule/index";
import type { CalendarResult } from "@/features/home/phoneCalendar";
import { freezeToday, itIsAccessible, press, textOf } from "../_support";
import { renderApp } from "../render";
import {
  FAM,
  FAM_EV,
  FAM_EV017,
  famApi,
  famEvents,
  famEvents017,
  holdGets,
} from "../schedules-support";

const mockAdd = jest.fn(
  async (_adult: string, events: readonly { id: string }[]): Promise<CalendarResult> => ({
    added: events.length,
    already: 0,
  }),
);
const mockSupported = { value: true };
jest.mock("@/features/home/phoneCalendar", () => ({
  addToPhoneCalendar: (a: string, e: readonly { id: string }[]) => mockAdd(a, e),
  calendarSupported: () => mockSupported.value,
}));

freezeToday(FAM.today);
beforeEach(() => {
  mockAdd.mockClear();
  mockSupported.value = true;
});

const open = (api = famApi({ events: famEvents017() }), extra: Record<string, unknown> = {}) =>
  renderApp(<Schedule />, { api, ...extra });
type R = Awaited<ReturnType<typeof open>>;
const ids = () => (mockAdd.mock.calls.at(-1)?.[1] ?? []).map((e) => e.id);
const ask = async (r: R) => {
  await press(r, "schedule-add-calendar");
  await waitFor(() => expect(r.queryByTestId("schedule-add-calendar-dialog")).not.toBeNull());
};

describe("[US2 AS-1] [AS-6] which events, and the question", () => {
  it("List, All: every upcoming, not cancelled event; 'Add 8 events …' with the 'won't update' line", async () => {
    const r = await open();
    expect(textOf(r.byTestId("schedule-add-calendar"))).toBe("Add these to my phone's calendar");
    await ask(r);
    expect(textOf(r.byTestId("schedule-add-calendar-dialog"))).toContain(
      "Add 8 events to your phone's calendar?",
    );
    expect(textOf(r.byTestId("schedule-add-calendar-dialog"))).toContain(
      "Changes made later won't update your calendar.",
    );
    await press(r, "schedule-add-calendar-confirm");
    await r.settle();
    expect(ids()).toEqual([
      FAM_EV.f1,
      FAM_EV.f2,
      FAM_EV.f3,
      FAM_EV.f5,
      FAM_EV.f6,
      FAM_EV.f7,
      FAM_EV017.m1,
      FAM_EV017.m3,
    ]);
  });

  it("List, Ben chosen: only Ben's (the cancelled one left out)", async () => {
    const r = await open();
    await press(r, `schedule-chip-${FAM.ben}`);
    await ask(r);
    expect(textOf(r.byTestId("schedule-add-calendar-dialog"))).toContain("Add 3 events");
    await press(r, "schedule-add-calendar-confirm");
    await r.settle();
    expect(ids()).toEqual([FAM_EV.f2, FAM_EV.f6, FAM_EV017.m3]);
  });

  it("Month: the shown month's", async () => {
    const r = await open();
    await press(r, "schedule-mode-month");
    await press(r, "schedule-month-next"); // October: m1 (m2 is cancelled)
    await r.settle();
    await ask(r);
    expect(textOf(r.byTestId("schedule-add-calendar-dialog"))).toContain(
      "Add 1 event to your phone's calendar?",
    );
    await press(r, "schedule-add-calendar-confirm");
    await r.settle();
    expect(ids()).toEqual([FAM_EV017.m1]);
  });

  it("List with more pages: 'Getting events…' until the last page is in, then the question counts them all", async () => {
    const r = await open(famApi({ events: famEvents017(), pageSize: 3 }));
    await press(r, "schedule-add-calendar");
    await waitFor(() => expect(r.queryByTestId("schedule-add-calendar-dialog")).not.toBeNull());
    expect(textOf(r.byTestId("schedule-add-calendar-dialog"))).toContain("Add 8 events");
  });

  it("Cancel adds nothing", async () => {
    const r = await open();
    await ask(r);
    await press(r, "schedule-add-calendar-cancel");
    await r.settle();
    expect(mockAdd).not.toHaveBeenCalled();
    expect(r.queryByTestId("schedule-add-calendar-dialog")).toBeNull();
  });
});

describe("[US2 AS-2] nothing to add", () => {
  it("only cancelled events: no button", async () => {
    const r = await open(famApi({ events: famEvents().filter((e) => e.cancelled !== null) }));
    expect(r.queryByTestId("schedule-add-calendar")).toBeNull();
  });
  it("no events: no button", async () => {
    const r = await open(famApi({ events: [] }));
    expect(r.queryByTestId("schedule-add-calendar")).toBeNull();
  });
});

describe("[US2 AS-3] [AS-4] the result line", () => {
  it("'8 events added', shown and announced", async () => {
    const r = await open();
    await ask(r);
    await press(r, "schedule-add-calendar-confirm");
    await r.settle();
    expect(textOf(r.byTestId("schedule-add-calendar-result"))).toBe("8 events added");
    expect(r.announcements).toContain("8 events added");
  });
  it("'3 events added · 5 were already there'", async () => {
    mockAdd.mockResolvedValueOnce({ added: 3, already: 5 });
    const r = await open();
    await ask(r);
    await press(r, "schedule-add-calendar-confirm");
    await r.settle();
    expect(textOf(r.byTestId("schedule-add-calendar-result"))).toBe(
      "3 events added · 5 were already there",
    );
  });
  it("'All 8 were already there'", async () => {
    mockAdd.mockResolvedValueOnce({ added: 0, already: 8 });
    const r = await open();
    await ask(r);
    await press(r, "schedule-add-calendar-confirm");
    await r.settle();
    expect(textOf(r.byTestId("schedule-add-calendar-result"))).toBe("All 8 were already there");
  });
});

describe("[ADR 0022] iOS 17+ only", () => {
  it("below iOS 17 or on Android: no button", async () => {
    mockSupported.value = false;
    const r = await open();
    expect(r.queryByTestId("schedule-mode-list")).not.toBeNull();
    expect(r.queryByTestId("schedule-add-calendar")).toBeNull();
  });
});

describe("[US2 AS-1] reading every page first", () => {
  it("the button says 'Getting events…' while the pages come", async () => {
    const api = famApi({ events: famEvents017(), pageSize: 3 });
    const r = await open(api);
    const held = holdGets(api, /^\/v1\/family\/events$/);
    await press(r, "schedule-add-calendar");
    await waitFor(() =>
      expect(textOf(r.byTestId("schedule-add-calendar"))).toBe("Getting events…"),
    );
    held.release();
    await waitFor(() => expect(r.queryByTestId("schedule-add-calendar-dialog")).not.toBeNull());
  });

  it("a page that fails while getting: the button comes back with 'Couldn't add the events. Try again.', no question", async () => {
    const api = famApi({ events: famEvents017(), pageSize: 3 });
    const r = await open(api);
    api.fail("GET", /^\/v1\/family\/events/, { status: 500, code: "internal" }, 3);
    await press(r, "schedule-add-calendar");
    await waitFor(() => expect(r.queryByTestId("schedule-add-calendar-failed")).not.toBeNull());
    expect(r.queryByTestId("schedule-add-calendar-dialog")).toBeNull();
    expect(textOf(r.byTestId("schedule-add-calendar"))).toBe("Add these to my phone's calendar");
  });

  it("every page read and nothing to add: says so, no question", async () => {
    const cancelled = famEvents017().filter((e) => e.cancelled !== null); // f4, m2
    const r = await open(famApi({ events: cancelled, pageSize: 1 }));
    await press(r, "schedule-add-calendar");
    await waitFor(() =>
      expect(textOf(r.byTestId("schedule-add-calendar-result"))).toBe(
        "Nothing to add: every event is cancelled or over.",
      ),
    );
    expect(r.queryByTestId("schedule-add-calendar-dialog")).toBeNull();
  });
});

describe("[plan D14] a failed write", () => {
  it("'Couldn't add the events. Try again.', announced", async () => {
    mockAdd.mockRejectedValueOnce(new Error("EventKit"));
    const r = await open();
    await ask(r);
    await press(r, "schedule-add-calendar-confirm");
    await r.settle();
    expect(textOf(r.byTestId("schedule-add-calendar-failed"))).toBe(
      "Couldn't add the events. Try again.",
    );
    expect(r.announcements).toContain("Couldn't add the events. Try again.");
  });
});

describe("[US2 AS-5] access refused", () => {
  it("the box says so and Open Settings opens the app's settings", async () => {
    mockAdd.mockResolvedValueOnce({ denied: true });
    const settings = jest.spyOn(Linking, "openSettings").mockResolvedValue(undefined as never);
    const r = await open();
    await ask(r);
    await press(r, "schedule-add-calendar-confirm");
    await r.settle();
    expect(textOf(r.byTestId("schedule-add-calendar-denied"))).toContain(
      "Calendar access is off. Turn it on in Settings to add events.",
    );
    await userEvent.press(r.byTestId("schedule-add-calendar-settings"));
    expect(settings).toHaveBeenCalled();
    settings.mockRestore();
  });
});

describe("[FR-010] accessibility", () => {
  itIsAccessible("[FR-010] [US2]", "Schedule with the calendar result", async (v) => {
    const r = await open(famApi({ events: famEvents017() }), v);
    await ask(r);
    await press(r, "schedule-add-calendar-confirm");
    await r.settle();
    return r;
  });
});
