/**
 * T024 [US1] The room (`@/app/(tabs)/chat/[teamId]`, `RoomScreen` in the Chat stack).
 * US1-3 (empty room sentence), US1-4 (posts oldest at the top; day separators "Today", "Yesterday", "Saturday, Sep 4"; avatar with
 * initials, full name, tag "Head coach" / "Coach" / "Admin" / "Parent", time "4:12 PM"; links tappable; posts by the same sender
 * under 5 minutes apart with nothing between grouped under one name line; the room opens at the first unread post under the "3 new" divider (019; "New messages" before),
 * else at the bottom, with no keyboard), US1-6 and SC-002 (a post by someone else appears while the room is open: the fake socket's
 * `changed` makes the app fetch `/changes`; with no live socket a 5 s refetch covers it), FR-015 (the read mark is sent), FR-023
 * (the tag is the place when posted; no child's name), FR-026, FR-031 (post a11y label "Luis Ortega, Head coach, 4:12 PM: <text>",
 * the room passes expectAccessible at the largest text), "Navigation and focus contract" (lost access: the sentence and back to the
 * Chat root).
 * Ids (T021): chat-room-title, chat-posts, chat-room-empty, chat-day-<date>, chat-new-divider, chat-post-<id>, chat-avatar-/-sender-/
 * -tag-/-time-/-edited-/-text-/-removed-/-link-<id>, chat-composer, chat-new-below.
 * Grouping (`groupPosts`, domain): 4:59 apart groups, 5:00 does not; a post between breaks the group.
 */
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { light } from "@sm/theme";
import { act, fireEvent, userEvent } from "@testing-library/react-native";
import { Linking, StyleSheet } from "react-native";
import Room from "@/app/(tabs)/chat/[teamId]";
import type { FakeApi } from "../_helpers";
import { itIsAccessibleLargest, newApi, textOf } from "../_support";
import {
  CH,
  chatPost,
  cursorR,
  cursorS,
  idsInOrder,
  navyChat,
  PEOPLE,
  PID,
  roomHeader,
  TODAY,
} from "../fake-api/chat";
import { installFakeSocket } from "../fake-socket";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

const post = chatPost;
const open = (api: FakeApi, params: Record<string, string> = {}, extra = {}) =>
  renderApp(<Room />, { api, params: { teamId: CH.navy, ...params }, ...extra });
const world = (posts: ReturnType<typeof chatPost>[], header = {}) =>
  navyChat(newApi({ me: aliceMe }), posts, { header });
const ids = (r: Awaited<ReturnType<typeof open>>) =>
  idsInOrder(r, /^chat-(day-|post-|new-divider)/);

