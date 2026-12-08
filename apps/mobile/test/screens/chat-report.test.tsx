/**
 * T027 [US6] The Report sheet (`ReportSheet` in `@/app/(tabs)/chat/[teamId]`).
 * US6-1 (long-press someone else's post: Report opens a sheet "Report this message to Boerne Youth Chargers' admins?", an optional note
 * up to 500 characters, Report and Cancel; the sender isn't told), US6-2 and FR-030 (after Report the reporter sees "Reported. The
 * club's admins will look at it." and the room announces "Reported."; the post stays as it was for everyone; reporting the same post
 * again says "You've already reported this message."), US6-7 (a removed post can't be reported; one's own post isn't offered Report),
 * FR-007-style idempotency (a retried report keeps its `reportId`), "Navigation and focus contract" (Report sheet: focus on the
 * question; Cancel returns focus to the post; after Report focus returns to the post), contracts `POST /v1/chat/posts/{postId}/report`
 * (`{ reportId, note: string | null }`: an empty note is null), FR-031.
 * Ids (T021): chat-menu-report, chat-report-sheet, chat-report-question, chat-report-note, chat-report-confirm, chat-report-cancel,
 * chat-report-error, chat-post-<id>.
 */
import { describe, expect, it } from "@jest/globals";
import { fireEvent, userEvent } from "@testing-library/react-native";
import Room from "@/app/(tabs)/chat/[teamId]";
import { allText, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { CH, type ChatApi, chatPost, isDisabled, navyChat, PEOPLE, PID } from "../fake-api/chat";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

const carlos = chatPost({
  n: 1,
  sender: PEOPLE.carlos,
  text: "Call me about it: 555-0100",
  can: { report: true },
});
const world = (
  posts = [
    carlos,
    chatPost({ n: 2, sender: PEOPLE.tanya, text: "Mine" }),
    chatPost({ n: 3, sender: PEOPLE.rob, removed: true }),
  ],
): ChatApi => navyChat(newApi({ me: aliceMe }), posts);
const open = (api = world(), extra = {}) =>
  renderApp(<Room />, { api, params: { teamId: CH.navy }, ...extra });
type R = Awaited<ReturnType<typeof open>>;
const sheet = async (r: R, n = 1) => {
  await userEvent.longPress(r.byTestId(`chat-post-${PID(n)}`));
  await r.settle();
  await press(r, "chat-menu-report");
};
const reports = (api: ChatApi) => api.chat.requests.filter((q) => q.path.endsWith("/report"));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe("[US6-1] the sheet", () => {
  it("asks the question naming the org, with focus on it, a note field (500) and Report and Cancel", async () => {
    const r = await open();
    await sheet(r);
    expect(r.queryByTestId("chat-report-sheet")).not.toBeNull();
    expect(r.focus.testID()).toBe("chat-report-question");
    expect(textOf(r.byTestId("chat-report-question"))).toBe(
      "Report this message to Boerne Youth Chargers' admins?",
    );
    expect(
      r.byTestId("chat-report-note").props.accessibilityLabel ??
        r.byTestId("chat-report-note").props.placeholder,
    ).toMatch(/Add a note \(optional\)/);
    expect(textOf(r.byTestId("chat-report-confirm"))).toBe("Report");
    expect(textOf(r.byTestId("chat-report-cancel"))).toBe("Cancel");
  });

  it("the note is limited to 500 characters: the field stops at 500 or Report is disabled past it", async () => {
    const r = await open();
    await sheet(r);
    await fireEvent.changeText(r.byTestId("chat-report-note"), "n".repeat(501));
    const field = r.byTestId("chat-report-note");
    expect(field.props.maxLength === 500 || isDisabled(r.byTestId("chat-report-confirm"))).toBe(
      true,
    );
  });

  it("Cancel sends nothing and returns focus to the post", async () => {
    const api = world();
    const r = await open(api);
    await sheet(r);
    await press(r, "chat-report-cancel");
    expect(r.queryByTestId("chat-report-sheet")).toBeNull();
    expect(r.focus.testID()).toBe(`chat-post-${PID(1)}`);
    expect(reports(api)).toEqual([]);
    expect(r.router.calls).toEqual([]);
  });

  it("[US6-7] Report is offered on someone else's post only: not on mine, not on a removed post", async () => {
    const r = await open();
    for (const n of [2, 3]) {
      await userEvent.longPress(r.byTestId(`chat-post-${PID(n)}`));
      await r.settle();
      expect(r.queryByTestId("chat-menu-report")).toBeNull();
      await press(r, "chat-menu-close");
    }
  });
});

describe("[US6-2] [FR-030] sending a report", () => {
  it("posts { reportId (a new uuid), note } and tells the reporter; focus returns to the post; 'Reported.' is announced; the post is unchanged", async () => {
    const api = world();
    const r = await open(api);
    await sheet(r);
    await fireEvent.changeText(
      r.byTestId("chat-report-note"),
      "Not OK to post about another kid's injury here",
    );
    await press(r, "chat-report-confirm");
    expect(reports(api).map((q) => q.path)).toEqual([`POST /v1/chat/posts/${PID(1)}/report`]);
    expect(reports(api)[0]?.body).toEqual({
      reportId: expect.stringMatching(UUID),
      note: "Not OK to post about another kid's injury here",
    });
    expect(r.queryByTestId("chat-report-sheet")).toBeNull();
    expect(r.announcements).toContain("Reported.");
    expect(allText(r)).toContain("The club's admins will look at it.");
    expect(r.focus.testID()).toBe(`chat-post-${PID(1)}`);
    expect(textOf(r.byTestId(`chat-text-${PID(1)}`))).toBe("Call me about it: 555-0100"); // the post stays as it was
  });

  it("an empty note is sent as null", async () => {
    const api = world();
    const r = await open(api);
    await sheet(r);
    await press(r, "chat-report-confirm");
    expect(reports(api)[0]?.body).toEqual({ reportId: expect.stringMatching(UUID), note: null });
  });

  it('reporting the same post again says "You\'ve already reported this message." and stays on the sheet', async () => {
    const api = world();
    const r = await open(api);
    await sheet(r);
    await press(r, "chat-report-confirm");
    await sheet(r);
    await press(r, "chat-report-confirm");
    expect(textOf(r.byTestId("chat-report-error"))).toContain(
      "You've already reported this message.",
    );
    expect(r.queryByTestId("chat-report-sheet")).not.toBeNull();
  });

  it("a report that failed before it reached the server is retried with the same reportId", async () => {
    const api = world();
    const r = await open(api);
    api.chat.fail("POST", /\/report$/, { status: 0, code: "network" });
    await sheet(r);
    await press(r, "chat-report-confirm");
    expect(r.queryByTestId("chat-report-error")).not.toBeNull();
    await press(r, "chat-report-confirm");
    const ids = reports(api).map((q) => (q.body as { reportId: string }).reportId);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
    expect(r.queryByTestId("chat-report-sheet")).toBeNull();
  });

  it("a post removed meanwhile (409 chat_post_removed): says 'This message was removed.'", async () => {
    const api = world();
    const r = await open(api);
    await sheet(r);
    api.chat.fail("POST", /\/report$/, { status: 409, code: "chat_post_removed" });
    await press(r, "chat-report-confirm");
    expect(textOf(r.byTestId("chat-report-error"))).toContain("This message was removed.");
  });
});

itIsAccessibleLargest(
  "[FR-031] [SC-006]",
  "the Report sheet",
  async ({ scheme, viewport, fontScale }) => {
    const r = await open(world(), { scheme, viewport, ...(fontScale ? { fontScale } : null) });
    await sheet(r);
    return r;
  },
);
