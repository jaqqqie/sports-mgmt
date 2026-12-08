/**
 * T024 [US1] The composer (in `@/app/(tabs)/chat/[teamId]`).
 * US1-5 (up to 1,000 characters; a counter from 900, "87 left"; Send disabled for an empty post or over 1,000; text is plain and
 * leading and trailing blank lines are trimmed; the post appears at once as "Sending…", then with its time), US1-7 and FR-007 (no
 * connection: "Not sent. Tap to retry."; a retry sends the SAME `postId`, so it never posts twice, also when the first attempt did
 * commit and only the reply was lost), "Leaving controls" (what was typed is kept as a draft for that room on that phone, unsent;
 * drafts live in `@/features/chat/drafts`: `getDraft(adultId, teamId)`), contracts "SendChatPostRequest" (`postId`, `text`,
 * `quotePostId`, `mentionAdultIds`), research R22 (the text rule: `normalizeChatText`; length counted in code points).
 * Ids (T021): chat-composer, chat-send, chat-counter, chat-status-<postId>, chat-post-<postId>, chat-text-<postId>, chat-time-<postId>.
 */
import { beforeEach, describe, expect, it } from "@jest/globals";
import { fireEvent, userEvent } from "@testing-library/react-native";
import Room from "@/app/(tabs)/chat/[teamId]";
import { clearDrafts, getDraft, setDraft } from "@/features/chat/drafts";
import { itIsAccessibleLargest, newApi, textOf } from "../_support";
import { CH, chars, chatPost, isDisabled, navyChat } from "../fake-api/chat";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

const ME = aliceMe.authUserId;
beforeEach(clearDrafts);
const world = () => navyChat(newApi({ me: aliceMe }), [chatPost({ n: 1 })]);
const open = (api = world(), extra = {}) =>
  renderApp(<Room />, { api, params: { teamId: CH.navy }, ...extra });
type R = Awaited<ReturnType<typeof open>>;
const type = (r: R, text: string) => fireEvent.changeText(r.byTestId("chat-composer"), text);
const send = async (r: R) => {
  await userEvent.press(r.byTestId("chat-send"));
  await r.settle();
};
const sends = (api: ReturnType<typeof world>) =>
  api.chat.requests.filter((q) => q.path === `POST /v1/chat/rooms/${CH.navy}/posts`);
const body = (api: ReturnType<typeof world>, i = 0) =>
  sends(api)[i]?.body as {
    postId: string;
    text: string;
    quotePostId: string | null;
    mentionAdultIds: string[];
  };
const pendingId = (r: R) =>
  String(r.view.getAllByTestId(/^chat-status-/)[0]?.props.testID).replace("chat-status-", "");

describe("[US1-5] the counter and Send", () => {
  it("no counter below 900 characters", async () => {
    const r = await open();
    await type(r, chars(899));
    expect(r.queryByTestId("chat-counter")).toBeNull();
  });

  it("from 900 the counter says how many are left: 900 -> '100 left', 913 -> '87 left', 1000 -> '0 left'", async () => {
    const r = await open();
    await type(r, chars(900));
    expect(textOf(r.byTestId("chat-counter"))).toBe("100 left");
    await type(r, chars(913));
    expect(textOf(r.byTestId("chat-counter"))).toBe("87 left");
    await type(r, chars(1000));
    expect(textOf(r.byTestId("chat-counter"))).toBe("0 left");
  });

  it("Send is disabled for an empty post and for one that is only blank lines and spaces", async () => {
    const r = await open();
    expect(isDisabled(r.byTestId("chat-send"))).toBe(true);
    await type(r, "  \n \n\t ");
    expect(isDisabled(r.byTestId("chat-send"))).toBe(true);
    await type(r, "Hi");
    expect(isDisabled(r.byTestId("chat-send"))).toBe(false);
  });

  it("Send is enabled at exactly 1,000 characters and disabled at 1,001", async () => {
    const r = await open();
    await type(r, chars(1000));
    expect(isDisabled(r.byTestId("chat-send"))).toBe(false);
    await type(r, chars(1001));
    expect(isDisabled(r.byTestId("chat-send"))).toBe(true);
    // user, 2026-12-07 (T121): past the limit the counter says so in words, not a count
    expect(textOf(r.byTestId("chat-counter"))).toBe("Too many characters");
  });

  it("[R22] characters are counted as Postgres counts them (code points): 1,000 emoji is allowed, 1,001 is not", async () => {
    const r = await open();
    await type(r, chars(1000, "😀")); // 2,000 UTF-16 units, 1,000 characters
    expect(isDisabled(r.byTestId("chat-send"))).toBe(false);
    expect(textOf(r.byTestId("chat-counter"))).toBe("0 left");
    await type(r, chars(1001, "😀"));
    expect(isDisabled(r.byTestId("chat-send"))).toBe(true);
  });

  it("the field is labelled 'Message' and Send says 'Send' to a screen reader", async () => {
    const r = await open();
    expect(r.byTestId("chat-composer").props.placeholder).toBe("Message");
    expect(
      r.byTestId("chat-send").props.accessibilityLabel ?? textOf(r.byTestId("chat-send")),
    ).toBe("Send");
  });
});