describe("[US1-4] posts, oldest at the top, with day separators", () => {
  const posts = [
    post({ n: 1, date: "2027-09-04", time: "09:30", text: "Saturday scrimmage is on" }),
    post({ n: 2, date: "2027-09-05", time: "18:00", sender: PEOPLE.kendra, text: "Bring water" }),
    post({ n: 3, date: TODAY, time: "16:12", text: "Thursday's practice moves to Field 4" }),
  ];

  it("lists posts oldest first, each day under its separator: 'Saturday, Sep 4', 'Yesterday', 'Today'", async () => {
    const r = await open(world(posts));
    expect(ids(r)).toEqual([
      "chat-day-2027-09-04",
      `chat-post-${PID(1)}`,
      "chat-day-2027-09-05",
      `chat-post-${PID(2)}`,
      "chat-day-2027-09-06",
      `chat-post-${PID(3)}`,
    ]);
    expect(textOf(r.byTestId("chat-day-2027-09-04"))).toBe("Saturday, Sep 4");
    expect(textOf(r.byTestId("chat-day-2027-09-05"))).toBe("Yesterday");
    expect(textOf(r.byTestId("chat-day-2027-09-06"))).toBe("Today");
    expect(r.byTestId("chat-day-2027-09-06").props.accessibilityRole).toBe("header");
  });

  it("each post shows initials, the full name, its tag and the org-local time", async () => {
    const r = await open(world(posts));
    expect(textOf(r.byTestId(`chat-avatar-${PID(3)}`))).toBe("LO");
    expect(textOf(r.byTestId(`chat-sender-${PID(3)}`))).toBe("Luis Ortega");
    expect(textOf(r.byTestId(`chat-tag-${PID(3)}`))).toBe("Head coach");
    expect(textOf(r.byTestId(`chat-time-${PID(3)}`))).toBe("4:12 PM");
    expect(textOf(r.byTestId(`chat-text-${PID(3)}`))).toBe("Thursday's practice moves to Field 4");
    expect(textOf(r.byTestId(`chat-time-${PID(1)}`))).toBe("9:30 AM");
    expect(textOf(r.byTestId(`chat-time-${PID(2)}`))).toBe("6:00 PM");
  });

  it("[FR-023] the tag is the sender's place: Head coach, Coach, Admin, and 'Parent' for a family member (tag null)", async () => {
    const mixed = [
      post({ n: 1, sender: PEOPLE.luis }),
      post({ n: 2, sender: PEOPLE.kendra, time: "17:00" }),
      post({ n: 3, sender: PEOPLE.dana, time: "17:10" }),
      post({ n: 4, sender: PEOPLE.rob, time: "17:20" }),
    ];
    const r = await open(world(mixed));
    expect([1, 2, 3, 4].map((n) => textOf(r.byTestId(`chat-tag-${PID(n)}`)))).toEqual([
      "Head coach",
      "Coach",
      "Admin",
      "Parent",
    ]);
    // FR-023, FR-026: no child's name in a tag or anywhere in the room's chrome.
    expect(textOf(r.view.container)).not.toMatch(/Leo|Ella|Mia/);
  });

  it("[FR-031] a post's accessibility label reads 'Name, tag, time: text', with ', edited' when edited", async () => {
    const r = await open(
      world([
        post({ n: 1, time: "16:12", text: "See you Thursday" }),
        post({ n: 2, time: "16:30", edited: true, text: "Field 4", sender: PEOPLE.kendra }),
      ]),
    );
    expect(r.byTestId(`chat-post-${PID(1)}`).props.accessibilityLabel).toBe(
      "Luis Ortega, Head coach, 4:12 PM: See you Thursday",
    );
    expect(r.byTestId(`chat-post-${PID(2)}`).props.accessibilityLabel).toBe(
      "Kendra Price, Coach, 4:30 PM: Field 4, edited",
    );
  });

  it("[US2] an edited post shows 'Edited' beside the time", async () => {
    const r = await open(world([post({ n: 1, edited: true })]));
    expect(textOf(r.byTestId(`chat-edited-${PID(1)}`))).toBe("Edited");
  });

  it("[D3a] a removed post shows 'Message removed' with the sender's name and time kept, and no text", async () => {
    const r = await open(world([post({ n: 1, removed: true, time: "16:12" })]));
    expect(textOf(r.byTestId(`chat-removed-${PID(1)}`))).toBe("Message removed");
    expect(textOf(r.byTestId(`chat-sender-${PID(1)}`))).toBe("Luis Ortega");
    expect(textOf(r.byTestId(`chat-time-${PID(1)}`))).toBe("4:12 PM");
    expect(r.queryByTestId(`chat-text-${PID(1)}`)).toBeNull();
    expect(r.byTestId(`chat-post-${PID(1)}`).props.accessibilityLabel).toBe(
      "Luis Ortega, Head coach, 4:12 PM: Message removed",
    );
  });

  it("[US1-4] a link in a post is tappable and opens in the phone's browser", async () => {
    const open_ = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    const r = await open(
      world([post({ n: 1, text: "Map: https://maps.example.test/field4 thanks" })]),
    );
    // 023 review: underlined, so colour is not its only cue (the accent is the ink).
    expect(StyleSheet.flatten(r.byTestId(`chat-link-${PID(1)}`).props.style)).toMatchObject({
      textDecorationLine: "underline",
    });
    await userEvent.press(r.byTestId(`chat-link-${PID(1)}`));
    expect(open_).toHaveBeenCalledWith("https://maps.example.test/field4");
    open_.mockRestore();
  });

  it("[US3-2] a mention is highlighted; a mention of someone who left the room is plain text", async () => {
    const mentions = [
      {
        adultId: PEOPLE.kendra.adultId,
        name: "Kendra Price",
        snapshot: "Kendra Price",
        inRoom: true,
      },
      { adultId: PEOPLE.rob.adultId, name: "Rob Brooks", snapshot: "Rob Brooks", inRoom: false },
    ];
    const r = await open(
      world([post({ n: 1, text: "@Kendra Price and @Rob Brooks please confirm", mentions })]),
    );
    expect(r.queryByTestId(`chat-mention-${PID(1)}-${PEOPLE.kendra.adultId}`)).not.toBeNull();
    // 023 review: drawn in the label's face, so colour is not its only cue.
    const t = light;
    expect(
      StyleSheet.flatten(r.byTestId(`chat-mention-${PID(1)}-${PEOPLE.kendra.adultId}`).props.style),
    ).toMatchObject({ fontFamily: t.font.family[t.type.label.family] });
    expect(r.queryByTestId(`chat-mention-${PID(1)}-${PEOPLE.rob.adultId}`)).toBeNull();
    expect(textOf(r.byTestId(`chat-text-${PID(1)}`))).toBe(
      "@Kendra Price and @Rob Brooks please confirm",
    );
  });
});

