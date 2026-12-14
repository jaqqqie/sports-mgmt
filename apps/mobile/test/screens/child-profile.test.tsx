/**
 * T051 [US2] Child profile: `@/app/(tabs)/kids/[childId]/index`, params `{ childId }`.
 * US2-1 ("Invited, pending" in the guardian list), US2-3 (awaiting rows), US2-10 + FR-014 (controls only
 * when `can.*` allows), FR-019/FR-020 (same details for every guardian; no phone/email), FR-023 (limit
 * message), FR-027 (latest 5 activity items + See all, no DOB values), FR-033 ("Guardian" for a blank
 * relationship), FR-031 (row "Child profile": focus the child's name heading), FR-021/SC-003 (404 handling).
 * Test ids: child-heading, guardian-row-<guardianshipId>, guardian-remove-<guardianshipId>,
 * guardian-handoff-<guardianshipId>, child-invite, child-invite-limit, child-edit, invite-row-<inviteId>.
 * 018 (specs/018-child-page): the page is reordered (FR-001): switcher (child-switcher, child-switch-<id>, child-switch-add), header (child-heading,
 * child-born, child-edit), Next up and quick actions (child-next-card.test.tsx), Teams & seasons (child-seasons*.test.tsx), Guardians, More options
 * (child-more). The Details card is gone (the name and born line show the same four facts); Activity and Leave moved to More options
 * (child-more.test.tsx); FR-027's "latest 5 + See all" became the full Activity page's case in child-activity.test.tsx.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { act } from "@testing-library/react-native";
import ChildProfile from "@/app/(tabs)/kids/[childId]/index";
import { allText, itIsAccessible, LARGEST_TEXT, newApi, press, textOf } from "../_support";
import { harness } from "../fake-api/harness";
import { changeParams } from "../fake-api/mocks/expo-router";
import { NY, signUpItem } from "../fake-api/needs-you";
import { registrationApi } from "../fake-api/registrations";
import { ev, ID as SID, schedulesOn } from "../fake-api/schedules";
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
      // 018 FR-003: the four details of the old Details card are the heading and the born line
      expect(textOf(r.byTestId("child-heading"))).toBe("Sam Rivera");
      expect(textOf(r.byTestId("child-born"))).toBe("Born April 2, 2016 · Goes by Sammy");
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
  it("the managing guardian sees invite, and remove and hand off for the other guardian (Leave is on More options since 018: child-more.test.tsx)", async () => {
    const r = await open(asAlice());
    expect(r.queryByTestId("child-invite")).not.toBeNull();
    expect(r.queryByTestId(`guardian-remove-${ID.gBobC1}`)).not.toBeNull();
    expect(r.queryByTestId(`guardian-handoff-${ID.gBobC1}`)).not.toBeNull();
    expect(r.queryByTestId(`guardian-remove-${ID.gAliceC1}`)).toBeNull(); // not on yourself
    expect(r.queryByTestId("child-leave")).toBeNull();
    expect(r.queryByTestId("child-more")).not.toBeNull();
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
    expect(r.queryByTestId("child-more")).not.toBeNull(); // Leave is there (child-more.test.tsx)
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

describe("[FR-027] [018 FR-009] activity is behind More options", () => {
  it("the page holds no Activity preview; More options opens the More options page for the child", async () => {
    const r = await open();
    expect(r.queryByTestId("child-activity-section")).toBeNull();
    expect(r.queryByTestId("child-activity-see-all")).toBeNull();
    expect(r.view.queryAllByTestId(/^activity-item-/)).toHaveLength(0);
    expect(textOf(r.byTestId("child-more"))).toContain("More options");
    await press(r, "child-more");
    expect(r.router.lastHref()).toBe(`/(tabs)/kids/${ID.c1}/more`);
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("child-more");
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

/* ---- 018: the reordered page ---- */

const reg = (over: Record<string, unknown> = {}) => ({
  id: "a1000000-0000-4000-8000-000000000001",
  seasonName: "Fall 2027",
  orgName: NY.org,
  division: { name: "3rd–4th" },
  registeredBy: { name: "Alice Rivera", isMe: true },
  registeredAt: "2027-06-01T15:00:00.000Z",
  seasonStartDate: "2027-08-03",
  can: { withdraw: true },
  fee: null,
  team: { name: "3rd–4th Navy", staffGroups: [] },
  ...over,
});
/** Sam (two children) on Navy with a practice to come, and the Chargers' Spring 2028 sign-up open for Sam. */
function fullWorld({ signUps = true }: { signUps?: boolean } = {}) {
  const base = registrationApi(
    {
      me: aliceMe,
      children: [c1AsAlice(), c2AsAlice()] as never,
      activity: { [ID.c1]: activityFeed(7) },
    },
    { childItems: { [ID.c1]: [reg()] as never } },
  );
  const api = schedulesOn(base, {
    guardian: {
      childId: ID.c1,
      firstName: "Sam",
      items: [
        {
          registrationId: "a1000000-0000-4000-8000-000000000001",
          team: { id: SID.navy, name: "3rd–4th Navy" },
          next: ev(1, { date: "2027-09-07" }),
          nextOpen: null,
          hasPast: false,
        },
      ],
    },
  });
  if (signUps)
    api.seed({
      family: {
        events: [],
        needsYou: [
          signUpItem({ children: [{ id: ID.c1, name: "Sammy" }] }),
          signUpItem({
            seasonId: NY.summer,
            seasonName: "Summer 2028",
            closeDate: null,
            code: NY.codeSummer,
            children: [{ id: ID.c2, name: "Maya" }],
          }),
        ],
      },
    });
  return api;
}
const posOf = (r: Awaited<ReturnType<typeof open>>, id: string) =>
  JSON.stringify(r.view.toJSON()).indexOf(`"testID":"${id}"`);