describe("[US1-5] sending", () => {
  it("sends { postId, text, quotePostId: null, mentionAdultIds: [] } with a fresh uuid, and the post appears with its time", async () => {
    const api = world();
    const r = await open(api);
    await type(r, "Do they need cleats?");
    await send(r);
    expect(sends(api)).toHaveLength(1);
    expect(body(api)).toEqual({
      postId: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      ),
      text: "Do they need cleats?",
      quotePostId: null,
      mentionAdultIds: [],
    });
    const id = body(api).postId;
    expect(textOf(r.byTestId(`chat-text-${id}`))).toBe("Do they need cleats?");
    expect(r.queryByTestId(`chat-time-${id}`)).not.toBeNull();
    expect(r.queryByTestId(`chat-status-${id}`)).toBeNull();
    // the composer is empty again and the draft is gone
    expect(r.byTestId("chat-composer").props.value ?? "").toBe("");
    expect(getDraft(ME, CH.navy)).toBe("");
  });

  it("leading and trailing blank lines are trimmed; inner blank lines and indentation are kept (R22)", async () => {
    const api = world();
    const r = await open(api);
    await type(r, "\n\n  \nLine one\n\n  Line three\n \n");
    await send(r);
    expect(body(api).text).toBe("Line one\n\n  Line three");
  });

  it("the new post is at the bottom at once as 'Sending…' while the request is in flight, then with its time", async () => {
    const api = world();
    let release: () => void = () => {};
    api.chat.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const r = await open(api);
    await type(r, "On my way");
    await userEvent.press(r.byTestId("chat-send"));
    const id = pendingId(r);
    expect(textOf(r.byTestId(`chat-status-${id}`))).toBe("Sending…");
    expect(textOf(r.byTestId(`chat-text-${id}`))).toBe("On my way");
    expect(r.queryByTestId(`chat-time-${id}`)).toBeNull();
    // a second tap while sending does not send a second post
    expect(isDisabled(r.byTestId("chat-send"))).toBe(true);
    release();
    await r.settle();
    expect(r.queryByTestId(`chat-status-${id}`)).toBeNull();
    expect(r.queryByTestId(`chat-time-${id}`)).not.toBeNull();
    expect(sends(api)).toHaveLength(1);
  });

  it("[US1-5] after sending, the room is marked read through the new post (my own post is not unread)", async () => {
    const api = world();
    const r = await open(api);
    await type(r, "Hi");
    await send(r);
    expect(api.chat.readMarks.length).toBeGreaterThan(0);
  });
});

