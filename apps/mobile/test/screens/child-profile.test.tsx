/**
 * T051 [US2] Child profile: `@/app/(tabs)/kids/[childId]/index`, params `{ childId }`.
 * US2-1 ("Invited, pending" in the guardian list), US2-3 (awaiting rows), US2-10 + FR-014 (controls only
 * when `can.*` allows), FR-019/FR-020 (same details for every guardian; no phone/email), FR-023 (limit
 * message), FR-027 (latest 5 activity items + See all, no DOB values), FR-033 ("Guardian" for a blank
 * relationship), FR-031 (row "Child profile": focus the child's name heading), FR-021/SC-003 (404 handling).
 * Test ids: child-heading, guardian-row-<guardianshipId>, guardian-remove-<guardianshipId>,
 * guardian-handoff-<guardianshipId>, child-invite, child-invite-limit, child-leave (LeaveAction; shown to every guardian when the child has 2+ guardians), child-edit,
 * invite-row-<inviteId>, child-activity-see-all, activity-item-<id>.
 */
import { describe, expect, it } from "@jest/globals";
import ChildProfile from "@/app/(tabs)/kids/[childId]/index";
import { allText, itIsAccessible, newApi, press } from "../_support";
import {
  activityFeed,
  aliceMe,
  c1AsAlice,
  c1AsBob,
  c1AtLimit,
  c2AsAlice,
  ID,
  openInvite,
} from "../fixtures";
import { createFakeDevice, renderApp } from "../render";

const asAlice = () =>
  newApi({
    me: aliceMe,
    children: [c1AsAlice(), c2AsAlice()],
    activity: { [ID.c1]: activityFeed(7) },
  });
const asBob = () =>
  newApi({ me: aliceMe, children: [c1AsBob()], activity: { [ID.c1]: activityFeed(7) } });
const open = (api = asAlice(), extra = {}) =>
  renderApp(<ChildProfile />, { api, params: { childId: ID.c1 }, ...extra });

describe("[FR-031] Child profile: focus", () => {
  it("focuses the child's name heading", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("child-heading");
    expect(allText(r)).toContain("Sam");
  });

  it("returned to by Back, focus is left alone so the restored scroll position stays (opened vs returned)", async () => {
    const r = await open();
    expect(r.focus.history()).toEqual(["child-heading"]);
    await r.nav.refocus();
    expect(r.focus.history()).toEqual(["child-heading"]);
  });
});

describe("[FR-019] [FR-020] details and guardian list (same for every guardian)", () => {
  it.each([
    ["managing guardian", asAlice],
    ["non-managing guardian", asBob],
  ])(
    "%s sees the child's details and both guardians with relationship and role",
    async (_who, api) => {
      const r = await open(api());
      const text = allText(r);
      expect(text).toMatch(/2016/); // date of birth is shown to guardians (FR-009)
      expect(r.queryByTestId(`guardian-row-${ID.gAliceC1}`)).not.toBeNull();
      expect(r.queryByTestId(`guardian-row-${ID.gBobC1}`)).not.toBeNull();
      expect(text).toMatch(/Alice Rivera/);
      expect(text).toMatch(/Bob Rivera/);
      expect(text).toMatch(/Mother/);
      expect(text).toMatch(/Father/);
      expect(text).toMatch(/Managing/i);
    },
  );

  it("shows no phone number or email of any guardian (FR-020)", async () => {
    const text = allText(await open());
    expect(text).not.toMatch(/@/);
    expect(text).not.toMatch(/\+?1?\s?\(?415\)?[\s-]?555/);
  });

  it("[FR-033] a blank relationship reads 'Guardian'", async () => {
    const api = asAlice();
    const r = await renderApp(<ChildProfile />, { api, params: { childId: ID.c2 } });
    expect(r.byTestId(`guardian-row-${ID.gAliceC2}`)).toBeTruthy();
    expect(allText(r)).toMatch(/Guardian/);
  });
});

