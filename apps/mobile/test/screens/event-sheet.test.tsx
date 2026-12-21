/**
 * 030 [A1] [A3] [A4] [A5] A parent's event as a sheet: what it shows, the reply button, the next event of a cancelled one, and how it closes.
 * Opened as the Home stack's route (`home/kids/<child>/teams/<team>/events/<event>`); the sheet's own animation ends with `router.back()`.
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent, waitFor } from "@testing-library/react-native";
import { Text } from "react-native";
import HomeEvent from "@/app/(tabs)/home/kids/[childId]/teams/[teamId]/events/[eventId]";
import { consumeOrigin, markOpenedFromActivity } from "@/features/notices/origin";
import { useRouteSheetOpen } from "@/ui/routeSheetOpen";
import { newApi, textOf } from "../_support";
import { chatOn, roomRow } from "../fake-api/chat";
import { EV, ID, schedulesOn } from "../fake-api/schedules";
import { aliceMe, c1AsAlice, ID as FID } from "../fixtures";
import { renderApp, setScreenFocused } from "../render";
import { famEvent } from "../schedules-support";

const navy = { id: ID.navy, name: "3rd–4th Navy" };
/** A family event of the Navy team that the adult's child Leo is on. */
const navyEvent = (n: number, over = {}) => ({
  ...famEvent(n, "hawks", over),
  team: navy,
  children: [{ id: FID.c1, name: "Leo" }],
});

async function open(
  eventId: string,
  { room = true, family = [] as ReturnType<typeof navyEvent>[] } = {},
) {
  const world = newApi({
    me: aliceMe,
    children: [c1AsAlice()] as never,
    family: { events: family },
  });
  const api = chatOn(
    schedulesOn(world, {
      guardian: {
        childId: ID.child,
        firstName: "Leo",
        items: [{ registrationId: ID.reg, team: navy, next: null, nextOpen: null, hasPast: true }],
      },
    }),
    room ? { list: { active: [roomRow({ teamId: ID.navy })], archived: [] } } : {},
  );
  return renderApp(
    <>
      <HomeEvent />
      <BarProbe />
    </>,
    { api, params: { childId: ID.child, teamId: ID.navy, eventId } },
  );
}

/** Says whether the floating tab bar is told to hide. */
function BarProbe() {
  return <Text testID="bar-hidden">{useRouteSheetOpen() ? "yes" : "no"}</Text>;
}

describe("[030 A3] what the sheet shows", () => {
  it("keeps the event's lines and shows the adult's child with the team", async () => {
    const r = await open(EV(1), { family: [navyEvent(1)] });
    expect(r.byTestId("event-sheet")).toBeTruthy();
    expect(r.focus.testID()).toBe("event-title");
    expect(textOf(r.byTestId("event-title"))).toBe("Practice");
    expect(textOf(r.byTestId("event-location"))).toBeTruthy();
    expect(textOf(r.byTestId(`event-child-${FID.c1}`))).toContain("3rd–4th Navy");
  });

  it("says Cancelled for a cancelled event", async () => {
    const r = await open(EV(2));
    expect(textOf(r.byTestId("event-cancelled"))).toBe("Cancelled · Lightning");
  });
});

describe("[030 A4] Reply in the team chat", () => {
  it("opens the team's room in the same stack when the adult has the room", async () => {
    const r = await open(EV(1));
    await userEvent.press(r.byTestId("event-reply"));
    // 031: the room opens with the event's tag in its params
    expect(r.router.lastHref()).toContain(`/(tabs)/home/chat/${ID.navy}`);
    expect(r.router.lastHref()).toContain("eventId=");
  });

  it("is not there when the adult has no room for the team", async () => {
    const r = await open(EV(1), { room: false });
    expect(r.queryByTestId("event-title")).not.toBeNull();
    expect(r.queryByTestId("event-reply")).toBeNull();
  });
});

describe("[030 A5] a cancelled event offers the team's next one", () => {
  const later = navyEvent(7, { date: "2027-09-14", startTime: "18:00", id: EV(7) });

  it("replaces the sheet with the next event of the same kind", async () => {
    const r = await open(EV(2), {
      family: [
        navyEvent(2, {
          id: EV(2),
          date: "2027-09-09",
          cancelled: { reason: "lightning", reasonText: null },
        }),
        later,
      ],
    });
    await waitFor(() => expect(r.queryByTestId("event-next")).not.toBeNull());
    await userEvent.press(r.byTestId("event-next"));
    expect(r.router.calls.at(-1)).toMatchObject({
      method: "replace",
      href: `/(tabs)/home/kids/${ID.child}/teams/${ID.navy}/events/${EV(7)}`,
    });
  });

  it("is not offered on an event that is not cancelled", async () => {
    const r = await open(EV(1), { family: [navyEvent(1, { id: EV(1) }), later] });
    expect(r.queryByTestId("event-title")).not.toBeNull();
    expect(r.queryByTestId("event-next")).toBeNull();
  });
});

describe("[030 A1] closing", () => {
  it.each(["event-sheet-header-close", "event-sheet-dim"])(
    "%s plays the exit and goes back one screen",
    async (id) => {
      const r = await open(EV(1));
      await userEvent.press(r.byTestId(id));
      await waitFor(() => expect(r.router.wentBack()).toBe(true));
    },
  );

  it("closes once however many times it is asked", async () => {
    const r = await open(EV(1));
    await userEvent.press(r.byTestId("event-sheet-header-close"));
    await userEvent.press(r.byTestId("event-sheet-dim"));
    await waitFor(() => expect(r.router.wentBack()).toBe(true));
    expect(r.router.calls.filter((c) => c.method === "back")).toHaveLength(1);
  });
});

describe("[030] the tab bar", () => {
  it("hides while the sheet is focused, and not when another screen (a room) is over it", async () => {
    const r = await open(EV(1));
    expect(textOf(r.view.getByTestId("bar-hidden", { includeHiddenElements: true }))).toBe("yes");
    await setScreenFocused(false);
    expect(textOf(r.view.getByTestId("bar-hidden", { includeHiddenElements: true }))).toBe("no");
    await setScreenFocused(true);
    expect(textOf(r.view.getByTestId("bar-hidden", { includeHiddenElements: true }))).toBe("yes");
  });
});

describe("[030] the origin survives the swap to the next event", () => {
  const family = () => [
    navyEvent(2, {
      id: EV(2),
      date: "2027-09-09",
      cancelled: { reason: "lightning", reasonText: null },
    }),
    navyEvent(7, { date: "2027-09-14", id: EV(7) }),
  ];

  it("opened from Activity, the sheet that replaces it is still closed back to Activity", async () => {
    consumeOrigin(ID.navy);
    markOpenedFromActivity(ID.navy);
    const r = await open(EV(2), { family: family() });
    await waitFor(() => expect(r.queryByTestId("event-next")).not.toBeNull());
    await userEvent.press(r.byTestId("event-next"));
    expect(consumeOrigin(ID.navy)).toBe("activity");
  });

  it("opened any other way, nothing is marked", async () => {
    consumeOrigin(ID.navy);
    const r = await open(EV(2), { family: family() });
    await waitFor(() => expect(r.queryByTestId("event-next")).not.toBeNull());
    await userEvent.press(r.byTestId("event-next"));
    expect(consumeOrigin(ID.navy)).toBeNull();
  });
});
