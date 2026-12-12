/**
 * T027 [US6] The report page (`@/app/(tabs)/home/activity/chat-report/[reportId]`, `ReportPage`; admins only; params `reportId`, `orgId`).
 * US6-4 (an admin sees the team, the post as sent (sender, tag, time), its earlier text if it was edited and its text if it was
 * removed, the reporter's name and note, and Remove message (when not yet removed), Open in chat and Close report; closing records who
 * closed it), US6-6 (a post already removed by the time the admin opens the report still shows its text), US6-5 and FR-011 (earlier and
 * removed text are shown only here), "Navigation and focus contract" (opens with focus on "Reported message"; Open in chat pushes the
 * room in Activity's stack at the post; after Close report the page announces "Report closed." and stays, read-only; a report the
 * adult can no longer read shows the not-available sentence), contracts `GET /v1/admin/orgs/{orgId}/chat-reports/{reportId}`,
 * `POST .../close` ({ expectedVersion }), "Remove message" = `POST /v1/chat/posts/{postId}/remove` with { reportId }, 410 `gone` for
 * every zero-row case, 409 `edit_conflict` on close (no `changedBy`: the page refetches), FR-031.
 * Ids (T021): report-page-heading, -team, -post, -earlier-heading, -earlier-<n>, -removed-heading, -removed-text, -reporter, -note,
 * -remove, -open, -close, -closed, -conflict, -notice, -error.
 * The not-available sentence is 001's (no sentence is pinned here: the page must show `report-page-notice` and none of the report).
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import ReportPage from "@/app/(tabs)/home/activity/chat-report/[reportId]";
import { allText, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { adminMe } from "../admin-fixtures";
import {
  CH,
  type ChatApi,
  chatOn,
  chatPost,
  PEOPLE,
  PID,
  reportDetail,
  roomHeader,
  stamp,
  TODAY,
} from "../fake-api/chat";
import { renderApp } from "../render";

const world = (detail = reportDetail()): ChatApi => {
  const api = chatOn(newApi({ me: adminMe(1) }), {
    me: PEOPLE.dana,
    reports: { [CH.report]: detail },
  });
  // the reported post also lives in the room, for Remove message
  api.chat.rooms[CH.navy] = {
    ...(api.chat.rooms[CH.navy] ?? {}),
    header: roomHeader(),
    people: { coaches: [], admins: [], families: [] },
    access: "ok",
    entries: [
      {
        seq: 3,
        rev: 1,
        post: chatPost({
          n: 3,
          sender: PEOPLE.carlos,
          text: detail.post.currentText,
          can: { remove: true },
        }),
      },
    ],
    reactors: {},
    readThrough: null,
    viewers: [],
  };
  return api;
};
const open = (api = world(), extra = {}) =>
  renderApp(<ReportPage />, { api, params: { reportId: CH.report, orgId: CH.org }, ...extra });
type R = Awaited<ReturnType<typeof open>>;
const has = (r: R, id: string) => r.queryByTestId(id) !== null;
const detailPath = `/v1/admin/orgs/${CH.org}/chat-reports/${CH.report}`;

describe("[US6-4] what the admin sees", () => {
  it("opens with focus on the heading 'Reported message'", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("report-page-heading");
    expect(textOf(r.byTestId("report-page-heading"))).toBe("Reported message");
    expect(r.byTestId("report-page-heading").props.accessibilityRole).toBe("header");
    expect(r.router.calls).toEqual([]);
  });

  it("shows the team and season, the post as sent (sender, tag, time, text), and the reporter with the note", async () => {
    const r = await open();
    expect(textOf(r.byTestId("report-page-team"))).toBe("3rd–4th Navy · Fall 2027");
    const post = textOf(r.byTestId("report-page-post"));
    expect(post).toContain("Carlos Garza");
    expect(post).toContain("Parent");
    expect(post).toContain("Mon, Sep 6, 4:20 PM");
    expect(post).toContain("Call me about Ella's knee: 555-0100");
    expect(textOf(r.byTestId("report-page-reporter"))).toBe("Reported by Rob Brooks");
    expect(textOf(r.byTestId("report-page-note"))).toBe(
      "Not OK to post about another kid's injury here",
    );
  });

  it("a report with no note shows no note line", async () => {
    const base = reportDetail();
    const r = await open(world({ ...base, report: { ...base.report, note: null } }));
    expect(has(r, "report-page-note")).toBe(false);
    expect(has(r, "report-page-reporter")).toBe(true);
  });

  it("[FR-011] an edited post lists its earlier texts, oldest first, each with its time", async () => {
    const base = reportDetail();
    const r = await open(
      world({
        ...base,
        post: {
          ...base.post,
          currentText: "Call me: 555-0100",
          earlierTexts: [
            { text: "First version", ...{ localDate: TODAY, localTime: "16:21" } },
            { text: "Second version", ...{ localDate: TODAY, localTime: "16:25" } },
          ],
        },
      }),
    );
    expect(textOf(r.byTestId("report-page-earlier-heading"))).toBe("Earlier text");
    expect(textOf(r.byTestId("report-page-earlier-0"))).toContain("First version");
    expect(textOf(r.byTestId("report-page-earlier-0"))).toContain("Mon, Sep 6, 4:21 PM");
    expect(textOf(r.byTestId("report-page-earlier-1"))).toContain("Second version");
  });

  it("no 'Earlier text' for a post that was never edited", async () => {
    const r = await open();
    expect(has(r, "report-page-earlier-heading")).toBe(false);
  });

  it("[US6-6] a post already removed: shows 'Message removed' for the post and its removed text under 'Removed text'; no Remove message", async () => {
    const base = reportDetail();
    const r = await open(
      world({
        ...base,
        post: {
          ...base.post,
          removed: true,
          currentText: null,
          removedText: "Call me about Ella's knee: 555-0100",
        },
        can: { remove: false, close: true },
      }),
    );
    expect(textOf(r.byTestId("report-page-post"))).toContain("Message removed");
    expect(textOf(r.byTestId("report-page-removed-heading"))).toBe("Removed text");
    expect(textOf(r.byTestId("report-page-removed-text"))).toBe(
      "Call me about Ella's knee: 555-0100",
    );
    expect(has(r, "report-page-remove")).toBe(false);
    expect(has(r, "report-page-open")).toBe(true);
    expect(has(r, "report-page-close")).toBe(true);
  });

  it("not removed: no 'Removed text' section, and Remove message, Open in chat and Close report are offered", async () => {
    const r = await open();
    expect(has(r, "report-page-removed-heading")).toBe(false);
    expect(["remove", "open", "close"].map((k) => has(r, `report-page-${k}`))).toEqual([
      true,
      true,
      true,
    ]);
    expect(textOf(r.byTestId("report-page-remove"))).toBe("Remove message");
    expect(textOf(r.byTestId("report-page-open"))).toBe("Open in chat");
    expect(textOf(r.byTestId("report-page-close"))).toBe("Close report");
  });
});

describe("[US6-4] [US6-5] the actions", () => {
  it("Remove message calls the chat remove with { reportId }, then shows the post removed and its removed text", async () => {
    const api = world();
    const r = await open(api);
    await press(r, "report-page-remove");
    expect(api.chat.requests.some((q) => q.path.includes("/remove"))).toBe(false); // asked first
    await press(r, "chat-remove-confirm");
    const call = api.chat.requests.find((q) => q.path === `POST /v1/chat/posts/${PID(3)}/remove`);
    expect(call?.body).toEqual({ reportId: CH.report });
    expect(has(r, "report-page-remove")).toBe(false);
    expect(textOf(r.byTestId("report-page-post"))).toContain("Message removed");
    expect(has(r, "report-page-removed-text")).toBe(true);
    expect(r.router.calls).toEqual([]);
  });

  it("[T114] Remove message asks through the remove dialog, which says everyone will see 'Message removed'; Cancel sends nothing and keeps the button", async () => {
    const api = world();
    const r = await open(api);
    await press(r, "report-page-remove");
    const words = textOf(r.byTestId("chat-remove-words"));
    expect(words).toContain("Remove this message?");
    expect(words).toContain('Everyone in the room will see "Message removed".');
    await press(r, "chat-remove-cancel");
    expect(r.queryByTestId("chat-remove-dialog")).toBeNull();
    expect(api.chat.requests.some((q) => q.path.includes("/remove"))).toBe(false);
    expect(has(r, "report-page-remove")).toBe(true);
  });

  it("[T114] a failed removal shows its reason inside the dialog and a retry works", async () => {
    const api = world();
    const r = await open(api);
    await press(r, "report-page-remove");
    api.chat.fail("POST", /\/remove$/, { status: 500, code: "internal" });
    await press(r, "chat-remove-confirm");
    expect(has(r, "chat-remove-error")).toBe(true);
    expect(has(r, "chat-remove-dialog")).toBe(true);
    await press(r, "chat-remove-confirm");
    expect(has(r, "chat-remove-dialog")).toBe(false);
    expect(textOf(r.byTestId("report-page-post"))).toContain("Message removed");
  });

  it("[T114] a closed report whose post is not removed still offers Remove message (the server's can.remove decides)", async () => {
    const base = reportDetail();
    const r = await open(
      world({
        ...base,
        report: {
          ...base.report,
          version: 2,
          closed: { byName: "Marcus Reyes", ...stamp(TODAY, "17:30") },
        },
        can: { remove: true, close: false },
      }),
    );
    expect(has(r, "report-page-remove")).toBe(true);
    expect(has(r, "report-page-close")).toBe(false);
  });

  it("Open in chat pushes the room in Activity's stack at the post", async () => {
    const r = await open();
    await userEvent.press(r.byTestId("report-page-open"));
    expect(r.router.calls.map((c) => [c.method, c.href])).toEqual([
      ["push", `/(tabs)/home/activity/chat-room/${CH.navy}?at=${PID(3)}`],
    ]);
  });

  it("Close report sends { expectedVersion }, announces 'Report closed.', stays on the page, and the page is read-only after", async () => {
    const api = world();
    const r = await open(api);
    await press(r, "report-page-close");
    const call = api.chat.requests.find((q) => q.path === `POST ${detailPath}/close`);
    expect(call?.body).toEqual({ expectedVersion: 1 });
    expect(r.announcements).toContain("Report closed.");
    expect(r.router.calls.filter((c) => c.method !== "push")).toEqual([]); // no back, no replace: the page stays
    expect(textOf(r.byTestId("report-page-closed"))).toContain("Closed by Dana Whitfield");
    expect(has(r, "report-page-close")).toBe(false);
    expect(has(r, "report-page-remove")).toBe(true); // closed or not, Remove shows while the post isn't removed (T114)
    expect(has(r, "report-page-open")).toBe(true);
  });

  it("a report opened already closed shows who closed it and when, and offers no Close or Remove", async () => {
    const base = reportDetail();
    const r = await open(
      world({
        ...base,
        report: {
          ...base.report,
          version: 2,
          closed: { byName: "Marcus Reyes", ...stamp(TODAY, "17:30") },
        },
        can: { remove: false, close: false },
      }),
    );
    expect(textOf(r.byTestId("report-page-closed"))).toBe(
      "Closed by Marcus Reyes · Mon, Sep 6, 5:30 PM",
    );
    expect(has(r, "report-page-close")).toBe(false);
    expect(has(r, "report-page-remove")).toBe(false);
  });

  it("closing a report someone else closed (409 edit_conflict) refetches the page and shows it closed, with report-page-conflict", async () => {
    const api = world();
    const r = await open(api);
    const base = reportDetail();
    api.chat.fail("POST", /\/close$/, { status: 409, code: "edit_conflict" });
    api.chat.reports[CH.report] = {
      ...base,
      report: {
        ...base.report,
        version: 2,
        closed: { byName: "Marcus Reyes", ...stamp(TODAY, "17:30") },
      },
      can: { remove: false, close: false },
    };
    await press(r, "report-page-close");
    expect(has(r, "report-page-conflict")).toBe(true);
    expect(textOf(r.byTestId("report-page-closed"))).toContain("Marcus Reyes");
  });

  it("a failed action shows report-page-error and keeps the buttons", async () => {
    const api = world();
    const r = await open(api);
    api.chat.fail("POST", /\/close$/, { status: 500, code: "internal" });
    await press(r, "report-page-close");
    expect(has(r, "report-page-error")).toBe(true);
    expect(has(r, "report-page-close")).toBe(true);
  });
});

describe("[T113] an admin without a fresh second step", () => {
  it("403 mfa_required shows the Admin-tab sentence and none of the report", async () => {
    const api = world();
    api.chat.fail("GET", detailPath, { status: 403, code: "mfa_required" }, 5);
    const r = await open(api);
    expect(has(r, "chat-mfa-needed")).toBe(true);
    expect(has(r, "chat-mfa-go-admin")).toBe(true);
    for (const k of ["post", "reporter", "remove", "open", "close", "notice"])
      expect(has(r, `report-page-${k}`)).toBe(false);
    expect(allText(r)).not.toMatch(/Carlos|knee/);
  });
});

describe("[US6-4] a report the adult can't read", () => {
  it("410 (the report or team was deleted, or the caller sent the post): the not-available notice and none of the report", async () => {
    const api = world();
    api.chat.reports = {};
    const r = await open(api);
    expect(has(r, "report-page-notice")).toBe(true);
    for (const k of ["post", "reporter", "remove", "open", "close"])
      expect(has(r, `report-page-${k}`)).toBe(false);
    expect(allText(r)).not.toMatch(/Carlos|knee/);
  });

  it("404 (no longer an admin) is the same notice", async () => {
    const api = world();
    api.chat.fail("GET", detailPath, { status: 404, code: "not_found" }, 5);
    const r = await open(api);
    expect(has(r, "report-page-notice")).toBe(true);
    expect(has(r, "report-page-post")).toBe(false);
  });
});

itIsAccessibleLargest("[FR-031] [SC-006]", "the report page", ({ scheme, viewport, fontScale }) => {
  const base = reportDetail();
  return open(
    world({
      ...base,
      post: {
        ...base.post,
        earlierTexts: [{ text: "Earlier", localDate: TODAY, localTime: "16:21" }],
      },
    }),
    { scheme, viewport, ...(fontScale ? { fontScale } : null) },
  );
});
