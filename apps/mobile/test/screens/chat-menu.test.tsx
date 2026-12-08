/**
 * T026 [US2] The long-press menu, Reply and quotes (`PostMenuSheet`, `QuoteBlock` in `@/app/(tabs)/chat/[teamId]`).
 * US2-1 (long-press a post: the six reactions in a row, then Reply, Edit (own post, within 15 minutes of sending, by `editableUntil`),
 * Copy, Remove (own post; any post for the head coach and admins: `can.remove`), and Report (someone else's post: `can.report`);
 * the actions are also `accessibilityActions`), US2-2 (Reply: the composer shows the quoted post, sender and first line, with a x to
 * drop it; the sent post shows the quote above its text; tapping the quote jumps to the original, loading back to it when it is older
 * than what's loaded; a quote of a removed post says "Message removed"; a quote of an edited post shows its current text), US2-6
 * (an assistant or a guardian are offered no Remove or Edit on another adult's post), FR-031 (actions reachable without a long press),
 * "Navigation and focus contract" (menu: focus on the first reaction; Close returns focus to the post; no stack change).
 * The swipe-right gesture that also starts a reply is driven through the row's PanResponder handlers (T100); the native feel is e2e flow
 * `chat-012-us1-post-and-reply`.
 * Ids (T021): chat-post-<id>, chat-menu, chat-menu-react-<emoji>, chat-menu-reply/-edit/-copy/-remove/-report/-close, chat-reply-bar,
 * chat-reply-cancel, chat-composer, chat-send, chat-quote-<id>, chat-text-<id>, chat-reaction-<id>-<emoji>.
 */
