/**
 * 019 (UI redo slice d): the team chat room's header, Reply/React under each post, the "N new" divider and the 2x text cap
 * (`@/app/(tabs)/chat/[teamId]`, `RoomScreen`).
 * US1 AS-1 (subtitle "Team chat · N people", N = coaches + admins who posted + family adults from the people read; "1 person";
 * "Team chat" while the people read hasn't answered or failed), AS-2 (bell `chat-room-mute`: shown only with `can.mute`, spoken
 * "Notifications on" / "Notifications muted", one tap mutes or unmutes and announces "Muted" / "Unmuted", Room info's switch agrees,
 * a failed call shows the room error and the bell keeps its state), AS-3 (Reply `chat-reply-<id>` and React `chat-react-<id>` per
 * `allowedActions`; none on a pending, removed or read-only post; Reply starts a reply and focuses the composer, React opens the menu),
 * AS-4 (divider "3 new", own posts not counted, "99+ new", spoken "<N> new messages", "New messages" when newer posts aren't loaded),
 * AS-5 (long press, swipe and accessibility actions unchanged: covered by chat-menu.test.tsx, re-run), US2 AS-1 (every text in the
 * room at 2x, the composer's field at 3x), FR-008 (expectAccessible light/dark/phone/iPad, normal and largest text).
 */
import { describe, expect, it } from "@jest/globals";
import { fireEvent, userEvent } from "@testing-library/react-native";
import Room from "@/app/(tabs)/chat/[teamId]";
import type { FakeApi } from "../_helpers";
import { itIsAccessibleLargest, newApi, textOf } from "../_support";
import {
  CH,
  chatOn,
  chatPost,
  cursorS,
  navyChat,
  navyPeople,
  PEOPLE,
  PID,
  quoteOf,
  roomHeader,
  roomRow,
} from "../fake-api/chat";
import { installFakeSocket } from "../fake-socket";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

const post = chatPost;
type R = Awaited<ReturnType<typeof renderApp>>;
const open = (api: FakeApi, params: Record<string, string> = {}, extra = {}) =>
  renderApp(<Room />, { api, params: { teamId: CH.navy, ...params }, ...extra });
const world = (
  posts: ReturnType<typeof chatPost>[],
  header = {},
  people = navyPeople(),
  pageSize = 50,
) =>
  chatOn(newApi({ me: aliceMe }), {
    badge: { showTab: true, unread: 0, mention: false },
    list: { active: [roomRow()], archived: [] },
    rooms: { [CH.navy]: { posts, header, people } },
    pageSize,
  });
const press = async (r: R, id: string) => {
  await userEvent.press(r.byTestId(id));
  await r.settle();
};
const has = (r: R, id: string) => r.queryByTestId(id) !== null;
const label = (r: R, id: string) => r.byTestId(id).props.accessibilityLabel;

describe("[US1 AS-1] the header: team name, 'Team chat · N people'", () => {
  it("the title is the team name only and opens Room info; the subtitle counts coaches, admins who posted and family adults", async () => {
    const people = { ...navyPeople(), admins: [PEOPLE.dana] }; // 2 coaches + 1 admin + 4 family adults
    const r = await open(world([post({ n: 1 })], {}, people));
    expect(textOf(r.byTestId("chat-room-title"))).toBe("3rd–4th Navy");
    expect(textOf(r.byTestId("chat-room-subtitle"))).toBe("Team chat · 7 people");
    await press(r, "chat-room-title");
    expect(has(r, "chat-info")).toBe(true);
  });

  it("one person: 'Team chat · 1 person'", async () => {
    const r = await open(world([], {}, { coaches: [PEOPLE.luis], admins: [], families: [] }));
    expect(textOf(r.byTestId("chat-room-subtitle"))).toBe("Team chat · 1 person");
  });

  it("the people read fails: just 'Team chat', and no error box for it", async () => {
    const api = world([post({ n: 1 })]);
    api.chat.fail("GET", /\/people$/, { status: 403, code: "forbidden" }, 5);
    const r = await open(api);
    expect(textOf(r.byTestId("chat-room-subtitle"))).toBe("Team chat");
    expect(has(r, "chat-room-error")).toBe(false);
  });
});

