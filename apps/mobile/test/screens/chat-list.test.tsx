/**
 * T023 [US1] The Chat tab's root: the list of rooms (`@/app/(tabs)/chat/index`).
 * US1-2 (one row per room, most recent first as sent; team, season, "<sender>: <preview>" or "<sender>: Message removed", time label,
 * unread count, muted mark and grey count, "@" for an unread mention, an "Archived" section below the active rooms), US5-5
 * (archived rooms listed under "Archived"), contracts "Wording" (Chat list: heading `Chat`, empty sentence), "Navigation and focus
 * contract" (Chat root: focus on the "Chat" heading; Back restores the room row that was opened), R18 (a `needsCheck` row opens the
 * room like any other), US1-1 (refetch on focus), FR-031 (a11y, largest text), P116.
 * Time labels (domain `chatListTime`, contracts "Wording"): same day "4:12 PM"; the day before "Yesterday"; 2-6 days before the
 * weekday ("Sat"); older "Aug 28". `today` is the room's own (`ChatRoomRow.today`, 2027-09-06, a Monday).
 * Ids (T021): chat-heading, chat-list, chat-room-row-<teamId>, chat-row-time-/-unread-/-muted-/-mention-<teamId>,
 * chat-archived-heading, chat-empty, chat-error.
 */
import { describe, expect, it } from "@jest/globals";
import { fireEvent, userEvent } from "@testing-library/react-native";
import ChatIndex from "@/app/(tabs)/chat/index";
import { allText, itIsAccessibleLargest, newApi, textOf } from "../_support";
import { CH, chatOn, idsInOrder, roomRow, stamp, TODAY } from "../fake-api/chat";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

const GOLD = CH.gold;
const WIM = CH.wimberley;
const OLD = "e1000000-0000-4000-8000-000000000009";
const last = (date: string, time: string, over = {}) => ({
  senderName: "Luis Ortega",
  removed: false,
  preview: "Thursday's practice moves to Field 4",
  ...stamp(date, time),
  ...over,
});
const rows = {
  navy: roomRow({ unread: 3, lastPost: last(TODAY, "16:12") }),
  gold: roomRow({
    teamId: GOLD,
    teamName: "3rd–4th Gold",
    lastPost: last("2027-09-05", "09:00", { senderName: "Ray Dawson", preview: "Cleats please" }),
  }),
  sat: roomRow({
    teamId: WIM,
    teamName: "5th Red",
    lastPost: last("2027-09-04", "10:30", {
      senderName: "Kendra Price",
      preview: "Carpool from Fair Oaks?",
    }),
  }),
  aug: roomRow({
    teamId: "e1000000-0000-4000-8000-000000000004",
    teamName: "7th Blue",
    lastPost: last("2027-08-28", "08:00"),
  }),
};
const open = (
  list: { active: ReturnType<typeof roomRow>[]; archived: ReturnType<typeof roomRow>[] },
  extra = {},
) => {
  const api = chatOn(newApi({ me: aliceMe }), {
    badge: { showTab: true, unread: 0, mention: false },
    list,
  });
  return renderApp(<ChatIndex />, { api, ...extra });
};
const row = (r: Awaited<ReturnType<typeof open>>, teamId: string) =>
  r.byTestId(`chat-room-row-${teamId}`);

