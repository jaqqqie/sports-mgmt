/**
 * T029 [US4] The admin team page's Team chat row (`@/features/staff/TeamPage` via the admin route
 * `@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/index`).
 * US4-1 (a Team chat row shows the newest post's time and opens the room: "Last message 4:12 PM" / "Yesterday" / "No messages yet"),
 * contracts "ChatRoomHeader" path (the row reads `GET /v1/chat/rooms/{teamId}`; a 404 hides it; `lastPost` is labelled with
 * `chatListTime`), P116 (with no chat state the page renders exactly as before), "Navigation and focus contract" (Admin team page: from
 * the room, focus on the Team chat row), US5-5 (an archived team's page shows the row; the room is read-only).
 * Ids (T021): team-chat-row (and 006's team-page-heading).
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import AdminTeamPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/index";
import { textOf } from "../_support";
import { CH, type ChatApi, chatOn, type roomHeader, stamp, TODAY } from "../fake-api/chat";
import { rosterApi } from "../fake-api/rosters";
import { renderApp } from "../render";
import { ADMIN_TEAM, adminParams } from "../schedules-support";

const world = (header: Parameters<typeof roomHeader>[0] | null): ChatApi =>
  chatOn(rosterApi(), header === null ? {} : { rooms: { [CH.navy]: { header } } });
const open = (api: ChatApi) => renderApp(<AdminTeamPage />, { api, params: adminParams() });

describe("[US4-1] the row", () => {
  it("says 'Team chat' and 'Last message 4:12 PM' for a post today", async () => {
    const r = await open(world({ lastPost: stamp(TODAY, "16:12") }));
    const row = textOf(r.byTestId("team-chat-row"));
    expect(row).toContain("Team chat");
    expect(row).toContain("Last message 4:12 PM");
  });

  it("'Last message Yesterday' for a post the day before (the room's own today)", async () => {
    const r = await open(world({ lastPost: stamp("2027-09-05", "09:00") }));
    expect(textOf(r.byTestId("team-chat-row"))).toContain("Last message Yesterday");
  });

  it("'No messages yet' when the room is empty", async () => {
    const r = await open(world({ lastPost: null }));
    expect(textOf(r.byTestId("team-chat-row"))).toContain("No messages yet");
    expect(textOf(r.byTestId("team-chat-row"))).not.toContain("Last message");
  });

  it("reads this team's room header", async () => {
    const api = world({ lastPost: null });
    await open(api);
    expect(api.callsTo("GET", `/v1/chat/rooms/${CH.navy}`)).toHaveLength(1);
  });

  it("is a button that opens the admin room in the Admin stack", async () => {
    const r = await open(world({ lastPost: null }));
    expect(r.byTestId("team-chat-row").props.accessibilityRole).toBe("button");
    await userEvent.press(r.byTestId("team-chat-row"));
    expect(r.router.calls.map((c) => [c.method, c.href])).toEqual([["push", `${ADMIN_TEAM}/chat`]]);
  });

  it("[nav] coming back from the room by Back focuses the row", async () => {
    const r = await open(world({ lastPost: stamp(TODAY, "16:12") }));
    await userEvent.press(r.byTestId("team-chat-row"));
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("team-chat-row");
  });

  it("[US5-5] an archived team's page shows the row too (the room is read-only)", async () => {
    const r = await open(
      world({
        readOnly: true,
        team: { id: CH.navy, name: "3rd–4th Navy", archived: true },
        lastPost: stamp(TODAY, "16:12"),
      }),
    );
    expect(r.queryByTestId("team-chat-row")).not.toBeNull();
  });
});

describe("[P116] no chat state", () => {
  it("the room read answers 404: no row, and the page is the one it was (heading, no error)", async () => {
    const r = await open(world(null));
    expect(r.queryByTestId("team-chat-row")).toBeNull();
    expect(r.queryByTestId("team-page-heading")).not.toBeNull();
    expect(r.queryByTestId("team-page-error")).toBeNull();
  });

  it("a failed room read (500) hides the row without breaking the page", async () => {
    const api = world({ lastPost: null });
    api.chat.fail("GET", `/v1/chat/rooms/${CH.navy}`, { status: 500, code: "internal" }, 5);
    const r = await open(api);
    expect(r.queryByTestId("team-chat-row")).toBeNull();
    expect(r.queryByTestId("team-page-heading")).not.toBeNull();
  });
});