describe("[US1 AS-2] [FR-002] the bell mutes the room in one tap", () => {
  it("shows 'Notifications on'; a tap mutes (PUT …/mute), announces 'Muted', and Room info's switch agrees; a second tap unmutes", async () => {
    const api = world([post({ n: 1 })]);
    const r = await open(api);
    expect(label(r, "chat-room-mute")).toBe("Notifications on");
    expect(r.byTestId("chat-room-mute").props.accessibilityRole).toBe("button");
    await press(r, "chat-room-mute");
    expect(api.chat.mutes).toEqual([{ teamId: CH.navy, muted: true }]);
    expect(r.announcements).toContain("Muted");
    expect(label(r, "chat-room-mute")).toBe("Notifications muted");
    await press(r, "chat-room-title");
    const sw = r.byTestId("chat-info-mute");
    expect(sw.props.accessibilityState?.checked ?? sw.props.value).toBeTruthy();
    await press(r, "chat-info-close");
    await press(r, "chat-room-mute");
    expect(api.chat.mutes.at(-1)).toEqual({ teamId: CH.navy, muted: false });
    expect(r.announcements).toContain("Unmuted");
    expect(label(r, "chat-room-mute")).toBe("Notifications on");
  });

  it("a muted room opens with 'Notifications muted'", async () => {
    const r = await open(world([post({ n: 1 })], { muted: true }));
    expect(label(r, "chat-room-mute")).toBe("Notifications muted");
  });

  it("no bell when the adult can't mute (an admin reading as moderator)", async () => {
    const r = await open(
      world([post({ n: 1 })], {
        access: "moderator",
        can: { post: true, moderate: true, mute: false },
      }),
    );
    expect(has(r, "chat-room-mute")).toBe(false);
  });

  it("a failed mute shows the room's error and the bell keeps its state", async () => {
    const api = world([post({ n: 1 })]);
    api.chat.fail("PUT", /\/mute$/, { status: 500, code: "internal" });
    const r = await open(api);
    await press(r, "chat-room-mute");
    expect(textOf(r.byTestId("chat-room-error"))).toBe("Something went wrong. Try again.");
    expect(label(r, "chat-room-mute")).toBe("Notifications on");
    expect(r.announcements).not.toContain("Muted");
  });
});

