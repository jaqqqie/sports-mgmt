/**
 * T061 [US3] Activity tab (the user's own notices): `@/app/(tabs)/home/activity/index`.
 * FR-024, FR-025 (a removal notice stays readable), FR-031 (row "Activity": newest first, top, focus the
 * title `activity-title`), spec "Leaving controls" (notice about a child you can still see opens that
 * child's profile in the Kids tab; about a child you can't: opens only the notice).
 * Row routing follows the service's `target` (contracts/api.md): child -> `/kids/<childId>`,
 * an old acceptance notice -> the child (025), none -> `/activity/<noticeId>`.
 * Opening a notice from the row marks it read (POST /v1/notices/{id}/read). Rows: notice-row-<id>.
 */
import { describe, expect, it } from "@jest/globals";
import type { NoticeItem } from "@sm/contracts";
import Activity from "@/app/(tabs)/home/activity/index";
import { allText, itIsAccessible, newApi, press } from "../_support";
import { aliceMe, ID, notice, removedNotice } from "../fixtures";
import { renderApp } from "../render";

/** An old "accepted, waiting" notice (history rows stay): its target is now the child (contracts §7), not a confirm screen. */
const awaitingConfirmationNotice = (over: Partial<NoticeItem> = {}): NoticeItem =>
  notice({
    id: ID.notice2,
    kind: "acceptance_awaiting_confirmation",
    audience: "managing",
    inviteId: ID.invite1,
    params: { actorName: "Carlos Mendez", childFirstName: "Sam", relationship: "grandparent" },
    target: { type: "child", childId: ID.c1 },
    ...over,
  });

const items = [
  notice({ id: ID.notice1, createdAt: "2026-11-29T08:00:00.000Z" }),
  awaitingConfirmationNotice({ createdAt: "2026-11-28T08:00:00.000Z" }),
  removedNotice({ createdAt: "2026-11-27T08:00:00.000Z" }),
];
const world = (n = items) => newApi({ me: aliceMe, notices: n });
const open = (a = world(), extra = {}) => renderApp(<Activity />, { api: a, ...extra });

describe("[FR-031] Activity: focus and order", () => {
  it("focuses the title and lists notices newest first", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("activity-title");
    const ids = r.view.getAllByTestId(/^notice-row-/).map((n) => String(n.props.testID));
    expect(ids).toEqual([ID.notice1, ID.notice2, ID.notice3].map((i) => `notice-row-${i}`));
  });

  it("rows say what happened in plain words, with names from the notice, and never a date of birth", async () => {
    const r = await open();
    expect(JSON.stringify(r.byTestId(`notice-row-${ID.notice1}`).children)).toMatch(/Bob Rivera/);
    expect(JSON.stringify(r.byTestId(`notice-row-${ID.notice3}`).children)).toMatch(/removed/i);
    expect(allText(r)).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it("[FR-025] a removal notice about a child you can no longer see is still listed and says who removed you", async () => {
    const r = await open();
    expect(JSON.stringify(r.byTestId(`notice-row-${ID.notice3}`).children)).toMatch(/Alice Rivera/);
  });

  it("unread rows are distinguishable from read ones for screen readers", async () => {
    const read = notice({ id: ID.notice4, readAt: "2026-11-29T09:00:00.000Z" });
    const r = await open(world([notice(), read]));
    const unread = r.byTestId(`notice-row-${ID.notice1}`);
    const old = r.byTestId(`notice-row-${ID.notice4}`);
    expect(JSON.stringify([unread.props.accessibilityLabel, unread.children])).toMatch(/unread/i);
    expect(JSON.stringify([old.props.accessibilityLabel, old.children])).not.toMatch(/unread/i);
  });
});

describe("notice target routing", () => {
  it("a notice about a child you can still see opens that child's profile (Kids tab) and is marked read", async () => {
    const a = world();
    const r = await open(a);
    await press(r, `notice-row-${ID.notice1}`);
    expect(r.router.lastHref()).toMatch(new RegExp(`/kids/${ID.c1}$`));
    expect(a.callsTo("POST", `/v1/notices/${ID.notice1}/read`).length).toBe(1);
  });

  it("[015] a page in another tab is pushed with its tab's root under it (withAnchor), so the iOS swipe has a screen to go back to", async () => {
    const r = await open();
    await press(r, `notice-row-${ID.notice1}`);
    const call = r.router.calls.at(-1);
    expect(call?.href).toMatch(new RegExp(`/kids/${ID.c1}$`));
    expect(call?.withAnchor).toBe(true);
  });

  it("an old 'accepted, waiting' notice opens the child, not a confirm screen", async () => {
    const r = await open();
    await press(r, `notice-row-${ID.notice2}`);
    expect(r.router.lastHref()).toMatch(new RegExp(`/kids/${ID.c1}$`));
  });

  it("a notice about a child you can no longer see opens only the notice", async () => {
    const r = await open();
    await press(r, `notice-row-${ID.notice3}`);
    expect(r.router.lastHref()).toMatch(new RegExp(`/activity/${ID.notice3}$`));
  });
});

describe("states", () => {
  it("no notices: an empty state", async () => {
    expect((await open(world([]))).queryByTestId("activity-empty")).not.toBeNull();
  });

  it("offline: banner with Retry; Retry shows the notices", async () => {
    const a = world();
    a.setOffline(true);
    const r = await open(a);
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
    a.setOffline(false);
    await press(r, "banner-retry");
    expect(r.queryByTestId(`notice-row-${ID.notice1}`)).not.toBeNull();
  });
});

itIsAccessible("[FR-030]", "activity", (v) => open(world(), v));