describe("[US1-4] grouping under one name line (same sender, under 5 minutes, nothing between)", () => {
  // 16:00 L, 16:04 L (4 min: grouped), 16:09 L (5 min after the last: not), 16:10 K, 16:11 L (Kendra between: not).
  const posts = [
    post({ n: 1, time: "16:00" }),
    post({ n: 2, time: "16:04" }),
    post({ n: 3, time: "16:09" }),
    post({ n: 4, time: "16:10", sender: PEOPLE.kendra }),
    post({ n: 5, time: "16:11" }),
  ];
  it("shows the name, avatar and tag on the first of a group only; each post keeps its time", async () => {
    const r = await open(world(posts));
    const named = (n: number) => r.queryByTestId(`chat-sender-${PID(n)}`) !== null;
    expect([1, 2, 3, 4, 5].map(named)).toEqual([true, false, true, true, true]);
    expect([1, 2, 3, 4, 5].map((n) => r.queryByTestId(`chat-tag-${PID(n)}`) !== null)).toEqual([
      true,
      false,
      true,
      true,
      true,
    ]);
    expect([1, 2, 3, 4, 5].map((n) => r.queryByTestId(`chat-avatar-${PID(n)}`) !== null)).toEqual([
      true,
      false,
      true,
      true,
      true,
    ]);
    expect(textOf(r.byTestId(`chat-time-${PID(2)}`))).toBe("4:04 PM");
  });

  it("a day separator between two posts of one sender starts a new group", async () => {
    const r = await open(
      world([
        post({ n: 1, date: "2027-09-05", time: "23:58" }),
        post({ n: 2, date: "2027-09-06", time: "00:01" }),
      ]),
    );
    expect(r.queryByTestId(`chat-sender-${PID(2)}`)).not.toBeNull();
  });

  it("a grouped post still reads with its sender's name for a screen reader", async () => {
    const r = await open(world(posts));
    expect(String(r.byTestId(`chat-post-${PID(2)}`).props.accessibilityLabel)).toMatch(
      /^Luis Ortega, Head coach, 4:04 PM: /,
    );
  });
});

describe("[US1-3] an empty room", () => {
  it("says 'No messages yet. Say hello to the team.' above the composer", async () => {
    const r = await open(world([]));
    expect(textOf(r.byTestId("chat-room-empty"))).toBe("No messages yet. Say hello to the team.");
    expect(r.queryByTestId("chat-composer")).not.toBeNull();
    expect(r.queryByTestId("chat-new-divider")).toBeNull();
  });
});

