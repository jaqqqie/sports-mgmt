/**
 * T025 [US1] Room info (`RoomInfoSheet`, an in-screen sheet opened from the room header's team name in
 * `@/app/(tabs)/chat/[teamId]`).
 * US1-9 and M2 (the team and season; "Coaches" by name and tag; "Admins" who have posted, by name; "Families: 9" as a count with no
 * names; the Mute switch), US1-10 and FR-018 (Mute is per adult per room, toggled here: `PUT /v1/chat/rooms/{teamId}/mute`), FR-024,
 * FR-026 and FR-023 (families are never listed, no child's name), "Navigation and focus contract" (opens with focus on the team-name
 * heading; Close returns focus to the room header's title; the sheet does not change the stack), contracts "Wording" (Room info:
 * switch `Mute`, hint "New messages won't notify you or count in the Chat badge, except when someone mentions you."), FR-031.
 * Ids (T021): chat-room-title, chat-info, chat-info-heading, chat-info-season, chat-info-coaches-heading, chat-info-coach-<adultId>,
 * chat-info-admins-heading, chat-info-admin-<adultId>, chat-info-families, chat-info-mute, chat-info-close.
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import Room from "@/app/(tabs)/chat/[teamId]";
import { itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { CH, chatOn, chatPost, navyPeople, PEOPLE, roomHeader, roomRow } from "../fake-api/chat";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

const HINT =
  "New messages won't notify you or count in the Chat badge, except when someone mentions you.";
const world = (header = {}, people = navyPeople()) =>
  chatOn(newApi({ me: aliceMe }), {
    badge: { showTab: true, unread: 0, mention: false },
    list: { active: [roomRow()], archived: [] },
    rooms: { [CH.navy]: { posts: [chatPost({ n: 1 })], header, people } },
  });
const open = async (api = world(), extra = {}) => {
  const r = await renderApp(<Room />, { api, params: { teamId: CH.navy }, ...extra });
  await press(r, "chat-room-title");
  return r;
};
const checked = (el: { props: Record<string, unknown> }) =>
  (el.props.accessibilityState as { checked?: boolean } | undefined)?.checked ?? el.props.value;

describe("[US1-9] what room info shows", () => {
  it("opens with focus on the team-name heading", async () => {
    const r = await open();
    expect(r.queryByTestId("chat-info")).not.toBeNull();
    expect(r.focus.testID()).toBe("chat-info-heading");
    expect(textOf(r.byTestId("chat-info-heading"))).toBe("3rd–4th Navy");
    expect(r.byTestId("chat-info-heading").props.accessibilityRole).toBe("header");
    expect(textOf(r.byTestId("chat-info-season"))).toBe("Fall 2027");
  });

  it("[M2] lists Coaches by name and tag, in the order sent (head first)", async () => {
    const r = await open();
    expect(textOf(r.byTestId("chat-info-coaches-heading"))).toBe("Coaches");
    expect(textOf(r.byTestId(`chat-info-coach-${PEOPLE.luis.adultId}`))).toBe(
      "Luis Ortega, Head coach",
    );
    expect(textOf(r.byTestId(`chat-info-coach-${PEOPLE.kendra.adultId}`))).toBe(
      "Kendra Price, Coach",
    );
  });

  it("[FR-003] lists Admins who have posted, by name", async () => {
    const people = { ...navyPeople(), admins: [PEOPLE.dana] };
    const r = await open(world({}, people));
    expect(textOf(r.byTestId("chat-info-admins-heading"))).toBe("Admins");
    expect(textOf(r.byTestId(`chat-info-admin-${PEOPLE.dana.adultId}`))).toBe("Dana Whitfield");
  });

  it("no Admins section when no admin has posted", async () => {
    const r = await open();
    expect(r.queryByTestId("chat-info-admins-heading")).toBeNull();
  });

  it("[M2] [FR-026] families are a count, never names: 'Families: 9' while the people read holds four named parents", async () => {
    const r = await open(world({ familyCount: 9 }));
    expect(textOf(r.byTestId("chat-info-families"))).toBe("Families: 9");
    const all = textOf(r.byTestId("chat-info"));
    for (const name of ["Tanya Brooks", "Rob Brooks", "Carlos Garza", "Jen Collins"])
      expect(all).not.toContain(name);
    expect(all).not.toMatch(/Leo|Ella|Mia/);
  });

  it("a room with no families says 'Families: 0'", async () => {
    const r = await open(world({ familyCount: 0 }));
    expect(textOf(r.byTestId("chat-info-families"))).toBe("Families: 0");
  });
});

describe("[US1-10] [FR-018] Mute", () => {
  it("the switch is off by default and carries the hint", async () => {
    const r = await open();
    const sw = r.byTestId("chat-info-mute");
    expect(checked(sw)).toBeFalsy();
    expect(`${sw.props.accessibilityLabel ?? ""} ${sw.props.accessibilityHint ?? ""}`).toContain(
      HINT,
    );
    expect(`${sw.props.accessibilityLabel ?? ""}`).toContain("Mute");
  });

  it("turning it on sends { muted: true } and the switch stays on; off sends { muted: false }", async () => {
    const api = world();
    const r = await open(api);
    await userEvent.press(r.byTestId("chat-info-mute"));
    await r.settle();
    expect(api.chat.mutes).toEqual([{ teamId: CH.navy, muted: true }]);
    expect(checked(r.byTestId("chat-info-mute"))).toBeTruthy();
    await userEvent.press(r.byTestId("chat-info-mute"));
    await r.settle();
    expect(api.chat.mutes).toEqual([
      { teamId: CH.navy, muted: true },
      { teamId: CH.navy, muted: false },
    ]);
    expect(checked(r.byTestId("chat-info-mute"))).toBeFalsy();
  });

  it("a room already muted on another phone opens with the switch on (kept across devices)", async () => {
    const r = await open(world({ muted: true }));
    expect(checked(r.byTestId("chat-info-mute"))).toBeTruthy();
  });

  it("a failed save puts the switch back (no silent wrong state)", async () => {
    const api = world();
    const r = await open(api);
    api.chat.fail("PUT", `/v1/chat/rooms/${CH.navy}/mute`, { status: 500, code: "internal" });
    await userEvent.press(r.byTestId("chat-info-mute"));
    await r.settle();
    expect(checked(r.byTestId("chat-info-mute"))).toBeFalsy();
  });

  it("[FR-003] no Mute switch when the read says the adult can't mute (an admin who has not posted)", async () => {
    const r = await open(
      world({ can: { post: true, moderate: true, mute: false }, access: "moderator" }),
    );
    expect(r.queryByTestId("chat-info-mute")).toBeNull();
  });
});

describe("[nav] the sheet", () => {
  it("Close returns focus to the room header's title and leaves the stack alone", async () => {
    const r = await open();
    await press(r, "chat-info-close");
    expect(r.queryByTestId("chat-info")).toBeNull();
    expect(r.focus.testID()).toBe("chat-room-title");
    expect(r.router.calls).toEqual([]);
  });
});

itIsAccessibleLargest("[FR-031] [SC-006]", "room info", ({ scheme, viewport, fontScale }) =>
  open(world({ ...roomHeader(), familyCount: 9 }, { ...navyPeople(), admins: [PEOPLE.dana] }), {
    scheme,
    viewport,
    ...(fontScale ? { fontScale } : null),
  }),
);