import { describe, expect, it } from "@jest/globals";
import { act, fireEvent, userEvent } from "@testing-library/react-native";
import Room from "@/app/(tabs)/chat/[teamId]";
import { itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { CH, type ChatApi, chatPost, navyChat, PEOPLE, PID, quoteOf } from "../fake-api/chat";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

const EMOJIS = ["thumbs_up", "heart", "laugh", "wow", "sad", "pray"];
const luis = chatPost({
  n: 1,
  text: "Thursday's practice moves to Field 4\nField 3 is being reseeded",
  can: { report: true },
});
const mine = (over = {}) =>
  chatPost({
    n: 2,
    sender: PEOPLE.tanya,
    text: "Carpool from Fair Oaks",
    time: "16:05",
    editableUntil: new Date(Date.now() + 10 * 60_000).toISOString(),
    ...over,
  });
const world = (posts = [luis, mine()], header = {}, init = {}): ChatApi =>
  navyChat(newApi({ me: aliceMe }), posts, { header, init });
const open = (api = world(), extra = {}) =>
  renderApp(<Room />, { api, params: { teamId: CH.navy }, ...extra });
type R = Awaited<ReturnType<typeof open>>;
const longPress = async (r: R, n: number) => {
  await userEvent.longPress(r.byTestId(`chat-post-${PID(n)}`));
  await r.settle();
};
const has = (r: R, id: string) => r.queryByTestId(id) !== null;
async function doAction(r: R, n: number, label: string) {
  const el = r.byTestId(`chat-post-${PID(n)}`);
  const a = (el.props.accessibilityActions as Array<{ name: string; label: string }>).find(
    (x) => x.label === label,
  );
  if (!a) throw new Error(`no accessibility action "${label}"`);
  await fireEvent(el, "accessibilityAction", { nativeEvent: { actionName: a.name } });
  await r.settle();
}
/** Drives the row's PanResponder: a touch that starts at x = 10, y = 100 and moves by (dx, dy), then lifts. */
async function swipe(r: R, n: number | string, dx: number, dy = 0) {
  type Handlers = Record<string, ((e: unknown) => unknown) | undefined>;
  type Node = { props: Handlers; parent: Node | null };
  let node: Node | null = r.byTestId(
    `chat-post-${typeof n === "number" ? PID(n) : n}`,
  ) as unknown as Node;
  while (node && !node.props.onMoveShouldSetResponder) node = node.parent;
  if (!node) throw new Error("the row has no PanResponder handlers");
  const h = node.props;
  const touch = (t: number, x: number, y: number, px: number, py: number, active = true) => ({
    touchHistory: {
      indexOfSingleActiveTouch: 0,
      mostRecentTimeStamp: t,
      numberActiveTouches: active ? 1 : 0,
      touchBank: [
        {
          touchActive: active,
          startPageX: 10,
          startPageY: 100,
          startTimeStamp: 1,
          currentPageX: x,
          currentPageY: y,
          currentTimeStamp: t,
          previousPageX: px,
          previousPageY: py,
          previousTimeStamp: t - 1,
        },
      ],
    },
    nativeEvent: { pageX: x, pageY: y, touches: active ? [{ pageX: x, pageY: y }] : [] },
  });
  const start = touch(1, 10, 100, 10, 100);
  const move = touch(20, 10 + dx, 100 + dy, 10, 100);
  const move2 = touch(30, 10 + dx, 100 + dy, 10, 100);
  const up = touch(40, 10 + dx, 100 + dy, 10 + dx, 100 + dy, false);
  await act(async () => {
    // The responder system asks the capture phase first (that is where PanResponder reads the touches), then the bubble phase.
    h.onStartShouldSetResponderCapture?.(start);
    h.onStartShouldSetResponder?.(start);
    h.onMoveShouldSetResponderCapture?.(move);
    if (h.onMoveShouldSetResponder?.(move)) {
      h.onResponderGrant?.(move); // starts the gesture at zero
      h.onResponderMove?.(move2); // so the distance comes from the next move
      h.onResponderRelease?.(up);
    }
  });
  await r.settle();
}

const labels = (r: R, n: number) =>
  (
    (r.byTestId(`chat-post-${PID(n)}`).props.accessibilityActions ?? []) as Array<{ label: string }>
  ).map((a) => a.label);

describe("[US2-1] [T100] swiping a post to the right starts a reply", () => {
  it("a long, mostly horizontal swipe right starts 'Replying to <Name>' and raises nothing else", async () => {
    const r = await open();
    await swipe(r, 1, 90);
    expect(textOf(r.byTestId("chat-reply-bar"))).toContain("Replying to Luis Ortega");
    expect(has(r, "chat-menu")).toBe(false);
  });

  it("a short swipe, a swipe left and a mostly vertical (scrolling) swipe start nothing", async () => {
    const r = await open();
    await swipe(r, 1, 30);
    await swipe(r, 1, -90);
    await swipe(r, 1, 90, 120);
    expect(has(r, "chat-reply-bar")).toBe(false);
  });

  it("a post that is still sending can't be replied to by swipe", async () => {
    const api = world();
    api.chat.hold = new Promise<void>(() => {});
    const r = await open(api);
    await act(async () => {
      fireEvent.changeText(r.byTestId("chat-composer"), "On my way");
    });
    await press(r, "chat-send");
    const id = String(r.view.getAllByTestId(/^chat-status-/)[0]?.props.testID).replace(
      "chat-status-",
      "",
    );
    await swipe(r, id, 90);
    expect(has(r, "chat-reply-bar")).toBe(false);
  });
});

describe("[US2-1] what the menu offers", () => {
  it("opens on a long press with the six reactions in order, focus on the first, Close returns focus to the post", async () => {
    const r = await open();
    await longPress(r, 1);
    expect(has(r, "chat-menu")).toBe(true);
    expect(r.view.queryAllByTestId(/^chat-menu-react-/).map((n) => n.props.testID)).toEqual(
      EMOJIS.map((e) => `chat-menu-react-${e}`),
    );
    expect(r.focus.testID()).toBe("chat-menu-react-thumbs_up");
    await press(r, "chat-menu-close");
    expect(has(r, "chat-menu")).toBe(false);
    expect(r.focus.testID()).toBe(`chat-post-${PID(1)}`);
    expect(r.router.calls).toEqual([]); // the sheet does not change the stack
  });

  it("another adult's post, as a guardian: Reply, Copy, Report; no Edit, no Remove", async () => {
    const r = await open();
    await longPress(r, 1);
    expect(["reply", "copy", "report"].map((k) => has(r, `chat-menu-${k}`))).toEqual([
      true,
      true,
      true,
    ]);
    expect(["edit", "remove"].map((k) => has(r, `chat-menu-${k}`))).toEqual([false, false]);
  });

  it("[US2-6] an assistant coach or a guardian is offered no Remove or Edit on another's post (server `can` says false)", async () => {
    const api = world([
      chatPost({ n: 1, sender: PEOPLE.kendra, can: { report: true, remove: false, edit: false } }),
    ]);
    const r = await open(api);
    await longPress(r, 1);
    expect(has(r, "chat-menu-remove")).toBe(false);
    expect(has(r, "chat-menu-edit")).toBe(false);
  });

  it("[FR-004] the head coach (or an admin) sees Remove on another's post, because `can.remove` is true", async () => {
    const r = await open(
      world([chatPost({ n: 1, sender: PEOPLE.rob, can: { remove: true, report: true } })], {
        can: { post: true, moderate: true, mute: true },
      }),
    );
    await longPress(r, 1);
    expect(has(r, "chat-menu-remove")).toBe(true);
  });

  it("my own post within 15 minutes: Reply, Edit, Copy, Remove; no Report", async () => {
    const r = await open();
    await longPress(r, 2);
    expect(["reply", "edit", "copy", "remove"].map((k) => has(r, `chat-menu-${k}`))).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(has(r, "chat-menu-report")).toBe(false);
  });

  it("[US2-4] Edit is not offered once `editableUntil` has passed, even before the room is read again", async () => {
    const r = await open();
    r.device.clock.advance(11 * 60_000); // editableUntil was 10 minutes ahead
    await longPress(r, 2);
    expect(has(r, "chat-menu-edit")).toBe(false);
    expect(has(r, "chat-menu-remove")).toBe(true);
  });

  it("[US5-5] a post that can't be reacted to (the read-only room) has no reactions row", async () => {
    const r = await open(world([chatPost({ n: 1, can: { react: false, report: false } })]));
    await longPress(r, 1);
    expect(r.view.queryAllByTestId(/^chat-menu-react-/)).toHaveLength(0);
  });

  it("Copy puts the post's text on the clipboard and closes the menu with focus back on the post", async () => {
    const r = await open();
    await longPress(r, 2);
    await press(r, "chat-menu-copy");
    expect(r.device.clipboard.text).toBe("Carpool from Fair Oaks");
    expect(has(r, "chat-menu")).toBe(false);
    expect(r.focus.testID()).toBe(`chat-post-${PID(2)}`);
  });

  it("a reaction tapped in the menu is sent as PUT .../reactions/<key>; the menu closes; the chip shows", async () => {
    const api = world();
    const r = await open(api);
    await longPress(r, 1);
    await press(r, "chat-menu-react-heart");
    expect(api.callsTo("PUT", `/v1/chat/posts/${PID(1)}/reactions/heart`)).toHaveLength(1);
    expect(has(r, "chat-menu")).toBe(false);
    expect(textOf(r.byTestId(`chat-reaction-${PID(1)}-heart`))).toBe("❤️ 1");
  });
});

describe("[FR-031] the same actions without a long press (accessibilityActions)", () => {
  it("lists Reply, React, Copy, Report on another's post and Reply, React, Edit, Copy, Remove on mine", async () => {
    const r = await open();
    expect(labels(r, 1).sort()).toEqual(["Copy", "Reply", "React", "Report"].sort());
    expect(labels(r, 2).sort()).toEqual(["Copy", "Edit", "React", "Remove", "Reply"].sort());
  });

  it("the Reply action starts a reply exactly as the menu does", async () => {
    const r = await open();
    await doAction(r, 1, "Reply");
    expect(textOf(r.byTestId("chat-reply-bar"))).toContain("Replying to Luis Ortega");
  });

  it("the React action opens the menu on its reactions", async () => {
    const r = await open();
    await doAction(r, 1, "React");
    expect(has(r, "chat-menu")).toBe(true);
    expect(r.focus.testID()).toBe("chat-menu-react-thumbs_up");
  });

  it("the Remove action opens the Remove confirmation", async () => {
    const r = await open();
    await doAction(r, 2, "Remove");
    expect(has(r, "chat-remove-dialog")).toBe(true);
  });
});

describe("[US2-2] Reply and the quote", () => {
  it("the composer shows 'Replying to <Name>' and the first line only, with a x ('Stop replying') that drops it", async () => {
    const r = await open();
    await longPress(r, 1);
    await press(r, "chat-menu-reply");
    expect(has(r, "chat-menu")).toBe(false);
    const bar = textOf(r.byTestId("chat-reply-bar"));
    expect(bar).toContain("Replying to Luis Ortega");
    expect(bar).toContain("Thursday's practice moves to Field 4");
    expect(bar).not.toContain("reseeded");
    expect(r.byTestId("chat-reply-cancel").props.accessibilityLabel).toBe("Stop replying");
    await press(r, "chat-reply-cancel");
    expect(has(r, "chat-reply-bar")).toBe(false);
  });

  it("the sent post carries quotePostId and shows the quote (name and first line) above its text; the bar goes", async () => {
    const api = world();
    const r = await open(api);
    await longPress(r, 1);
    await press(r, "chat-menu-reply");
    await fireEvent.changeText(r.byTestId("chat-composer"), "Thanks Coach!");
    await press(r, "chat-send");
    const sent = api.chat.requests.find((q) => q.path === `POST /v1/chat/rooms/${CH.navy}/posts`)
      ?.body as { postId: string; quotePostId: string };
    expect(sent.quotePostId).toBe(PID(1));
    const quote = textOf(r.byTestId(`chat-quote-${sent.postId}`));
    expect(quote).toContain("Luis Ortega");
    expect(quote).toContain("Thursday's practice moves to Field 4");
    expect(textOf(r.byTestId(`chat-text-${sent.postId}`))).toBe("Thanks Coach!");
    expect(has(r, "chat-reply-bar")).toBe(false);
  });

  it("[US2-5] a quote of a removed post says 'Message removed'; a quote of an edited post shows the current text", async () => {
    const edited = chatPost({ n: 1, text: "Field 4 (updated)", edited: true });
    const gone = chatPost({ n: 2, removed: true, sender: PEOPLE.rob });
    const replyA = chatPost({ n: 3, sender: PEOPLE.kendra, text: "ok", quote: quoteOf(edited) });
    const replyB = chatPost({ n: 4, sender: PEOPLE.kendra, text: "sure", quote: quoteOf(gone) });
    const r = await open(world([edited, gone, replyA, replyB]));
    expect(textOf(r.byTestId(`chat-quote-${PID(3)}`))).toContain("Field 4 (updated)");
    expect(textOf(r.byTestId(`chat-quote-${PID(4)}`))).toContain("Message removed");
  });

  it("tapping a quote whose original is loaded moves focus to it without another read", async () => {
    const reply = chatPost({ n: 3, sender: PEOPLE.kendra, text: "ok", quote: quoteOf(luis) });
    const api = world([luis, mine(), reply]);
    const r = await open(api);
    const reads = api.callsTo("GET", /\/posts/).length;
    await press(r, `chat-quote-${PID(3)}`);
    expect(r.focus.testID()).toBe(`chat-post-${PID(1)}`);
    expect(api.callsTo("GET", /\/posts/).length).toBe(reads);
  });

  it("tapping a quote whose original is older than what's loaded reads back to it (?around=<postId>) and lands on it", async () => {
    const posts = [1, 2, 3, 4, 5, 6, 7, 8].map((n) =>
      n === 8
        ? chatPost({ n, sender: PEOPLE.kendra, text: "Yes, that one", quote: quoteOf(luis) })
        : n === 1
          ? luis
          : chatPost({ n, text: `Filler ${n}`, sender: PEOPLE.rob, time: `16:${10 + n}` }),
    );
    const api = world(posts, {}, { pageSize: 3 });
    const r = await open(api);
    expect(has(r, `chat-post-${PID(1)}`)).toBe(false); // only the newest three are loaded
    await press(r, `chat-quote-${PID(8)}`);
    expect(api.callsTo("GET", new RegExp(`/posts\\?.*around=${PID(1)}`))).toHaveLength(1);
    expect(has(r, `chat-post-${PID(1)}`)).toBe(true);
    expect(r.focus.testID()).toBe(`chat-post-${PID(1)}`);
  });
});

itIsAccessibleLargest(
  "[FR-031] [SC-006]",
  "the long-press menu",
  async ({ scheme, viewport, fontScale }) => {
    const r = await open(world(), { scheme, viewport, ...(fontScale ? { fontScale } : null) });
    await longPress(r, 2);
    return r;
  },
);