describe("[US1-4] [T099] older pages and the newer window", () => {
  const eight = () =>
    [1, 2, 3, 4, 5, 6, 7, 8].map((n) => post({ n, sender: PEOPLE.kendra, text: `Post ${n}` }));
  const small = (posts = eight()) =>
    navyChat(newApi({ me: aliceMe }), posts, { init: { pageSize: 3 } });
  const postIds = (r: Awaited<ReturnType<typeof open>>) => idsInOrder(r, /^chat-post-/);
  const press = async (r: Awaited<ReturnType<typeof open>>, id: string) => {
    await userEvent.press(r.byTestId(id));
    await r.settle();
  };

  it("opens on the newest page with 'chat-older'; pressing it reads `before=` and puts the older posts above, in order, until none are left", async () => {
    const api = small();
    const r = await open(api);
    expect(postIds(r)).toEqual([6, 7, 8].map((n) => `chat-post-${PID(n)}`));
    await press(r, "chat-older");
    expect(api.callsTo("GET", /\/posts\?.*before=/)).toHaveLength(1);
    expect(postIds(r)).toEqual([3, 4, 5, 6, 7, 8].map((n) => `chat-post-${PID(n)}`));
    await press(r, "chat-older");
    expect(api.callsTo("GET", /\/posts\?.*before=/)).toHaveLength(2);
    expect(postIds(r)).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => `chat-post-${PID(n)}`));
    expect(r.queryByTestId("chat-older")).toBeNull();
  });

  it("a window around a post shows 'New messages ↓'; pressing it reads `after=` and appends the next page", async () => {
    const api = small();
    const r = await open(api, { at: PID(2) });
    expect(postIds(r)).toEqual([1, 2, 3].map((n) => `chat-post-${PID(n)}`));
    await press(r, "chat-new-below");
    expect(api.callsTo("GET", /\/posts\?.*after=/)).toHaveLength(1);
    expect(postIds(r)).toEqual([1, 2, 3, 4, 5, 6].map((n) => `chat-post-${PID(n)}`));
    expect(r.queryByTestId("chat-new-below")).not.toBeNull();
    await press(r, "chat-new-below");
    expect(postIds(r)).toHaveLength(8);
    expect(r.queryByTestId("chat-new-below")).toBeNull();
  });

  it("sending while the window isn't at the newest post jumps to the latest (`anchor=latest`)", async () => {
    const api = small();
    const r = await open(api, { at: PID(2) });
    await act(async () => {
      fireEvent.changeText(r.byTestId("chat-composer"), "On my way");
    });
    await press(r, "chat-send");
    expect(api.callsTo("GET", /\/posts\?.*anchor=latest/)).toHaveLength(1);
    const last = postIds(r).at(-1)?.replace("chat-post-", "");
    expect(textOf(r.byTestId(`chat-text-${last}`))).toBe("On my way");
    expect(postIds(r)).not.toContain(`chat-post-${PID(1)}`);
    expect(r.queryByTestId("chat-new-below")).toBeNull();
  });

  it("[T112] posts that /changes returns out of order are shown by seq", async () => {
    const socket = installFakeSocket();
    const api = world([post({ n: 1 })]);
    const r = await open(api);
    await socket.connect(CH.navy);
    api.chat.append(CH.navy, post({ n: 2, sender: PEOPLE.kendra, text: "Second" }));
    api.chat.append(CH.navy, post({ n: 3, sender: PEOPLE.kendra, text: "Third" }));
    const room = api.chat.rooms[CH.navy];
    room?.entries.reverse(); // the page lists seq 3 before seq 2
    await socket.latest().receive({ t: "changed", teamId: CH.navy });
    await r.settle();
    expect(idsInOrder(r, /^chat-post-/)).toEqual([1, 2, 3].map((n) => `chat-post-${PID(n)}`));
  });
});

describe("[US1-4] where the room opens", () => {
  const posts = [1, 2, 3, 4, 5].map((n) => post({ n, text: `Post ${n}` }));

  it("at the first unread post, under a '3 new' divider (019 FR-004; was 'New messages'), with focus on that post and no keyboard", async () => {
    const api = world(posts, { firstUnread: cursorS(3) });
    const r = await open(api);
    const order = ids(r);
    const divider = order.indexOf("chat-new-divider");
    expect(divider).toBeGreaterThan(-1);
    expect(order[divider + 1]).toBe(`chat-post-${PID(3)}`);
    expect(textOf(r.byTestId("chat-new-divider"))).toBe("3 new");
    expect(r.focus.testID()).toBe(`chat-post-${PID(3)}`);
    expect(r.focus.keyboardRaised()).toBe(false);
  });

  it("at the newest post when nothing is unread, with focus on it, no divider and no keyboard", async () => {
    const r = await open(world(posts));
    expect(r.queryByTestId("chat-new-divider")).toBeNull();
    expect(r.focus.testID()).toBe(`chat-post-${PID(5)}`);
    expect(r.focus.keyboardRaised()).toBe(false);
  });

  it("[US1-8] opened from a push at a post (?at=<postId>): focus on that post", async () => {
    const r = await open(world(posts), { at: PID(2) });
    expect(r.focus.testID()).toBe(`chat-post-${PID(2)}`);
    expect(r.queryByTestId("chat-new-divider")).toBeNull();
  });

  it("the header shows the team name and opens room info (a button)", async () => {
    const r = await open(world(posts));
    expect(textOf(r.byTestId("chat-room-title"))).toBe("3rd–4th Navy");
    expect(r.byTestId("chat-room-title").props.accessibilityRole).toBe("button");
  });
});

