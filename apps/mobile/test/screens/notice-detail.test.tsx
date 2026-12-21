/**
 * T061 [US3] Notice detail: `@/app/(tabs)/home/activity/[noticeId]`, params `{ noticeId }`. Opened for notices
 * whose target is `none` and from a push (payload carries only the notice id; the screen fetches
 * GET /v1/notices/{id}). FR-024, FR-025, US3-2 (removed guardian is told by whom, and that review by an
 * organization comes later), FR-031 (row "Notice detail": focus the sentence `notice-sentence`).
 * Actions follow `target`: child -> `notice-open-child`;
 * 006 (FR-025): my_team -> `notice-open-team` (the coach's team page), my_teams -> `notice-open-teams` (the Teams root),
 * no target (removed from staff, invite not confirmed) -> no Open button; `staff_removed` carries its note.
 */
import { describe, expect, it } from "@jest/globals";
import type { NoticeItem } from "@sm/contracts";
import NoticeDetail from "@/app/(tabs)/home/activity/[noticeId]";
import { allText, itIsAccessible, newApi, press } from "../_support";
import { aliceMe, ID, notice, removedNotice } from "../fixtures";
import { renderApp } from "../render";
import { applyNav } from "../stack-sim";

const open = (n: NoticeItem, extra = {}) =>
  renderApp(<NoticeDetail />, {
    api: newApi({ me: aliceMe, notices: [n] }),
    params: { noticeId: n.id },
    ...extra,
  });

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

const p = { actorName: "Bob Rivera", childFirstName: "Sam", subjectName: "Carlos Mendez" } as const;