describe("[US1-2] the rows", () => {
  it("shows team, season and '<sender>: <preview>' for the newest post, in the order sent", async () => {
    const r = await open({ active: [rows.navy, rows.gold, rows.sat, rows.aug], archived: [] });
    expect(idsInOrder(r, /^chat-room-row-/)).toEqual([
      `chat-room-row-${CH.navy}`,
      `chat-room-row-${GOLD}`,
      `chat-room-row-${WIM}`,
      `chat-room-row-${rows.aug.teamId}`,
    ]);
    const navy = textOf(row(r, CH.navy));
    expect(navy).toContain("3rd–4th Navy");
    expect(navy).toContain("Fall 2027");
    expect(navy).toContain("Luis Ortega: Thursday's practice moves to Field 4");
    expect(textOf(row(r, GOLD))).toContain("Ray Dawson: Cleats please");
  });

  it("[US1-2] a removed newest post reads '<sender>: Message removed' and shows no text", async () => {
    const removed = roomRow({ lastPost: last(TODAY, "16:12", { removed: true, preview: null }) });
    const r = await open({ active: [removed], archived: [] });
    expect(textOf(row(r, CH.navy))).toContain("Luis Ortega: Message removed");
  });

  it("[US1-2] the time label: 4:12 PM today, Yesterday, the weekday within 6 days, a date beyond", async () => {
    const r = await open({ active: [rows.navy, rows.gold, rows.sat, rows.aug], archived: [] });
    expect(textOf(r.byTestId(`chat-row-time-${CH.navy}`))).toBe("4:12 PM");
    expect(textOf(r.byTestId(`chat-row-time-${GOLD}`))).toBe("Yesterday");
    expect(textOf(r.byTestId(`chat-row-time-${WIM}`))).toBe("Sat");
    expect(textOf(r.byTestId(`chat-row-time-${rows.aug.teamId}`))).toBe("Aug 28");
  });

  it("[US1-2] a room with no posts shows no preview and no time", async () => {
    const empty = roomRow({ lastPost: null });
    const r = await open({ active: [empty], archived: [] });
    expect(r.queryByTestId(`chat-row-time-${CH.navy}`)).toBeNull();
    expect(textOf(row(r, CH.navy))).not.toContain("Luis Ortega:");
  });

  it("[US1-2] the unread count shows as sent, 99+ at the cap, and is absent at 0", async () => {
    const cap = roomRow({ teamId: GOLD, teamName: "3rd–4th Gold", unread: 100 });
    const r = await open({ active: [rows.navy, cap, rows.sat], archived: [] });
    expect(textOf(r.byTestId(`chat-row-unread-${CH.navy}`))).toBe("3");
    expect(textOf(r.byTestId(`chat-row-unread-${GOLD}`))).toBe("99+");
    expect(r.queryByTestId(`chat-row-unread-${WIM}`)).toBeNull();
  });

  it("[US1-10] a muted room shows the muted mark and still shows its count (grey)", async () => {
    const muted = roomRow({ muted: true, unread: 5 });
    const r = await open({ active: [muted, rows.gold], archived: [] });
    expect(r.queryByTestId(`chat-row-muted-${CH.navy}`)).not.toBeNull();
    expect(textOf(r.byTestId(`chat-row-unread-${CH.navy}`))).toBe("5");
    expect(r.queryByTestId(`chat-row-muted-${GOLD}`)).toBeNull();
    expect(String(row(r, CH.navy).props.accessibilityLabel)).toContain("Muted");
  });

  it("[US1-2] an unread mention shows '@' on its row only", async () => {
    const at = roomRow({ mention: true, unread: 1 });
    const r = await open({ active: [at, rows.gold], archived: [] });
    expect(textOf(r.byTestId(`chat-row-mention-${CH.navy}`))).toBe("@");
    expect(r.queryByTestId(`chat-row-mention-${GOLD}`)).toBeNull();
  });

  it("[FR-023] no child's name is anywhere in the list", async () => {
    const r = await open({ active: [rows.navy, rows.gold], archived: [] });
    expect(allText(r)).not.toMatch(/Leo|Ella|Mia/);
  });
});

describe("[T104] the Chat root restores its scroll on Back", () => {
  it("the same list is still there after opening a room and coming back, never scrolled by the page, with focus on the row that opened it", async () => {
    const r = await open({ active: [rows.navy, rows.gold], archived: [] });
    const scrollNode = () => r.view.getByTestId("screen").children[0];
    const list = scrollNode();
    const heading = r.byTestId("chat-heading");
    fireEvent.scroll(list as never, {
      nativeEvent: {
        contentOffset: { y: 300 },
        contentSize: { height: 2000, width: 390 },
        layoutMeasurement: { height: 844, width: 390 },
      },
    });
    await userEvent.press(row(r, GOLD));
    await r.nav.refocus();
    expect(scrollNode()).toBe(list);
    expect(r.byTestId("chat-heading")).toBe(heading);
    expect(r.focus.testID()).toBe(`chat-room-row-${GOLD}`);
    expect(r.focus.history().filter((id) => id === "chat-heading")).toHaveLength(1);
  });
});