describe("[FR-015] the read mark", () => {
  it("is sent through the newest post the adult has seen", async () => {
    const api = world(
      [1, 2, 3].map((n) => post({ n })),
      { firstUnread: cursorS(2) },
    );
    await open(api);
    expect(api.chat.readMarks).toEqual([{ teamId: CH.navy, through: cursorS(3) }]);
  });

  it("is not sent for a room with no posts", async () => {
    const api = world([]);
    await open(api);
    expect(api.chat.readMarks).toEqual([]);
  });

  it("is sent again, further on, after a new post arrives while the room is open", async () => {
    const socket = installFakeSocket();
    const api = world([post({ n: 1 })]);
    const r = await open(api);
    const viewer = await socket.connect(CH.navy);
    expect(viewer).toMatch(/^[0-9a-f-]{36}$/);
    api.chat.append(CH.navy, post({ n: 2, sender: PEOPLE.kendra }));
    await socket.latest().receive({ t: "changed", teamId: CH.navy });
    await r.settle();
    expect(api.chat.readMarks.at(-1)).toEqual({ teamId: CH.navy, through: cursorS(2) });
  });
});

describe("[US1-6] [SC-002] a post by someone else appears without leaving the room", () => {
  it("the socket says 'changed'; the app fetches /changes since the page's cursor and appends the post", async () => {
    const socket = installFakeSocket();
    const api = world([post({ n: 1, text: "First" })]);
    const r = await open(api);
    const viewer = await socket.connect(CH.navy);
    expect(socket.latest().url).toMatch(/\/v1\/chat\/live$/);
    expect(socket.latest().options?.headers?.Authorization).toMatch(/^Bearer /);
    expect(
      socket
        .latest()
        .sent()
        .find((m) => m.t === "watch"),
    ).toEqual({ t: "watch", teamId: CH.navy, viewerId: viewer });
    api.chat.append(CH.navy, post({ n: 2, sender: PEOPLE.kendra, text: "Running late" }));
    await socket.latest().receive({ t: "changed", teamId: CH.navy });
    await r.settle();
    expect(textOf(r.byTestId(`chat-text-${PID(2)}`))).toBe("Running late");
    const calls = api.callsTo("GET", `/v1/chat/rooms/${CH.navy}/changes`);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls[0]?.path).toContain(`since=${cursorR(1)}`);
    expect(calls[0]?.path).toContain(`viewer=${viewer}`);
  });

  it("a 'changed' for another room is ignored", async () => {
    const socket = installFakeSocket();
    const api = world([post({ n: 1 })]);
    const r = await open(api);
    await socket.connect(CH.navy);
    await r.settle(); // opening the room and starting to watch each catch up once (034)
    const before = api.callsTo("GET", `/v1/chat/rooms/${CH.navy}/changes`).length;
    await socket.latest().receive({ t: "changed", teamId: CH.gold });
    await r.settle();
    expect(api.callsTo("GET", `/v1/chat/rooms/${CH.navy}/changes`)).toHaveLength(before);
  });

  it("an edit, a removal and a reaction by others replace the post by id (not appended)", async () => {
    const socket = installFakeSocket();
    const api = world([post({ n: 1, text: "Old" }), post({ n: 2, text: "Keep" })]);
    const r = await open(api);
    await socket.connect(CH.navy);
    api.chat.change(CH.navy, PID(1), { text: "New", edited: true, version: 2 });
    api.chat.change(CH.navy, PID(2), { removed: true, text: null });
    await socket.latest().receive({ t: "changed", teamId: CH.navy });
    await r.settle();
    expect(textOf(r.byTestId(`chat-text-${PID(1)}`))).toBe("New");
    expect(r.queryByTestId(`chat-edited-${PID(1)}`)).not.toBeNull();
    expect(textOf(r.byTestId(`chat-removed-${PID(2)}`))).toBe("Message removed");
    expect(idsInOrder(r, /^chat-post-/)).toEqual([`chat-post-${PID(1)}`, `chat-post-${PID(2)}`]);
  });

  it("a post sent by me is not shown twice when /changes returns it", async () => {
    const socket = installFakeSocket();
    const api = world([post({ n: 1 })]);
    const r = await open(api);
    await socket.connect(CH.navy);
    api.chat.append(CH.navy, post({ n: 2, sender: PEOPLE.tanya, text: "Mine" }));
    await socket.latest().receive({ t: "changed", teamId: CH.navy });
    await socket.latest().receive({ t: "changed", teamId: CH.navy });
    await r.settle();
    expect(idsInOrder(r, /^chat-post-/)).toEqual([`chat-post-${PID(1)}`, `chat-post-${PID(2)}`]);
  });
});