describe("[US1 AS-3] [FR-003] Reply and React under a post", () => {
  it("a coach's post, read by a parent: 'Reply' and 'React', spoken 'Reply to Luis Ortega' and 'React to Luis Ortega's message'", async () => {
    const r = await open(world([post({ n: 1 })]));
    expect(textOf(r.byTestId(`chat-reply-${PID(1)}`))).toBe("Reply");
    expect(textOf(r.byTestId(`chat-react-${PID(1)}`))).toBe("React");
    expect(label(r, `chat-reply-${PID(1)}`)).toBe("Reply to Luis Ortega");
    expect(label(r, `chat-react-${PID(1)}`)).toBe("React to Luis Ortega's message");
  });

  it("Reply starts 'Replying to <name>' and moves focus to the composer", async () => {
    const r = await open(world([post({ n: 1 })]));
    await press(r, `chat-reply-${PID(1)}`);
    expect(textOf(r.byTestId("chat-reply-bar"))).toContain("Replying to Luis Ortega");
    expect(r.focus.testID()).toBe("chat-composer");
  });

  it("React opens the menu with the six reactions at its top; closing it returns focus to the post", async () => {
    const r = await open(world([post({ n: 1 })]));
    await press(r, `chat-react-${PID(1)}`);
    expect(has(r, "chat-menu")).toBe(true);
    expect(r.view.queryAllByTestId(/^chat-menu-react-/)).toHaveLength(6);
    await press(r, "chat-menu-close");
    expect(r.focus.testID()).toBe(`chat-post-${PID(1)}`);
  });

  it("none on a removed post", async () => {
    const r = await open(world([post({ n: 1, removed: true }), post({ n: 2 })]));
    expect(has(r, `chat-reply-${PID(1)}`)).toBe(false);
    expect(has(r, `chat-react-${PID(1)}`)).toBe(false);
    expect(has(r, `chat-reply-${PID(2)}`)).toBe(true);
  });

  it("none in a read-only (archived) room", async () => {
    const r = await open(
      world([post({ n: 1 })], {
        readOnly: true,
        can: { post: false, moderate: false, mute: true },
      }),
    );
    expect(has(r, `chat-reply-${PID(1)}`)).toBe(false);
    expect(has(r, `chat-react-${PID(1)}`)).toBe(false);
  });

  it("only React when the post can't be replied to (the adult can't post); only Reply when it can't be reacted to", async () => {
    const r = await open(
      world([post({ n: 1 }), post({ n: 2, can: { react: false } })], {
        can: { post: false, moderate: false, mute: true },
      }),
    );
    expect(has(r, `chat-reply-${PID(1)}`)).toBe(false);
    expect(has(r, `chat-react-${PID(1)}`)).toBe(true);
    expect(has(r, `chat-reply-${PID(2)}`)).toBe(false);
    expect(has(r, `chat-react-${PID(2)}`)).toBe(false);
  });

  it("none on a post still being sent", async () => {
    const api = world([post({ n: 1 })]);
    let release = () => {};
    api.chat.hold = new Promise<void>((res) => {
      release = res;
    });
    const r = await open(api);
    await fireEvent.changeText(r.byTestId("chat-composer"), "On my way");
    await userEvent.press(r.byTestId("chat-send"));
    const sending = r.view.queryAllByTestId(/^chat-status-/);
    expect(sending).toHaveLength(1);
    const id = String(sending[0]?.props.testID).replace("chat-status-", "");
    expect(has(r, `chat-reply-${id}`)).toBe(false);
    expect(has(r, `chat-react-${id}`)).toBe(false);
    release();
    await r.settle();
  });
});

describe("[US1 AS-4] [FR-004] the divider counts the new posts", () => {
  const five = (mine?: number) =>
    [1, 2, 3, 4, 5].map((n) => post({ n, ...(n === mine ? { sender: PEOPLE.tanya } : null) }));

  it("'3 new' above the first unread post, spoken '3 new messages'", async () => {
    const r = await open(world(five(), { firstUnread: cursorS(3) }));
    expect(textOf(r.byTestId("chat-new-divider"))).toBe("3 new");
    expect(label(r, "chat-new-divider")).toBe("3 new messages");
  });

  it("removed posts don't count (the server's unread count leaves them out): '2 new'", async () => {
    const posts = [1, 2, 3, 4, 5].map((n) => post({ n, removed: n === 4 }));
    const r = await open(world(posts, { firstUnread: cursorS(3) }));
    expect(textOf(r.byTestId("chat-new-divider"))).toBe("2 new");
  });

  it("one: '1 new', spoken '1 new message'", async () => {
    const r = await open(world(five(), { firstUnread: cursorS(5) }));
    expect(textOf(r.byTestId("chat-new-divider"))).toBe("1 new");
    expect(label(r, "chat-new-divider")).toBe("1 new message");
  });

  it("my own posts don't count: '2 new'", async () => {
    const r = await open(world(five(4), { firstUnread: cursorS(3) }));
    expect(textOf(r.byTestId("chat-new-divider"))).toBe("2 new");
  });

  it("above 99 (the wording's cap; a real first page holds at most 50, so today this falls back to 'New messages'): '99+ new'", async () => {
    const many = Array.from({ length: 105 }, (_, i) => post({ n: i + 1, time: "15:00" }));
    const r = await open(world(many, { firstUnread: cursorS(4) }, navyPeople(), 200));
    expect(textOf(r.byTestId("chat-new-divider"))).toBe("99+ new");
    expect(label(r, "chat-new-divider")).toBe("99+ new messages");
  });

  it("more unread than one page (the first page ends before the newest post): 'New messages', as before 019", async () => {
    const eight = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => post({ n }));
    const r = await open(world(eight, { firstUnread: cursorS(4) }, navyPeople(), 5));
    expect(has(r, "chat-new-below")).toBe(true);
    expect(textOf(r.byTestId("chat-new-divider"))).toBe("New messages");
  });
});

