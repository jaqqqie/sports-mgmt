/**
 * T026 [US2] Remove and Edit (`RemoveConfirm`, the Composer's edit mode in `@/app/(tabs)/chat/[teamId]`).
 * US2-5 and FR-009 (Remove: a sheet asks "Remove this message?" with Remove and Cancel; the head coach and admins removing someone
 * else's post see the same sheet with "Everyone in the room will see "Message removed"."; once removed everyone sees "Message removed"
 * with the sender's name and time kept; its reactions go; quotes of it show "Message removed"), D3a, "Navigation and focus contract"
 * (Remove confirmation: focus on the question; Cancel returns focus to the post; after Remove focus on the "Message removed"
 * placeholder and the room announces "Message removed."), US2-4 and FR-008 (Edit own post: the composer switches to edit mode with the
 * text; saving replaces the text and shows "Edited"; a save after the window is refused with "This message can't be edited any more.";
 * two edits racing: the later is refused as a conflict, "This message changed. Check it and try again."), contracts "Wording" (Edit
 * refused, conflict, `chat_post_removed` "This message was removed."), `PATCH /v1/chat/posts/{postId}` and `POST .../remove`.
 * Ids (T021): chat-remove-dialog, chat-remove-words, chat-remove-confirm, chat-remove-cancel, chat-remove-error, chat-removed-<id>,
 * chat-edit-bar, chat-edit-cancel, chat-edit-save, chat-composer, chat-composer-error, chat-quote-<id>, chat-post-<id>.
 */
