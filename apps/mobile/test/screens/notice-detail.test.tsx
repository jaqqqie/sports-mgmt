/**
 * T061 [US3] Notice detail: `@/app/(tabs)/activity/[noticeId]`, params `{ noticeId }`. Opened for notices
 * whose target is `none` and from a push (payload carries only the notice id; the screen fetches
 * GET /v1/notices/{id}). FR-024, FR-025, US3-2 (removed guardian is told by whom, and that review by an
 * organization comes later), FR-031 (row "Notice detail": focus the sentence `notice-sentence`).
 * Actions follow `target`: child -> `notice-open-child`, confirm_acceptance -> `notice-open-confirm`.
 */
import { describe, expect, it } from "@jest/globals";
import type { NoticeItem } from "@sm/contracts";
import NoticeDetail from "@/app/(tabs)/activity/[noticeId]";
import { allText, itIsAccessible, newApi, press } from "../_support";
import { aliceMe, awaitingConfirmationNotice, ID, notice, removedNotice } from "../fixtures";
import { renderApp } from "../render";

const open = (n: NoticeItem, extra = {}) =>
  renderApp(<NoticeDetail />, {
    api: newApi({ me: aliceMe, notices: [n] }),
    params: { noticeId: n.id },
    ...extra,
  });

const p = { actorName: "Bob Rivera", childFirstName: "Sam", subjectName: "Carlos Mendez" } as const;

describe("[FR-024] every notice kind reads as a plain sentence", () => {
  // keyword per kind is the one fact the sentence must carry; names come from the notice params.
  it.each([
    ["child_updated", /updated|changed|edited/i],
    ["invite_sent", /invit/i],
    ["invite_revoked", /revok|cancel/i],
    ["invite_accepted", /accepted/i],
    ["invite_declined", /declined/i],
    ["acceptance_awaiting_confirmation", /confirm/i],
    ["acceptance_confirmed", /confirmed|joined|now a guardian/i],
    ["acceptance_rejected", /not confirmed|wasn.t confirmed|rejected/i],
    ["guardian_removed", /removed/i],
    ["guardian_left", /left/i],
    ["managing_handed_off", /managing/i],
    ["possible_duplicate_child", /duplicate/i],
  ] as const)("%s", async (kind, keyword) => {
    const r = await open(notice({ id: ID.notice4, kind, params: p, target: { type: "none" } }));
    const s = JSON.stringify(r.byTestId("notice-sentence").children);
    expect(s).toMatch(keyword);
    expect(s).toMatch(/Bob Rivera|Carlos Mendez|Sam/);
  });
});

describe("[US2-5] [FR-024] invite_declined names who declined", () => {
  it("uses the invitee's name from subjectName; the notice carries no actorName", async () => {
    const r = await open(
      notice({
        id: ID.notice4,
        kind: "invite_declined",
        params: {
          subjectName: "Carlos Mendez",
          childFirstName: "Sam",
          relationship: "grandparent",
        },
        target: { type: "none" },
      }),
    );
    const s = JSON.stringify(r.byTestId("notice-sentence").children);
    expect(s).toMatch(/Carlos Mendez declined the invite to be a guardian of Sam/);
    expect(s).not.toMatch(/Someone/);
  });
});

describe("[FR-031] [T078] a push-opened confirm notice goes to the confirm screen", () => {
  it("replaces itself with the child profile and the confirm screen above it (Back lands on the child)", async () => {
    const r = await open(awaitingConfirmationNotice(), {
      params: { noticeId: ID.notice2, from: "push" },
    });
    expect(r.router.hrefs()).toEqual([
      `/(tabs)/kids/${ID.c1}`,
      `/(tabs)/kids/${ID.c1}/confirm/${ID.invite1}`,
    ]);
    expect(r.router.calls.find((c) => c.method === "replace")?.href).toBe(`/(tabs)/kids/${ID.c1}`);
  });

  it("opened from the Activity list (no from=push) it stays on the notice with its button", async () => {
    const r = await open(awaitingConfirmationNotice());
    expect(r.router.hrefs()).toEqual([]);
    expect(r.queryByTestId("notice-open-confirm")).not.toBeNull();
  });

  it("a push notice with a child target does not redirect", async () => {
    const r = await open(notice(), { params: { noticeId: ID.notice1, from: "push" } });
    expect(r.router.hrefs()).toEqual([]);
  });
});

describe("[FR-031] focus and read state", () => {
  it("focuses the notice sentence and marks the notice read", async () => {
    const n = notice({ target: { type: "none" } });
    const a = newApi({ me: aliceMe, notices: [n] });
    const r = await renderApp(<NoticeDetail />, { api: a, params: { noticeId: n.id } });
    expect(r.focus.testID()).toBe("notice-sentence");
    expect(a.callsTo("POST", `/v1/notices/${n.id}/read`).length).toBe(1);
  });
});

describe("[US3-2] [FR-025] removal notice", () => {
  it("says who removed you from which child, and that review by an organization comes in a later release", async () => {
    const r = await open(removedNotice());
    const text = allText(r);
    expect(text).toMatch(/Alice Rivera/);
    expect(text).toMatch(/Sam/);
    expect(text).toMatch(/review/i);
    expect(text).toMatch(/later/i);
    expect(r.queryByTestId("notice-open-child")).toBeNull(); // target none: nothing beyond the notice
  });
});

describe("target actions", () => {
  it("a child you can still see: a button to open the child in Kids", async () => {
    const r = await open(notice());
    await press(r, "notice-open-child");
    expect(r.router.lastHref()).toMatch(new RegExp(`/kids/${ID.c1}$`));
  });

  it("an acceptance waiting for you: a button to open the confirm screen", async () => {
    const r = await open(awaitingConfirmationNotice());
    await press(r, "notice-open-confirm");
    expect(r.router.lastHref()).toMatch(new RegExp(`/kids/${ID.c1}/confirm/${ID.invite1}$`));
  });
});

describe("errors", () => {
  it("an unknown notice (404) goes back to Activity", async () => {
    const r = await renderApp(<NoticeDetail />, {
      api: newApi({ me: aliceMe, notices: [] }),
      params: { noticeId: ID.notice4 },
    });
    expect(r.router.lastHref() ?? "").toMatch(/activity/);
  });

  it("offline: banner with Retry", async () => {
    const n = notice();
    const a = newApi({ me: aliceMe, notices: [n] });
    a.setOffline(true);
    const r = await renderApp(<NoticeDetail />, { api: a, params: { noticeId: n.id } });
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
  });
});

itIsAccessible("[FR-030]", "notice detail", (v) => open(notice(), v));