describe("[US1-6] with no live socket, a 5 s refetch covers it (contracts: CHAT_FALLBACK_REFETCH_MS)", () => {
  afterEach(() => {
    jest.useRealTimers();
  });
  const fake = () =>
    jest.useFakeTimers({
      advanceTimers: true,
      doNotFake: [
        "Date",
        "nextTick",
        "queueMicrotask",
        "performance",
        "hrtime",
        "setImmediate",
        "clearImmediate",
      ],
    });

  it("while the socket is not watching, /changes is read again every 5 seconds", async () => {
    fake();
    installFakeSocket(); // made by the app, never opened: not watching
    const api = world([post({ n: 1 })]);
    const r = await open(api);
    api.chat.append(CH.navy, post({ n: 2, sender: PEOPLE.kendra, text: "Late post" }));
    await act(async () => {
      jest.advanceTimersByTime(5_100);
    });
    await r.settle();
    expect(textOf(r.byTestId(`chat-text-${PID(2)}`))).toBe("Late post");
    expect(api.callsTo("GET", `/v1/chat/rooms/${CH.navy}/changes`).length).toBeGreaterThan(0);
  });

  it("while the socket is watching, there is no 5 s refetch", async () => {
    fake();
    const socket = installFakeSocket();
    const api = world([post({ n: 1 })]);
    const r = await open(api);
    await socket.connect(CH.navy);
    await r.settle(); // opening the room and starting to watch each catch up once (034)
    const before = api.callsTo("GET", `/v1/chat/rooms/${CH.navy}/changes`).length;
    await act(async () => {
      jest.advanceTimersByTime(12_000);
    });
    await r.settle();
    expect(api.callsTo("GET", `/v1/chat/rooms/${CH.navy}/changes`)).toHaveLength(before);
  });

  it("the socket closing with 4001 (token expired) goes back to the fallback", async () => {
    fake();
    const socket = installFakeSocket();
    const api = world([post({ n: 1 })]);
    const r = await open(api);
    await socket.connect(CH.navy);
    await socket.latest().serverClose(4001);
    api.chat.append(CH.navy, post({ n: 2, sender: PEOPLE.kendra, text: "After the drop" }));
    await act(async () => {
      jest.advanceTimersByTime(5_100);
    });
    await r.settle();
    expect(textOf(r.byTestId(`chat-text-${PID(2)}`))).toBe("After the drop");
  });
});

describe("[US5-3] lost access", () => {
  it("the room read answers 404: announces the sentence and goes to the Chat root", async () => {
    const api = newApi({ me: aliceMe }); // no chat state: every chat route answers 404
    const r = await open(api);
    expect(r.announcements).toContain("You're no longer in this team's chat.");
    expect(r.router.calls.filter((c) => c.method === "dismissTo").map((c) => c.href)).toEqual([
      "/(tabs)/chat",
    ]);
  });

  it("a socket 'denied' refetches the header; its 404 is the lost access", async () => {
    const socket = installFakeSocket();
    const api = world([post({ n: 1 })]);
    const r = await open(api);
    await socket.connect(CH.navy);
    api.chat.setAccess(CH.navy, "gone");
    await socket.latest().receive({ t: "denied", teamId: CH.navy });
    await r.settle();
    expect(r.announcements).toContain("You're no longer in this team's chat.");
    expect(r.router.calls.some((c) => c.method === "dismissTo" && c.href === "/(tabs)/chat")).toBe(
      true,
    );
  });
});

itIsAccessibleLargest("[FR-031] [SC-006]", "the room", ({ scheme, viewport, fontScale }) =>
  open(
    world(
      [
        post({ n: 1, text: "Thursday's practice moves to Field 4" }),
        post({
          n: 2,
          sender: PEOPLE.tanya,
          text: "Thanks Coach!",
          reactions: [{ emoji: "thumbs_up", count: 2, mine: true }],
        }),
        post({ n: 3, removed: true, sender: PEOPLE.rob }),
      ],
      roomHeader({ firstUnread: cursorS(2) }),
    ),
    {},
    { scheme, viewport, ...(fontScale ? { fontScale } : null) },
  ),
);