import { describe, expect, it } from "@jest/globals";
import { fireEvent, userEvent } from "@testing-library/react-native";
import Room from "@/app/(tabs)/chat/[teamId]";
import { itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { CH, type ChatApi, chatPost, navyChat, PEOPLE, PID, quoteOf } from "../fake-api/chat";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

const until = (ms: number) => new Date(Date.now() + ms).toISOString();
const own = (over = {}) =>
  chatPost({
    n: 1,
    sender: PEOPLE.tanya,
    text: "Sorry, wrong team",
    time: "16:05",
    editableUntil: until(10 * 60_000),
    ...over,
  });
const others = (over = {}) =>
  chatPost({
    n: 2,
    sender: PEOPLE.rob,
    text: "Call me: 555-0100",
    time: "16:10",
    can: { remove: true, report: true },
    ...over,
  });
const world = (posts = [own(), others()], header = {}): ChatApi =>
  navyChat(newApi({ me: aliceMe }), posts, { header });
const open = (api = world(), extra = {}) =>
  renderApp(<Room />, { api, params: { teamId: CH.navy }, ...extra });
type R = Awaited<ReturnType<typeof open>>;
const menu = async (r: R, n: number, item: string) => {
  await userEvent.longPress(r.byTestId(`chat-post-${PID(n)}`));
  await r.settle();
  await press(r, `chat-menu-${item}`);
};
const removes = (api: ChatApi) => api.chat.requests.filter((q) => q.path.endsWith("/remove"));

describe("[US2-5] the Remove sheet", () => {
  it("my own post: asks 'Remove this message?' with focus on the question, Remove and Cancel; no 'Everyone' line", async () => {
    const r = await open();
    await menu(r, 1, "remove");
    expect(r.queryByTestId("chat-remove-dialog")).not.toBeNull();
    expect(r.focus.testID()).toBe("chat-remove-words");
    const words = textOf(r.byTestId("chat-remove-words"));
    expect(words).toContain("Remove this message?");
    expect(words).not.toContain("Everyone in the room");
    expect(textOf(r.byTestId("chat-remove-confirm"))).toBe("Remove");
    expect(textOf(r.byTestId("chat-remove-cancel"))).toBe("Cancel");
  });

  it("someone else's post, as a moderator: the same question plus 'Everyone in the room will see \"Message removed\".'", async () => {
    const r = await open();
    await menu(r, 2, "remove");
    const words = textOf(r.byTestId("chat-remove-words"));
    expect(words).toContain("Remove this message?");
    expect(words).toContain('Everyone in the room will see "Message removed".');
  });

  it("Cancel closes it, sends nothing and returns focus to the post", async () => {
    const api = world();
    const r = await open(api);
    await menu(r, 1, "remove");
    await press(r, "chat-remove-cancel");
    expect(r.queryByTestId("chat-remove-dialog")).toBeNull();
    expect(r.focus.testID()).toBe(`chat-post-${PID(1)}`);
    expect(removes(api)).toEqual([]);
    expect(r.router.calls).toEqual([]);
  });

  it("Remove: POST .../remove, the post becomes 'Message removed' (name and time kept), focus moves to the placeholder, 'Message removed.' is announced", async () => {
    const api = world();
    const r = await open(api);
    await menu(r, 1, "remove");
    await press(r, "chat-remove-confirm");
    expect(removes(api).map((q) => q.path)).toEqual([`POST /v1/chat/posts/${PID(1)}/remove`]);
    expect(r.queryByTestId("chat-remove-dialog")).toBeNull();
    expect(textOf(r.byTestId(`chat-removed-${PID(1)}`))).toBe("Message removed");
    expect(r.queryByTestId(`chat-text-${PID(1)}`)).toBeNull();
    expect(textOf(r.byTestId(`chat-sender-${PID(1)}`))).toBe("Tanya Brooks");
    expect(textOf(r.byTestId(`chat-time-${PID(1)}`))).toBe("4:05 PM");
    expect(r.focus.testID()).toBe(`chat-removed-${PID(1)}`);
    expect(r.announcements).toContain("Message removed.");
  });

  it("a moderator's removal of another's post reads the same afterwards", async () => {
    const api = world();
    const r = await open(api);
    await menu(r, 2, "remove");
    await press(r, "chat-remove-confirm");
    expect(textOf(r.byTestId(`chat-removed-${PID(2)}`))).toBe("Message removed");
    expect(textOf(r.byTestId(`chat-sender-${PID(2)}`))).toBe("Rob Brooks");
  });

  it("its reactions go and quotes of it elsewhere show 'Message removed'", async () => {
    const mineWithReaction = own({ reactions: [{ emoji: "thumbs_up", count: 2, mine: false }] });
    const reply = chatPost({
      n: 3,
      sender: PEOPLE.kendra,
      text: "ok",
      time: "16:20",
      quote: quoteOf(mineWithReaction),
    });
    const r = await open(world([mineWithReaction, others(), reply]));
    await menu(r, 1, "remove");
    await press(r, "chat-remove-confirm");
    expect(r.queryByTestId(`chat-reaction-${PID(1)}-thumbs_up`)).toBeNull();
    expect(textOf(r.byTestId(`chat-quote-${PID(3)}`))).toContain("Message removed");
    expect(textOf(r.byTestId(`chat-quote-${PID(3)}`))).not.toContain("Sorry, wrong team");
  });

  it("[US5-5] a refusal (the season was archived meanwhile, 409) closes the sheet and says so; the post stays", async () => {
    const api = world();
    const r = await open(api);
    api.chat.fail("POST", /\/remove$/, { status: 409, code: "season_archived" });
    await menu(r, 1, "remove");
    await press(r, "chat-remove-confirm");
    expect(r.queryByTestId(`chat-removed-${PID(1)}`)).toBeNull();
    expect(textOf(r.byTestId(`chat-text-${PID(1)}`))).toBe("Sorry, wrong team");
    expect(r.queryByTestId("chat-remove-dialog")).toBeNull();
  });

  it("a failed Remove (500) keeps the sheet with chat-remove-error so the person can retry", async () => {
    const api = world();
    const r = await open(api);
    api.chat.fail("POST", /\/remove$/, { status: 500, code: "internal" });
    await menu(r, 1, "remove");
    await press(r, "chat-remove-confirm");
    expect(r.queryByTestId("chat-remove-error")).not.toBeNull();
    expect(r.queryByTestId("chat-remove-dialog")).not.toBeNull();
  });
});

describe("[US2-4] Edit", () => {
  it("opens the composer in edit mode with the text ('Editing message', Cancel, Save); Save sends { expectedVersion, text, mentionAdultIds } and the post shows 'Edited'", async () => {
    const api = world();
    const r = await open(api);
    await menu(r, 1, "edit");
    expect(textOf(r.byTestId("chat-edit-bar"))).toContain("Editing message");
    expect(r.byTestId("chat-composer").props.value).toBe("Sorry, wrong team");
    await fireEvent.changeText(r.byTestId("chat-composer"), "Sorry, wrong team! Ignore that");
    await press(r, "chat-edit-save");
    const patch = api.chat.requests.find((q) => q.path === `PATCH /v1/chat/posts/${PID(1)}`);
    expect(patch?.body).toEqual({
      expectedVersion: 1,
      text: "Sorry, wrong team! Ignore that",
      mentionAdultIds: [],
    });
    expect(textOf(r.byTestId(`chat-text-${PID(1)}`))).toBe("Sorry, wrong team! Ignore that");
    expect(textOf(r.byTestId(`chat-edited-${PID(1)}`))).toBe("Edited");
    expect(r.queryByTestId("chat-edit-bar")).toBeNull();
    expect(r.byTestId("chat-composer").props.value ?? "").toBe("");
  });

  it("Cancel leaves the post as it was and brings back what was in the composer before", async () => {
    const api = world();
    const r = await open(api);
    await fireEvent.changeText(r.byTestId("chat-composer"), "A new thought");
    await menu(r, 1, "edit");
    await press(r, "chat-edit-cancel");
    expect(r.queryByTestId("chat-edit-bar")).toBeNull();
    expect(api.chat.requests.filter((q) => q.path.startsWith("PATCH"))).toEqual([]);
    expect(r.byTestId("chat-composer").props.value).toBe("A new thought");
    expect(textOf(r.byTestId(`chat-text-${PID(1)}`))).toBe("Sorry, wrong team");
  });

  it('[FR-008] a save after the window: refused with "This message can\'t be edited any more." and the edit bar goes', async () => {
    const api = world();
    const r = await open(api);
    await menu(r, 1, "edit");
    r.device.clock.advance(11 * 60_000); // the server's clock decides: the fake checks `editableUntil` against it
    await fireEvent.changeText(r.byTestId("chat-composer"), "Too late");
    await press(r, "chat-edit-save");
    expect(textOf(r.byTestId("chat-composer-error"))).toContain(
      "This message can't be edited any more.",
    );
    expect(textOf(r.byTestId(`chat-text-${PID(1)}`))).toBe("Sorry, wrong team");
    expect(r.queryByTestId(`chat-edited-${PID(1)}`)).toBeNull();
  });

  it("[ADR 0014] two edits racing (409 edit_conflict): 'This message changed. Check it and try again.'", async () => {
    const api = world();
    const r = await open(api);
    await menu(r, 1, "edit");
    // another phone saved first: the server's version is now 2
    api.chat.change(CH.navy, PID(1), { text: "Edited elsewhere", version: 2, edited: true });
    await fireEvent.changeText(r.byTestId("chat-composer"), "Mine");
    await press(r, "chat-edit-save");
    expect(textOf(r.byTestId("chat-composer-error"))).toContain(
      "This message changed. Check it and try again.",
    );
  });

  it("an edit of a post that was removed meanwhile (409 chat_post_removed): 'This message was removed.'", async () => {
    const api = world();
    const r = await open(api);
    await menu(r, 1, "edit");
    api.chat.change(CH.navy, PID(1), { removed: true, text: null });
    await fireEvent.changeText(r.byTestId("chat-composer"), "Mine");
    await press(r, "chat-edit-save");
    expect(textOf(r.byTestId("chat-composer-error"))).toContain("This message was removed.");
  });

  it("Save is disabled when the edited text is empty", async () => {
    const r = await open();
    await menu(r, 1, "edit");
    await fireEvent.changeText(r.byTestId("chat-composer"), "  ");
    const save = r.byTestId("chat-edit-save");
    expect(save.props.accessibilityState?.disabled ?? save.props["aria-disabled"]).toBe(true);
  });
});

itIsAccessibleLargest(
  "[FR-031] [SC-006]",
  "the Remove sheet",
  async ({ scheme, viewport, fontScale }) => {
    const r = await open(world(), { scheme, viewport, ...(fontScale ? { fontScale } : null) });
    await menu(r, 2, "remove");
    return r;
  },
);