describe("[US2-10] [FR-014] controls follow what the service says you can do", () => {
  it("the managing guardian sees invite, and remove and hand off for the other guardian; Leave is there too (it asks to hand off first, US3-5) but not on a sole guardian's child", async () => {
    const r = await open(asAlice());
    expect(r.queryByTestId("child-invite")).not.toBeNull();
    expect(r.queryByTestId(`guardian-remove-${ID.gBobC1}`)).not.toBeNull();
    expect(r.queryByTestId(`guardian-handoff-${ID.gBobC1}`)).not.toBeNull();
    expect(r.queryByTestId(`guardian-remove-${ID.gAliceC1}`)).toBeNull(); // not on yourself
    expect(r.queryByTestId("child-leave")).not.toBeNull();
    const sole = await renderApp(<ChildProfile />, { api: asAlice(), params: { childId: ID.c2 } });
    expect(sole.queryByTestId("child-leave")).toBeNull(); // US3-6: nobody to hand the child to
  });

  it("a non-managing guardian sees the same details but no invite, remove or hand-off controls, and can Leave", async () => {
    const r = await open(asBob());
    for (const id of [
      "child-invite",
      `guardian-remove-${ID.gAliceC1}`,
      `guardian-remove-${ID.gBobC1}`,
      `guardian-handoff-${ID.gAliceC1}`,
      `guardian-handoff-${ID.gBobC1}`,
    ]) {
      expect(r.queryByTestId(id)).toBeNull();
    }
    expect(r.queryByTestId("child-leave")).not.toBeNull();
    expect(r.queryByTestId("child-edit")).not.toBeNull(); // every guardian can edit (FR-011)
  });

  it("controls come from `can.*`, not from the role label: a managing guardian with removeGuardians=false gets none", async () => {
    const detail = c1AsAlice({
      can: { invite: true, removeGuardians: false, handOff: false, leave: false },
    });
    const r = await open(newApi({ me: aliceMe, children: [detail] }));
    expect(r.queryByTestId(`guardian-remove-${ID.gBobC1}`)).toBeNull();
    expect(r.queryByTestId(`guardian-handoff-${ID.gBobC1}`)).toBeNull();
  });

  it("the buttons open their screens", async () => {
    let r = await open(asAlice());
    await press(r, "child-invite");
    expect(r.router.lastHref()).toMatch(new RegExp(`/kids/${ID.c1}/invite$`));
    r = await open(asAlice());
    await press(r, `guardian-remove-${ID.gBobC1}`);
    expect(r.router.lastHref()).toMatch(new RegExp(`/kids/${ID.c1}/remove`));
    r = await open(asAlice());
    await press(r, `guardian-handoff-${ID.gBobC1}`);
    expect(r.router.lastHref()).toMatch(new RegExp(`/kids/${ID.c1}/hand-off`));
    r = await open(asAlice());
    await press(r, "child-edit");
    expect(r.router.lastHref()).toMatch(new RegExp(`/kids/${ID.c1}/edit$`));
  });
});

describe("[FR-023] guardian limit", () => {
  it("at 8 guardians plus pending invites the invite button is disabled and explains why", async () => {
    const r = await open(
      newApi({ me: aliceMe, children: [c1AtLimit()], activity: { [ID.c1]: [] } }),
    );
    const btn = r.byTestId("child-invite");
    expect(btn.props.accessibilityState?.disabled ?? btn.props["aria-disabled"]).toBe(true);
    expect(JSON.stringify(r.byTestId("child-invite-limit").children)).toMatch(
      /up to 8 guardians and pending invites/i,
    );
  });

  it("below the limit there is no limit message", async () => {
    expect((await open()).queryByTestId("child-invite-limit")).toBeNull();
  });
});