describe("[FR-024] every notice kind reads as a plain sentence", () => {
  // keyword per kind is the one fact the sentence must carry; names come from the notice params.
  it.each([
    ["child_updated", /updated|changed|edited/i],
    ["invite_sent", /invit/i],
    ["invite_revoked", /revok|cancel/i],
    ["invite_accepted", /accepted/i],
    ["invite_declined", /declined/i],
    ["acceptance_awaiting_confirmation", /accepted/i],
    ["acceptance_confirmed", /confirmed|joined|now a guardian/i],
    ["acceptance_rejected", /closed/i],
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

describe("[025] an old 'accepted, waiting' notice has no confirm screen to go to", () => {
  it("opened from a push it stays on the notice (the child is one button away)", async () => {
    const r = await open(awaitingConfirmationNotice(), {
      params: { noticeId: ID.notice2, from: "push" },
    });
    expect(r.router.hrefs()).toEqual([]);
    expect(r.queryByTestId("notice-open-confirm")).toBeNull();
    expect(r.queryByTestId("notice-open-child")).not.toBeNull();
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

  it("an old 'accepted, waiting' notice: a button to open the child", async () => {
    const r = await open(awaitingConfirmationNotice());
    await press(r, "notice-open-child");
    expect(r.router.lastHref()).toMatch(new RegExp(`/kids/${ID.c1}$`));
  });
});

describe("[FR-025] staff notices", () => {
  const TEAM = "e1000000-0000-4000-8000-000000000003";
  const staff = (kind: NoticeItem["kind"], target: NoticeItem["target"]) =>
    notice({
      id: ID.notice4,
      kind,
      audience: "subject",
      childId: null,
      params: {
        actorName: "Dana Whitfield",
        orgName: "Boerne Youth Chargers",
        roleLabel: "Coach",
        teamName: "3rd–4th White",
        seasonName: "Fall 2027",
        positionLabel: "Head coach",
        position: "head",
        isAdminRole: false,
      },
      target,
    });

  it("my_team: 'Open team' goes to the coach's team page", async () => {
    const r = await open(staff("staff_assigned", { type: "my_team", teamId: TEAM }));
    expect(JSON.stringify(r.byTestId("notice-sentence").children)).toContain(
      "Dana Whitfield added you as head coach of 3rd–4th White (Fall 2027).",
    );
    await press(r, "notice-open-team");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/teams/${TEAM}`);
    expect(r.queryByTestId("notice-open-teams")).toBeNull();
  });

  it("[006 fix 4, blocker 18] 'Open team' switches to Teams and takes over a team page on top instead of stacking a copy", async () => {
    const r = await open(staff("staff_assigned", { type: "my_team", teamId: TEAM }));
    await press(r, "notice-open-team");
    await press(r, "notice-open-team");
    // NAVIGATE, not POP_TO: the tab navigator does not handle POP_TO, so a cross-tab dismissTo did nothing on the phone.
    expect(r.router.calls.map((c) => c.method)).toEqual(["navigate", "navigate"]);
    // With the Teams root under the page: Teams never opened on this phone has no stack yet, and Back must reach My teams.
    expect(r.router.calls.every((c) => c.withAnchor === true)).toBe(true);
    const other = "/(tabs)/admin/teams/e1000000-0000-4000-8000-000000000009";
    // Teams already shows another team: this team takes its place, and a second open adds nothing.
    expect(applyNav(["/(tabs)/admin", other], r.router.calls, { crossTab: true })).toEqual([
      "/(tabs)/admin",
      `/(tabs)/admin/teams/${TEAM}`,
    ]);
    // With nothing open yet it pushes exactly one page onto the root.
    expect(applyNav(["/(tabs)/admin"], r.router.calls, { crossTab: true })).toEqual([
      "/(tabs)/admin",
      `/(tabs)/admin/teams/${TEAM}`,
    ]);
  });

  it("[blocker 18] the stack model: a cross-tab dismissTo leaves the Teams stack as it was", () => {
    expect(
      applyNav(["/(tabs)/admin"], [{ method: "dismissTo", href: `/(tabs)/admin/teams/${TEAM}` }], {
        crossTab: true,
      }),
    ).toEqual(["/(tabs)/admin"]);
  });

  it("my_teams: 'Open my teams' goes to the Teams root", async () => {
    const r = await open(staff("staff_unassigned", { type: "my_teams" }));
    await press(r, "notice-open-teams");
    expect(r.router.lastHref()).toBe("/(tabs)/admin");
    expect(r.queryByTestId("notice-open-team")).toBeNull();
  });

  it("[006 fix 4, blocker 18] 'Open my teams' switches to Teams and pops its stack to the root: one page, no extra Back", async () => {
    const r = await open(staff("staff_unassigned", { type: "my_teams" }));
    await press(r, "notice-open-teams");
    expect(r.router.calls.map((c) => c.method)).toEqual(["navigate", "dismissAll"]);
    expect(
      applyNav(
        ["/(tabs)/admin", "/(tabs)/admin/teams/e1000000-0000-4000-8000-000000000009"],
        r.router.calls,
        { crossTab: true },
      ),
    ).toEqual(["/(tabs)/admin"]);
  });

  it("no target: no Open button; a removal carries its note", async () => {
    const r = await open(staff("staff_removed", { type: "none" }));
    expect(r.queryByTestId("notice-open-team")).toBeNull();
    expect(r.queryByTestId("notice-open-teams")).toBeNull();
    expect(JSON.stringify(r.byTestId("notice-note").children)).toContain(
      "If you think this is a mistake, ask an admin of the organization.",
    );
  });

  it("an invite that wasn't confirmed has no Open button either", async () => {
    const r = await open(staff("staff_invite_rejected", { type: "none" }));
    expect(JSON.stringify(r.byTestId("notice-sentence").children)).toContain(
      "Your coach invite for Boerne Youth Chargers was closed. Ask an admin for a new invite.",
    );
    expect(r.queryByTestId("notice-open-team")).toBeNull();
  });
});

itIsAccessible("[FR-026] [SC-007]", "a staff notice with its Open button", (v) =>
  open(
    notice({
      id: ID.notice4,
      kind: "staff_assigned",
      audience: "subject",
      childId: null,
      params: { actorName: "Dana Whitfield", roleLabel: "Coach", teamName: "5th Navy" },
      target: { type: "my_team", teamId: "e1000000-0000-4000-8000-000000000003" },
    }),
    v,
  ),
);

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