/** Every host `Text` under `node` (React Native's own, which carries `maxFontSizeMultiplier`). */
const texts = (node: { type: unknown; children: unknown[] }) => {
  const out: Array<{ props: Record<string, unknown> }> = [];
  const walk = (n: unknown) => {
    if (!n || typeof n !== "object") return;
    const t = n as { type: unknown; props: Record<string, unknown>; children: unknown[] };
    if (t.type === "Text") out.push(t);
    for (const c of t.children ?? []) walk(c);
  };
  walk(node);
  return out;
};

describe("[US2 AS-1] [FR-005] every text in the room stops at 2x; the composer's field keeps 3x", () => {
  it("header, day separators, divider, names, tags, times, quote, text, chips, Reply/React, the typing line", async () => {
    const socket = installFakeSocket();
    const first = post({ n: 1, text: "Thursday's practice moves to Field 4" });
    const api = world(
      [
        first,
        post({
          n: 2,
          sender: PEOPLE.kendra,
          text: "Got it",
          quote: quoteOf(first),
          edited: true,
          reactions: [{ emoji: "thumbs_up", count: 2, mine: false }],
        }),
      ],
      { firstUnread: cursorS(2) },
    );
    const r = await open(api, {}, { fontScale: 2 });
    await socket.connect(CH.navy);
    await socket.latest().receive({ t: "typing", teamId: CH.navy, adultId: PEOPLE.luis.adultId });
    await r.settle();
    expect(has(r, "chat-typing")).toBe(true);
    const all = texts(r.byTestId("chat-room"));
    const ids = all.map((t) => t.props.testID).filter(Boolean);
    for (const id of [
      "chat-room-subtitle",
      "chat-new-divider",
      `chat-sender-${PID(2)}`,
      `chat-tag-${PID(2)}`,
      `chat-time-${PID(2)}`,
      `chat-edited-${PID(2)}`,
      `chat-text-${PID(2)}`,
      "chat-typing",
    ])
      expect(ids).toContain(id);
    for (const t of all)
      expect([t.props.testID, t.props.maxFontSizeMultiplier]).toEqual([t.props.testID, 2]);
    expect(r.byTestId("chat-composer").props.maxFontSizeMultiplier).toBe(3);
  });

  it("the admin banner and the read-only bar too", async () => {
    const r = await open(
      world([post({ n: 1 })], {
        access: "moderator",
        readOnly: true,
        can: { post: false, moderate: true, mute: false },
      }),
    );
    expect(has(r, "chat-room-banner")).toBe(true);
    expect(has(r, "chat-readonly-bar")).toBe(true);
    for (const t of texts(r.byTestId("chat-room"))) expect(t.props.maxFontSizeMultiplier).toBe(2);
  });
});

itIsAccessibleLargest("[FR-008]", "the redone room", ({ scheme, viewport, fontScale }) =>
  open(
    navyChat(
      newApi({ me: aliceMe }),
      [
        post({ n: 1, text: "Thursday's practice moves to Field 4" }),
        post({
          n: 2,
          sender: PEOPLE.kendra,
          text: "Thanks Coach!",
          reactions: [{ emoji: "thumbs_up", count: 2, mine: true }],
        }),
        post({ n: 3, removed: true, sender: PEOPLE.rob }),
      ],
      { header: roomHeader({ firstUnread: cursorS(2) }) },
    ),
    {},
    { scheme, viewport, ...(fontScale ? { fontScale } : null) },
  ),
);