describe("[018 FR-001] the parts, in order", () => {
  it("switcher, header (name, born line, Edit), Next up, quick actions, Teams & seasons, Guardians, More options", async () => {
    const r = await open(fullWorld());
    const ids = [
      "child-switcher",
      "child-heading",
      "child-edit",
      "child-born",
      "child-next-card",
      "child-quick-actions",
      "child-seasons-card",
      `guardian-row-${ID.gAliceC1}`,
      "child-invite",
      "child-more",
    ];
    const at = ids.map((id) => posOf(r, id));
    for (const [i, p] of at.entries()) expect([ids[i], p >= 0]).toEqual([ids[i], true]);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("right after Register the confirmation line comes first, above the switcher", async () => {
    const r = await open(fullWorld(), {
      params: { childId: ID.c1, registered: "a1000000-0000-4000-8000-000000000001" },
    });
    expect(posOf(r, "child-registered-card")).toBeGreaterThanOrEqual(0);
    expect(posOf(r, "child-registered-card")).toBeLessThan(posOf(r, "child-switcher"));
  });
});

describe("[018 AS-1, AS-2, FR-002] the child switcher", () => {
  it("one button per child in the Family list's order (display name), the current one selected, then '+ Add' (spoken 'Add a child')", async () => {
    const r = await open(fullWorld());
    const sam = r.byTestId(`child-switch-${ID.c1}`);
    const maya = r.byTestId(`child-switch-${ID.c2}`);
    expect(textOf(sam)).toBe("Sammy");
    expect(textOf(maya)).toBe("Maya");
    expect(sam.props.accessibilityState?.selected).toBe(true);
    expect(maya.props.accessibilityState?.selected).toBe(false);
    // the Family list's order (`GET /v1/children`, as the Kids list shows it)
    const listed = (
      r.queryClient.getQueryData(["children"]) as { children: { id: string }[] }
    ).children.map((c) => c.id);
    const shown = r.view
      .getAllByTestId(/^child-switch-c/)
      .map((n) => String(n.props.testID).replace("child-switch-", ""));
    expect(shown).toEqual(listed);
    const add = r.byTestId("child-switch-add");
    expect(textOf(add)).toBe("+ Add");
    expect(add.props.accessibilityLabel).toBe("Add a child");
    await press(r, "child-switch-add");
    expect(r.router.lastHref()).toBe("/(tabs)/kids/add");
  });

  it("one child: no switcher", async () => {
    const r = await open(newApi({ me: aliceMe, children: [c1AsAlice()] }));
    expect(r.queryByTestId("child-switcher")).toBeNull();
    const two = await open(fullWorld());
    expect(two.queryByTestId("child-switcher")).not.toBeNull();
  });

  it("two children with the same display name show 'First Last'", async () => {
    const maya = c2AsAlice({ preferredName: "Sammy", lastName: "Rivera" });
    const r = await open(newApi({ me: aliceMe, children: [c1AsAlice(), maya] }));
    expect(textOf(r.byTestId(`child-switch-${ID.c1}`))).toBe("Sam Rivera");
    expect(textOf(r.byTestId(`child-switch-${ID.c2}`))).toBe("Maya Rivera");
  });

  it("tapping Maya swaps the child in place (setParams, no push): Maya's page, focus on her name, Sam's confirmation dropped", async () => {
    const r = await open(fullWorld(), {
      params: { childId: ID.c1, registered: "a1000000-0000-4000-8000-000000000001" },
    });
    await press(r, `child-switch-${ID.c2}`);
    expect(harness.setParams).toEqual([{ childId: ID.c2, registered: "" }]);
    expect(r.router.hrefs()).toEqual([]); // nothing pushed: Back still goes to the Family list
    const scrollTo = jest.fn();
    for (const ref of harness.scrollRefs)
      (ref.current as { scrollTo?: unknown }).scrollTo = scrollTo;
    await act(async () => {
      changeParams({ ...harness.params, childId: ID.c2, registered: "" });
    });
    await r.settle();
    expect(textOf(r.byTestId("child-heading"))).toBe("Maya Rivera");
    expect(scrollTo).toHaveBeenCalledWith({ y: 0, animated: false }); // the new child's page starts at the top
    expect(r.focus.testID()).toBe("child-heading");
    expect(r.queryByTestId("child-registered-card")).toBeNull();
    expect(r.byTestId(`child-switch-${ID.c2}`).props.accessibilityState?.selected).toBe(true);
  });

  it("tapping the current child does nothing", async () => {
    const r = await open(fullWorld());
    await press(r, `child-switch-${ID.c1}`);
    expect(harness.setParams).toEqual([]);
  });
});

describe("[018 AS-3, FR-003, FR-011] the header", () => {
  it("full name, 'Born April 2, 2016 · Goes by Sammy', and Edit spoken 'Edit details'; no grade", async () => {
    const r = await open();
    expect(textOf(r.byTestId("child-heading"))).toBe("Sam Rivera");
    expect(textOf(r.byTestId("child-born"))).toBe("Born April 2, 2016 · Goes by Sammy");
    const edit = r.byTestId("child-edit");
    expect(textOf(edit)).toBe("Edit");
    expect(edit.props.accessibilityLabel).toBe("Edit details");
    expect(allText(r)).not.toMatch(/Grade/);
  });

  it("without a preferred name the born line is the date alone", async () => {
    const r = await renderApp(<ChildProfile />, { api: asAlice(), params: { childId: ID.c2 } });
    expect(textOf(r.byTestId("child-born"))).toBe("Born September 30, 2019");
  });

  it("Back from Edit returns focus to Edit", async () => {
    const r = await open(fullWorld());
    await press(r, "child-edit");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("child-edit");
  });
});

describe("[018 AS-8, FR-007] open sign-ups naming this child", () => {
  it("one row per season naming the child: 'Spring 2028 sign-up closes Jan 15, 2028', the org, and Sign up (outline) opening today's sign-up page", async () => {
    const r = await open(fullWorld());
    const row = r.byTestId(`child-signup-${NY.spring}`);
    expect(textOf(row)).toContain("Spring 2028 sign-up closes Jan 15, 2028");
    expect(textOf(row)).toContain(NY.org);
    expect(r.queryByTestId(`child-signup-${NY.summer}`)).toBeNull(); // Maya's, not Sam's
    const button = r.byTestId(`child-signup-action-${NY.spring}`);
    expect(textOf(button)).toBe("Sign up");
    expect(button.props.accessibilityLabel).toBe("Sign up Sammy for Spring 2028");
    expect(posOf(r, `child-signup-${NY.spring}`)).toBeGreaterThan(posOf(r, "child-season-row"));
    await press(r, `child-signup-action-${NY.spring}`);
    expect(r.router.lastHref()).toBe(`/(tabs)/kids/sign-up?c=${NY.code}`);
    await r.nav.refocus();
    expect(r.focus.testID()).toBe(`child-signup-action-${NY.spring}`);
  });

  it("'… sign-up is open' when the season has no close date; no 'Not signed up' line while a sign-up row is there", async () => {
    const api = registrationApi(
      { me: aliceMe, children: [c1AsAlice(), c2AsAlice()] as never },
      { childItems: { [ID.c2]: [] } },
    );
    api.seed({
      family: {
        events: [],
        needsYou: [signUpItem({ closeDate: null, children: [{ id: ID.c2, name: "Maya" }] })],
      },
    });
    const r = await renderApp(<ChildProfile />, { api, params: { childId: ID.c2 } });
    expect(textOf(r.byTestId(`child-signup-${NY.spring}`))).toContain(
      "Spring 2028 sign-up is open",
    );
    expect(r.queryByTestId("child-seasons-none")).toBeNull();
  });

  it("no registration and no sign-up: 'Not signed up for a season yet.'", async () => {
    const r = await renderApp(<ChildProfile />, {
      api: registrationApi(
        { me: aliceMe, children: [c2AsAlice()] as never },
        { childItems: { [ID.c2]: [] } },
      ),
      params: { childId: ID.c2 },
    });
    expect(textOf(r.byTestId("child-seasons-none"))).toBe("Not signed up for a season yet.");
  });
});

describe("[018 SC-002] every function of the old page is within two taps", () => {
  it("walks the plan's table: on the page, one tap, or More options then one tap", async () => {
    const r = await open(fullWorld());
    // 0 taps: name, preferred name, date of birth, Teams & seasons rows, Withdraw, guardians, invite
    expect(allText(r)).toContain("Sam Rivera");
    expect(allText(r)).toContain("Goes by Sammy");
    expect(allText(r)).toContain("April 2, 2016");
    for (const id of [
      "child-season-row",
      "child-season-withdraw",
      "next-see-schedule",
      "child-next-card",
      `guardian-row-${ID.gBobC1}`,
      `guardian-remove-${ID.gBobC1}`,
      `guardian-handoff-${ID.gBobC1}`,
      "child-invite",
      "child-edit",
      "child-more",
    ])
      expect([id, r.queryByTestId(id) !== null]).toEqual([id, true]);
    // 1 tap: More options; its two rows are checked in child-more.test.tsx (Activity, Leave as guardian): 2 taps.
    await press(r, "child-more");
    expect(r.router.lastHref()).toBe(`/(tabs)/kids/${ID.c1}/more`);
  });
});

itIsAccessible(
  "[018 FR-013]",
  "child page with switcher, Next up and a sign-up",
  (v) => open(fullWorld(), v),
  { fontScale: LARGEST_TEXT },
);
