/**
 * T026 [US2] Reactions (`ReactionChips`, `ReactorsSheet` in `@/app/(tabs)/chat/[teamId]`).
 * US2-3 and FR-012 (a chip under the post shows the emoji and count, highlighted when it includes the adult; tapping a chip adds or
 * takes back the adult's reaction; one of each emoji per adult per post, several different ones allowed; long-pressing a chip lists
 * who reacted by name and tag; reactions send no push and don't make a post unread), FR-031 (chip a11y label "Thumbs up, 3, including
 * you"; Heart, Laughing, Surprised, Sad, Praying hands), "Navigation and focus contract" (who-reacted sheet: focus on its heading;
 * Close returns focus to the post), contracts `PUT`/`DELETE /v1/chat/posts/{postId}/reactions/{emoji}` (the key, never the glyph),
 * `GET /v1/chat/posts/{postId}/reactions`.
 * Ids (T021): chat-reaction-<postId>-<emoji>, chat-reactors, chat-reactors-heading, chat-reactors-emoji-<emoji>,
 * chat-reactors-person-<adultId>, chat-reactors-close, chat-post-<id>.
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import Room from "@/app/(tabs)/chat/[teamId]";
import { itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { CH, type ChatApi, chatPost, navyChat, PEOPLE, PID } from "../fake-api/chat";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

const post = (reactions: Parameters<typeof chatPost>[0]["reactions"]) =>
  chatPost({ n: 1, text: "Practice at 5", reactions });
const world = (reactions: Parameters<typeof chatPost>[0]["reactions"] = []): ChatApi => {
  const api = navyChat(newApi({ me: aliceMe }), [post(reactions)]);
  const room = api.chat.rooms[CH.navy];
  if (room)
    room.reactors[PID(1)] = [
      {
        emoji: "thumbs_up",
        people: [PEOPLE.jen, PEOPLE.rob, PEOPLE.luis].map((p) => ({
          adultId: p.adultId,
          name: p.name,
          place: p.place,
          tag: p.tag,
        })),
      },
      {
        emoji: "heart",
        people: [PEOPLE.kendra].map((p) => ({
          adultId: p.adultId,
          name: p.name,
          place: p.place,
          tag: p.tag,
        })),
      },
    ];
  return api;
};
const open = (api = world(), extra = {}) =>
  renderApp(<Room />, { api, params: { teamId: CH.navy }, ...extra });
const chip = (r: Awaited<ReturnType<typeof open>>, emoji: string) =>
  r.byTestId(`chat-reaction-${PID(1)}-${emoji}`);
const selected = (el: { props: Record<string, unknown> }) =>
  (el.props.accessibilityState as { selected?: boolean } | undefined)?.selected ?? false;

describe("[US2-3] the chips", () => {
  it("show the emoji and count, in the display order, one chip per emoji that has a reaction", async () => {
    const r = await open(
      world([
        { emoji: "heart", count: 1, mine: false },
        { emoji: "thumbs_up", count: 3, mine: false },
        { emoji: "pray", count: 2, mine: false },
      ]),
    );
    expect(
      r.view.queryAllByTestId(new RegExp(`^chat-reaction-${PID(1)}-`)).map((n) => n.props.testID),
    ).toEqual([
      `chat-reaction-${PID(1)}-thumbs_up`,
      `chat-reaction-${PID(1)}-heart`,
      `chat-reaction-${PID(1)}-pray`,
    ]);
    expect(textOf(chip(r, "thumbs_up"))).toBe("👍 3");
    expect(textOf(chip(r, "heart"))).toBe("❤️ 1");
    expect(textOf(chip(r, "pray"))).toBe("🙏 2");
  });

  it("a post with no reactions has no chips", async () => {
    const r = await open(world([]));
    expect(r.view.queryAllByTestId(/^chat-reaction-/)).toHaveLength(0);
  });

  it("[FR-031] a chip is highlighted when it includes me, and reads 'Thumbs up, 3, including you'", async () => {
    const r = await open(
      world([
        { emoji: "thumbs_up", count: 3, mine: true },
        { emoji: "wow", count: 1, mine: false },
      ]),
    );
    expect(selected(chip(r, "thumbs_up"))).toBe(true);
    expect(selected(chip(r, "wow"))).toBe(false);
    expect(chip(r, "thumbs_up").props.accessibilityLabel).toBe("Thumbs up, 3, including you");
    expect(chip(r, "wow").props.accessibilityLabel).toBe("Surprised, 1");
  });

  it("[FR-031] the six a11y names: Thumbs up, Heart, Laughing, Surprised, Sad, Praying hands", async () => {
    const all = ["thumbs_up", "heart", "laugh", "wow", "sad", "pray"] as const;
    const r = await open(world(all.map((emoji) => ({ emoji, count: 1, mine: false }))));
    expect(all.map((e) => chip(r, e).props.accessibilityLabel)).toEqual([
      "Thumbs up, 1",
      "Heart, 1",
      "Laughing, 1",
      "Surprised, 1",
      "Sad, 1",
      "Praying hands, 1",
    ]);
  });
});

describe("[US2-3] [FR-012] tapping a chip adds or takes back my reaction", () => {
  it("not mine: PUT adds it (count + 1, highlighted); tapping again: DELETE takes it back", async () => {
    const api = world([{ emoji: "thumbs_up", count: 2, mine: false }]);
    const r = await open(api);
    await userEvent.press(chip(r, "thumbs_up"));
    await r.settle();
    expect(api.callsTo("PUT", `/v1/chat/posts/${PID(1)}/reactions/thumbs_up`)).toHaveLength(1);
    expect(textOf(chip(r, "thumbs_up"))).toBe("👍 3");
    expect(selected(chip(r, "thumbs_up"))).toBe(true);
    await userEvent.press(chip(r, "thumbs_up"));
    await r.settle();
    expect(api.callsTo("DELETE", `/v1/chat/posts/${PID(1)}/reactions/thumbs_up`)).toHaveLength(1);
    expect(textOf(chip(r, "thumbs_up"))).toBe("👍 2");
    expect(selected(chip(r, "thumbs_up"))).toBe(false);
  });

  it("taking back the only reaction removes the chip", async () => {
    const api = world([{ emoji: "heart", count: 1, mine: true }]);
    const r = await open(api);
    await userEvent.press(chip(r, "heart"));
    await r.settle();
    expect(r.queryByTestId(`chat-reaction-${PID(1)}-heart`)).toBeNull();
  });

  it("the path carries the key, never the glyph (contracts: `{emoji}` is a ChatEmoji key)", async () => {
    const api = world([{ emoji: "laugh", count: 1, mine: false }]);
    const r = await open(api);
    await userEvent.press(chip(r, "laugh"));
    await r.settle();
    expect(api.chat.requests.map((q) => q.path)).toContain(
      `PUT /v1/chat/posts/${PID(1)}/reactions/laugh`,
    );
    expect(JSON.stringify(api.chat.requests)).not.toMatch(/😂/);
  });

  it("several different emojis from one adult are allowed (each its own chip)", async () => {
    const api = world([{ emoji: "thumbs_up", count: 1, mine: true }]);
    const r = await open(api);
    await userEvent.longPress(r.byTestId(`chat-post-${PID(1)}`));
    await press(r, "chat-menu-react-heart");
    expect(selected(chip(r, "thumbs_up"))).toBe(true);
    expect(selected(chip(r, "heart"))).toBe(true);
  });

  it("[FR-012] a failed toggle puts the chip back as it was", async () => {
    const api = world([{ emoji: "thumbs_up", count: 2, mine: false }]);
    const r = await open(api);
    api.chat.fail("PUT", /reactions/, { status: 500, code: "internal" });
    await userEvent.press(chip(r, "thumbs_up"));
    await r.settle();
    expect(textOf(chip(r, "thumbs_up"))).toBe("👍 2");
    expect(selected(chip(r, "thumbs_up"))).toBe(false);
  });

  it("a reaction does not make the post unread or send anything but the reaction call", async () => {
    const api = world([{ emoji: "thumbs_up", count: 1, mine: false }]);
    const r = await open(api);
    await userEvent.press(chip(r, "thumbs_up"));
    await r.settle();
    expect(
      api.chat.requests.filter((q) => !q.path.includes("/reactions/")).map((q) => q.path),
    ).toEqual([]);
  });
});

describe("[US2-3] who reacted", () => {
  const openSheet = async (
    api = world([
      { emoji: "thumbs_up", count: 3, mine: false },
      { emoji: "heart", count: 1, mine: false },
    ]),
  ) => {
    const r = await open(api);
    await userEvent.longPress(chip(r, "thumbs_up"));
    await r.settle();
    return { r, api };
  };

  it("a long press on a chip opens the sheet with focus on its 'Reactions' heading, and reads GET .../reactions", async () => {
    const { r, api } = await openSheet();
    expect(api.callsTo("GET", `/v1/chat/posts/${PID(1)}/reactions`)).toHaveLength(1);
    expect(r.queryByTestId("chat-reactors")).not.toBeNull();
    expect(r.focus.testID()).toBe("chat-reactors-heading");
    expect(textOf(r.byTestId("chat-reactors-heading"))).toBe("Reactions");
    expect(r.byTestId("chat-reactors-heading").props.accessibilityRole).toBe("header");
  });

  it("lists each emoji with its count, then who gave it, by name and tag ('Parent' for a family member)", async () => {
    const { r } = await openSheet();
    expect(textOf(r.byTestId("chat-reactors-emoji-thumbs_up"))).toBe("👍 3");
    expect(textOf(r.byTestId("chat-reactors-emoji-heart"))).toBe("❤️ 1");
    expect(textOf(r.byTestId(`chat-reactors-person-${PEOPLE.jen.adultId}`))).toBe(
      "Jen Collins, Parent",
    );
    expect(textOf(r.byTestId(`chat-reactors-person-${PEOPLE.luis.adultId}`))).toBe(
      "Luis Ortega, Head coach",
    );
    expect(textOf(r.byTestId(`chat-reactors-person-${PEOPLE.kendra.adultId}`))).toBe(
      "Kendra Price, Coach",
    );
  });

  it("Close returns focus to the post and leaves the stack alone", async () => {
    const { r } = await openSheet();
    await press(r, "chat-reactors-close");
    expect(r.queryByTestId("chat-reactors")).toBeNull();
    expect(r.focus.testID()).toBe(`chat-post-${PID(1)}`);
    expect(r.router.calls).toEqual([]);
  });
});

itIsAccessibleLargest(
  "[FR-031] [SC-006]",
  "reactions and the who-reacted sheet",
  async ({ scheme, viewport, fontScale }) => {
    const r = await open(
      world([
        { emoji: "thumbs_up", count: 3, mine: true },
        { emoji: "heart", count: 1, mine: false },
      ]),
      {
        scheme,
        viewport,
        ...(fontScale ? { fontScale } : null),
      },
    );
    await userEvent.longPress(chip(r, "thumbs_up"));
    await r.settle();
    return r;
  },
);