describe("[US2-1] [US2-3] open invites in the guardian list", () => {
  const detail = c1AsAlice({
    openInvites: [
      openInvite({ inviteId: ID.invite1, inviteeName: "Carlos Mendez", status: "pending" }),
      openInvite({
        inviteId: ID.invite2,
        inviteeName: "Dora Mendez",
        status: "awaiting_confirmation",
      }),
    ],
  });
  const api = () => newApi({ me: aliceMe, children: [detail], activity: { [ID.c1]: [] } });

  it("a pending invite reads 'Invited, pending' with the invitee's name", async () => {
    const r = await open(api());
    const node = r.byTestId(`invite-row-${ID.invite1}`);
    const row = JSON.stringify(node.children);
    expect(row).toMatch(/Carlos Mendez/);
    // 014: the visible word is the status label "Invite pending"; the spoken label keeps "Invited, pending".
    expect(row).toMatch(/Invite pending/);
    expect(node.props.accessibilityLabel).toMatch(/Invited, pending/);
  });

  it("an accepted invite waiting for the managing guardian says so and opens the confirm screen", async () => {
    const r = await open(api());
    expect(JSON.stringify(r.byTestId(`invite-row-${ID.invite2}`).children)).toMatch(/confirm/i);
    await press(r, `invite-row-${ID.invite2}`);
    expect(r.router.lastHref()).toMatch(new RegExp(`/kids/${ID.c1}/confirm/${ID.invite2}$`));
  });

  it("[US2-8] a pending invite opens the invite screen in manage mode (Share again / Revoke)", async () => {
    const r = await open(api());
    await press(r, `invite-row-${ID.invite1}`);
    expect(r.router.lastHref()).toMatch(
      new RegExp(`/kids/${ID.c1}/invite\\?.*inviteId=${ID.invite1}`),
    );
  });
});

describe("[FR-027] activity section", () => {
  it("shows the latest 5, newest first, then 'See all'", async () => {
    const r = await open();
    const ids = r.view.getAllByTestId(/^activity-item-/).map((n) => String(n.props.testID));
    expect(ids).toEqual(["1007", "1006", "1005", "1004", "1003"].map((i) => `activity-item-${i}`));
    await press(r, "child-activity-see-all");
    expect(r.router.lastHref()).toMatch(new RegExp(`/kids/${ID.c1}/activity$`));
  });

  it("[FR-027] a date-of-birth change says only that it changed, never the values", async () => {
    const r = await open();
    const item = JSON.stringify(r.byTestId("activity-item-1007").children);
    expect(item).toMatch(/date of birth/i);
    expect(item).not.toMatch(/2016|04-02|April/);
  });

  it("names who made the change, and 'You' for the caller's own", async () => {
    const r = await open();
    expect(JSON.stringify(r.byTestId("activity-item-1006").children)).toMatch(/Bob Rivera/);
    expect(JSON.stringify(r.byTestId("activity-item-1005").children)).toMatch(/You/);
  });
});

describe("[FR-021] [SC-003] no access (404)", () => {
  it("a child the caller never guarded (another household's) opens nothing: back to Kids, no data", async () => {
    const r = await renderApp(<ChildProfile />, { api: asAlice(), params: { childId: ID.c3 } });
    expect(r.router.lastHref()).toMatch(/\/kids$/);
    expect(allText(r)).not.toMatch(/Jordan|Okafor/);
  });

  it("a child lost while the screen was open: next load goes to Home, drops it from the cache and announces it", async () => {
    const api = asAlice();
    const device = createFakeDevice();
    const r = await renderApp(<ChildProfile />, { api, device, params: { childId: ID.c1 } });
    api.seed({ children: [c2AsAlice()] }); // Alice was removed from Sam
    device.appState.emit("background");
    device.appState.emit("active");
    await r.settle();
    expect(r.router.lastHref()).toMatch(/\/kids$/);
    expect(r.announcements.join(" ")).toMatch(/You no longer have access to Sam/);
    expect(
      JSON.stringify(
        r.queryClient
          .getQueryCache()
          .getAll()
          .map((q) => q.state.data),
      ),
    ).not.toContain("2016-04-02");
  });
});

describe("edge: no connection", () => {
  it("offline: banner with Retry, no child data; Retry shows the child", async () => {
    const api = asAlice();
    api.setOffline(true);
    const r = await open(api);
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
    expect(allText(r)).not.toMatch(/2016/);
    api.setOffline(false);
    await press(r, "banner-retry");
    expect(allText(r)).toMatch(/2016/);
  });
});

itIsAccessible("[FR-030] [US2-10]", "child profile (managing)", (v) => open(asAlice(), v));
itIsAccessible("[FR-030] [US2-10]", "child profile (non-managing)", (v) => open(asBob(), v));