describe("[US1-7] [FR-007] no connection: Not sent, and a retry never posts twice", () => {
  it("a failed send stays at the bottom with 'Not sent. Tap to retry.'; tapping it sends the same postId", async () => {
    const api = world();
    const r = await open(api);
    api.chat.fail("POST", `/v1/chat/rooms/${CH.navy}/posts`, { status: 0, code: "network" });
    await type(r, "Carpool from Fair Oaks?");
    await send(r);
    const id = pendingId(r);
    expect(textOf(r.byTestId(`chat-status-${id}`))).toBe("Not sent. Tap to retry.");
    expect(r.byTestId(`chat-status-${id}`).props.accessibilityRole).toBe("button");
    await userEvent.press(r.byTestId(`chat-status-${id}`));
    await r.settle();
    expect(sends(api).map((q) => (q.body as { postId: string }).postId)).toEqual([id, id]);
    expect(r.queryByTestId(`chat-status-${id}`)).toBeNull();
    expect(r.view.queryAllByTestId(new RegExp(`^chat-post-${id}$`))).toHaveLength(1);
  });

  it("the first attempt committed and only the reply was lost: the retry is a replay, and the room holds one post", async () => {
    const api = world();
    const r = await open(api);
    api.chat.dropReplies = 1;
    await type(r, "Is it on?");
    await send(r);
    const id = pendingId(r);
    expect(textOf(r.byTestId(`chat-status-${id}`))).toBe("Not sent. Tap to retry.");
    await userEvent.press(r.byTestId(`chat-status-${id}`));
    await r.settle();
    expect(
      api.chat.rooms[CH.navy]?.entries.filter((e) => e.post.text === "Is it on?"),
    ).toHaveLength(1);
    expect(
      r.view.queryAllByTestId(/^chat-text-/).filter((n) => textOf(n) === "Is it on?"),
    ).toHaveLength(1);
    expect(r.queryByTestId(`chat-status-${id}`)).toBeNull();
  });

  it("a send that fails offline keeps what was typed visible in the pending post, not lost", async () => {
    const api = world();
    const r = await open(api);
    api.setOffline(true);
    await type(r, "Will be there at 5");
    await send(r);
    const id = pendingId(r);
    expect(textOf(r.byTestId(`chat-text-${id}`))).toBe("Will be there at 5");
  });
});

describe("[T094] a pending post's spoken label", () => {
  it("names the viewer, gives no time, and carries the text", async () => {
    const api = world();
    let release: () => void = () => {};
    api.chat.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const r = await open(api);
    await type(r, "On my way");
    await userEvent.press(r.byTestId("chat-send"));
    const id = pendingId(r);
    const label = String(r.byTestId(`chat-post-${id}`).props.accessibilityLabel);
    expect(label).toMatch(/: On my way$/);
    expect(label).not.toMatch(/\d:\d\d|00:00|AM|PM/);
    release();
    await r.settle();
  });
});

describe("[Leaving] the draft is kept, unsent, per room on this phone", () => {
  it("what was typed is the draft after leaving the room, and comes back on reopening", async () => {
    const api = world();
    const r = await open(api);
    await type(r, "Half a thought");
    await r.view.unmount();
    expect(getDraft(ME, CH.navy)).toBe("Half a thought");
    expect(sends(api)).toHaveLength(0);
    const again = await open(api);
    expect(again.byTestId("chat-composer").props.value).toBe("Half a thought");
  });

  it("a draft is per room: another room's composer starts empty", async () => {
    setDraft(ME, CH.gold, "For Gold");
    const r = await open();
    expect(r.byTestId("chat-composer").props.value ?? "").toBe("");
    expect(getDraft(ME, CH.gold)).toBe("For Gold");
  });

  it("clearing the composer clears the draft", async () => {
    const r = await open();
    await type(r, "x");
    await type(r, "");
    expect(getDraft(ME, CH.navy)).toBe("");
  });
});

itIsAccessibleLargest(
  "[FR-031] [SC-006]",
  "the composer near 1,000 characters",
  ({ scheme, viewport, fontScale }) => {
    setDraft(ME, CH.navy, chars(950));
    return open(world(), { scheme, viewport, ...(fontScale ? { fontScale } : null) });
  },
);