describe("[US5-5] the Archived section", () => {
  it("lists archived rooms below the active ones, under an 'Archived' heading", async () => {
    const old = roomRow({
      teamId: OLD,
      teamName: "3rd–4th Navy",
      seasonName: "Fall 2026",
      archived: true,
      lastPost: last("2026-11-02", "10:00"),
    });
    const r = await open({ active: [rows.navy, rows.gold], archived: [old] });
    expect(textOf(r.byTestId("chat-archived-heading"))).toBe("Archived");
    expect(r.byTestId("chat-archived-heading").props.accessibilityRole).toBe("header");
    expect(idsInOrder(r, /^chat-(room-row|archived-heading)/)).toEqual([
      `chat-room-row-${CH.navy}`,
      `chat-room-row-${GOLD}`,
      "chat-archived-heading",
      `chat-room-row-${OLD}`,
    ]);
    expect(textOf(row(r, OLD))).toContain("Fall 2026");
    expect(textOf(r.byTestId(`chat-row-time-${OLD}`))).toBe("Nov 2, 2026"); // another year, contracts "Wording"
  });

  it("no Archived heading when there are none", async () => {
    const r = await open({ active: [rows.navy], archived: [] });
    expect(r.queryByTestId("chat-archived-heading")).toBeNull();
  });
});

describe("[US1-1] an admin with no rooms", () => {
  it("shows the empty sentence, and the heading is still the focus", async () => {
    const r = await open({ active: [], archived: [] });
    expect(textOf(r.byTestId("chat-empty"))).toBe(
      "No chats yet. Open a team from the Admin tab to read its chat.",
    );
    expect(r.focus.testID()).toBe("chat-heading");
  });
});

describe("[nav] focus and returning", () => {
  it("opening focuses the 'Chat' heading, with the list at the top", async () => {
    const r = await open({ active: [rows.navy], archived: [] });
    expect(r.focus.testID()).toBe("chat-heading");
    expect(textOf(r.byTestId("chat-heading"))).toBe("Chat");
    expect(r.byTestId("chat-heading").props.accessibilityRole).toBe("header");
  });

  it("tapping a row pushes the room; coming back by Back focuses that row", async () => {
    const r = await open({ active: [rows.navy, rows.gold], archived: [] });
    await userEvent.press(row(r, GOLD));
    expect(r.router.lastHref()).toBe(`/(tabs)/chat/${GOLD}`);
    await r.nav.refocus();
    expect(r.focus.testID()).toBe(`chat-room-row-${GOLD}`);
  });

  it("[R18] a row that needs the second sign-in step is tapped like any other (the room explains)", async () => {
    const needs = roomRow({ needsCheck: true });
    const r = await open({ active: [needs], archived: [] });
    await userEvent.press(row(r, CH.navy));
    expect(r.router.lastHref()).toBe(`/(tabs)/chat/${CH.navy}`);
  });

  it("[US1-6] the list and the badge are read again when the tab is focused again", async () => {
    const api = chatOn(newApi({ me: aliceMe }), {
      badge: { showTab: true, unread: 0, mention: false },
      list: { active: [rows.navy], archived: [] },
    });
    const r = await renderApp(<ChatIndex />, { api });
    const before = api.callsTo("GET", "/v1/chat/rooms").length;
    api.chat.list = { active: [rows.navy, rows.gold], archived: [] };
    await r.nav.refocus();
    await r.settle();
    expect(api.callsTo("GET", "/v1/chat/rooms").length).toBeGreaterThan(before);
    expect(r.queryByTestId(`chat-room-row-${GOLD}`)).not.toBeNull();
    expect(api.callsTo("GET", "/v1/chat/badge").length).toBeGreaterThan(0);
  });

  it("a failed read shows chat-error, not an empty list", async () => {
    const api = chatOn(newApi({ me: aliceMe }), { list: { active: [rows.navy], archived: [] } });
    api.chat.fail("GET", "/v1/chat/rooms", { status: 500, code: "internal" }, 5);
    const r = await renderApp(<ChatIndex />, { api });
    expect(r.queryByTestId("chat-error")).not.toBeNull();
    expect(r.queryByTestId("chat-empty")).toBeNull();
  });
});

describe("[P116] without chat state", () => {
  it("every chat route answers 404 and the screen shows no rooms and no crash", async () => {
    const r = await renderApp(<ChatIndex />, { api: newApi({ me: aliceMe }) });
    expect(r.queryByTestId("chat-heading")).not.toBeNull();
    expect(r.view.queryAllByTestId(/^chat-room-row-/)).toHaveLength(0);
  });
});

itIsAccessibleLargest("[FR-031] [SC-006]", "the Chat list", ({ scheme, viewport, fontScale }) =>
  open(
    {
      active: [rows.navy, roomRow({ teamId: GOLD, muted: true, unread: 12, mention: true })],
      archived: [roomRow({ teamId: OLD, archived: true, seasonName: "Fall 2026" })],
    },
    { scheme, viewport, ...(fontScale ? { fontScale } : null) },
  ),
);
