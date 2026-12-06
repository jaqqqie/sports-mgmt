/**
 * 010 navigation-stack and focus tests (plan "Navigation-stack tests" 1 to 11), written with `stack-sim.ts`: the jest router mock only records calls, so each
 * test feeds the recorded calls through `applyNav` and checks the whole stack; focus is read from `r.focus` (`nav.refocus()` runs the focus-effect hooks again, as
 * coming back by Back does). Each screen that closes or replaces itself, in every way it can be reached; Back must never land on a stale or removed page.
 * Spec: "Navigation and focus contract (new and changed views)", "Leaving controls".
 *
 *  1. [..., team T] + Add players + Add -> [..., team T] (no second team page); focus: the Roster heading.
 *  2. The same with Cancel.
 *  3. Team page -> a player's registration -> Back -> [..., team T]; focus: that player's row, or the Roster heading when the row is gone.
 *  4. Team page -> Add players -> the Admin tab pressed again -> ['/admin'] (no discard dialog; ticks go).
 *  5. Division page -> Assign -> a team: the stack is unchanged (the sheet is not a route); focus: the No team yet heading, or the Teams heading when the card is gone.
 *  6. Remove confirm: Cancel -> focus on that row's Remove; confirm -> focus on the Roster heading; stack unchanged.
 *  7. Assign sheet Cancel -> focus on the row's Assign.
 *  8. Add players gets a 404: the lost-access sentence is announced and back() leaves [..., team T].
 *  9. Team page -> a player's registration -> the Admin tab pressed again -> ['/admin'].
 * 10. Registrations with No team selected -> a registration -> Back: No team is still selected (screen state survives push/pop).
 * 11. A roster notice in Activity -> the child page -> Back -> Activity (useOriginBack).
 * Excluded from jest and tsc until T024 (cases 1-4, 6, 8, 9, 11) and T028-T030 (cases 5, 7, 10) land the screens.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { fireEvent, userEvent } from "@testing-library/react-native";
import { setFocusObserver } from "@/a11y/focus";
import Activity from "@/app/(tabs)/activity/index";
import DivisionPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/index";
import AddPlayers from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/add-players";
import TeamPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/index";
import RegistrationPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/[registrationId]";
import RegistrationsList from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/index";
import ChildProfile from "@/app/(tabs)/kids/[childId]/index";
import { getGoneNotice, setGoneNotice } from "@/features/admin/goneNotice";
import { newApi, press, textOf } from "../_support";
import { harness } from "../fake-api/harness";
import { REGID, type RosterApi, rosterApi, T } from "../fake-api/rosters";
import { aliceMe, c1AsAlice, ID, notice } from "../fixtures";
import { renderApp } from "../render";
import { G, ORG1, SID } from "../seasons-support";
import { applyNav } from "../stack-sim";

const ROOT = "/(tabs)/admin";
const ORG = `${ROOT}/${ORG1}`;
const SEASON = `${ORG}/seasons/${SID.fall27}`;
const DIVISION = `${SEASON}/divisions/${G.g34}`;
const TEAM = `${DIVISION}/teams/${T.navy}`;
const ADD = `${TEAM}/add-players`;
const LIST = `${SEASON}/registrations`;
const BACK = { method: "back", href: null } as const;
const REPRESS = { method: "dismissAll", href: null } as const;
const STACK = [ROOT, ORG, SEASON, DIVISION, TEAM];
const calls = (r: {
  router: { calls: ReadonlyArray<{ method: string; href: string | null }> };
}) => [...r.router.calls];
const params = (extra: Record<string, string> = {}) => ({
  orgId: ORG1,
  seasonId: SID.fall27,
  divisionId: G.g34,
  teamId: T.navy,
  ...extra,
});
const teamPage = (api: RosterApi = rosterApi()) =>
  renderApp(<TeamPage />, { api, params: params() });
const addPage = (api: RosterApi, extra: Record<string, unknown> = {}) =>
  renderApp(<AddPlayers />, { api, params: params(), ...extra });
/** A second `renderApp` takes over the focus observer, so a test that comes back to the first screen watches focus itself. */
const watchFocus = (): string[] => {
  const seen: string[] = [];
  setFocusObserver((node) => {
    const id = (node as { props?: { testID?: string } }).props?.testID;
    if (id) seen.push(id);
  });
  return seen;
};
const tick = async (r: Awaited<ReturnType<typeof renderApp>>, ...ids: string[]) => {
  for (const id of ids) await press(r, `add-players-row-${id}`);
};

describe("[stack 1] [US1-AS3] Add players + Add leaves the team page, not a second one", () => {
  it("[..., team T] + push Add players + Add -> [..., team T]; focus returns to the Roster heading", async () => {
    const api = rosterApi();
    const page = await teamPage(api);
    await press(page, "roster-add");
    const pageCalls = calls(page);
    const add = await addPage(api);
    await tick(add, REGID(12), REGID(13));
    await press(add, "add-players-submit");
    const stack = applyNav(STACK, [...pageCalls, ...calls(add)]);
    expect(stack).toEqual(STACK);
    expect(pageCalls.map((c) => c.href)).toEqual([ADD]);
    expect(add.announcements).toContain("Added 2 players to 3rd–4th Navy.");
    await add.view.unmount(); // the picker is popped
    const seen = watchFocus();
    await page.nav.refocus();
    expect(seen.at(-1)).toBe("roster-heading");
    // The page refetches when it is returned to; TanStack hands the answer over with setTimeout(0), which can land after the act
    // under load, so wait for it (the earlier read raced the timer).
    await page.settle();
    expect(textOf(page.byTestId("roster-heading"))).toBe("Roster · 7");
  });
});

describe("[stack 2] [US1-AS3] Cancel", () => {
  it("[..., team T] + Add players + Cancel -> [..., team T]; focus on the Roster heading; nothing saved", async () => {
    const api = rosterApi();
    const page = await teamPage(api);
    await press(page, "roster-add");
    const pageCalls = calls(page);
    const add = await addPage(api);
    await tick(add, REGID(12));
    await press(add, "add-players-cancel");
    expect(applyNav(STACK, [...pageCalls, ...calls(add)])).toEqual(STACK);
    expect(api.ros.requests).toEqual([]);
    await add.view.unmount();
    const seen = watchFocus();
    await page.nav.refocus();
    expect(seen.at(-1)).toBe("roster-heading");
    expect(textOf(page.byTestId("roster-heading"))).toBe("Roster · 5");
  });
});

describe("[stack 3] a player's registration and Back", () => {
  it("[..., team T] -> registration -> Back -> [..., team T]; focus on that player's row", async () => {
    const api = rosterApi();
    const page = await teamPage(api);
    await userEvent.press(page.byTestId(`roster-row-${REGID(3)}`));
    await page.settle();
    const stack = applyNav(STACK, calls(page));
    expect(stack).toEqual([...STACK, `${LIST}/${REGID(3)}?origin=team`]);
    expect(applyNav(stack, [BACK])).toEqual(STACK);
    await page.nav.refocus();
    expect(page.focus.testID()).toBe(`roster-row-${REGID(3)}`);
  });
  it("the row is gone when Back lands (the child was taken off meanwhile): focus on the Roster heading", async () => {
    const api = rosterApi();
    const page = await teamPage(api);
    await userEvent.press(page.byTestId(`roster-row-${REGID(3)}`));
    await page.settle();
    const row = api.ros.rows.find((x) => x.id === REGID(3));
    if (row) {
      row.teamId = null;
      row.version = 2;
    }
    await page.queryClient.refetchQueries();
    await page.settle();
    await page.nav.refocus();
    expect(page.queryByTestId(`roster-row-${REGID(3)}`)).toBeNull();
    expect(page.focus.testID()).toBe("roster-heading");
  });
});

describe("[stack 4] [Leaving controls] the Admin tab pressed on Add players", () => {
  it("[..., team T, Add players] -> ['/admin']; no discard dialog, no handler holds the screen; the ticks go without asking", async () => {
    const api = rosterApi();
    const page = await teamPage(api);
    await press(page, "roster-add");
    const pageCalls = calls(page);
    const add = await addPage(api);
    await tick(add, REGID(12));
    expect(add.queryByTestId("discard-dialog")).toBeNull();
    await add.nav.requestBack();
    expect(add.nav.left).toBe(true);
    expect(add.queryByTestId("discard-dialog")).toBeNull();
    const stack = applyNav(STACK, pageCalls);
    expect(stack).toEqual([...STACK, ADD]);
    expect(applyNav(stack, [REPRESS])).toEqual([ROOT]);
    expect(api.ros.requests).toEqual([]);
  });
});

describe("[stack 5] [US2-AS5] Assign saves without touching the stack", () => {
  it("[..., division] + Assign + a team -> [..., division]: the sheet is not a route; focus on the No team yet heading", async () => {
    const api = rosterApi();
    const r = await renderApp(<DivisionPage />, {
      api,
      params: { orgId: ORG1, seasonId: SID.fall27, divisionId: G.g34 },
    });
    await press(r, `division-assign-${REGID(13)}`);
    await press(r, `assign-sheet-team-${T.navy}`);
    expect(applyNav([ROOT, ORG, SEASON, DIVISION], calls(r))).toEqual([
      ROOT,
      ORG,
      SEASON,
      DIVISION,
    ]);
    expect(r.announcements).toContain("Zoe Martinez is on 3rd–4th Navy.");
    expect(r.queryByTestId("assign-sheet")).toBeNull();
    expect(r.focus.testID()).toBe("division-noteam-heading");
  });
  it("the last child assigned: the card is gone and focus moves to the Teams heading", async () => {
    const api = rosterApi();
    for (const x of api.ros.rows)
      if (x.divisionId === G.g34 && x.teamId === null && x.id !== REGID(14)) x.teamId = T.white;
    const r = await renderApp(<DivisionPage />, {
      api,
      params: { orgId: ORG1, seasonId: SID.fall27, divisionId: G.g34 },
    });
    await press(r, `division-assign-${REGID(14)}`);
    await press(r, `assign-sheet-team-${T.gold}`);
    expect(r.queryByTestId("division-noteam-card")).toBeNull();
    expect(r.focus.testID()).toBe("division-teams-heading");
  });
});

describe("[stack 6] Remove confirm on the team page", () => {
  it("Cancel: focus on that row's Remove; the stack is unchanged", async () => {
    const page = await teamPage();
    await press(page, `roster-remove-${REGID(1)}`);
    await press(page, "roster-remove-cancel");
    expect(page.focus.testID()).toBe(`roster-remove-${REGID(1)}`);
    expect(applyNav(STACK, calls(page))).toEqual(STACK);
  });
  it("confirm: focus on the Roster heading; the stack is unchanged", async () => {
    const page = await teamPage();
    await press(page, `roster-remove-${REGID(1)}`);
    await press(page, "roster-remove-confirm");
    expect(page.focus.testID()).toBe("roster-heading");
    expect(applyNav(STACK, calls(page))).toEqual(STACK);
  });
});

describe("[stack 7] the Assign sheet's Cancel", () => {
  it("focus returns to that row's Assign; nothing saved; stack unchanged", async () => {
    const api = rosterApi();
    const r = await renderApp(<DivisionPage />, {
      api,
      params: { orgId: ORG1, seasonId: SID.fall27, divisionId: G.g34 },
    });
    await press(r, `division-assign-${REGID(13)}`);
    expect(r.focus.testID()).toBe("assign-sheet-title");
    await press(r, "assign-sheet-cancel");
    expect(r.focus.testID()).toBe(`division-assign-${REGID(13)}`);
    expect(api.ros.requests).toEqual([]);
    expect(applyNav([ROOT, ORG, SEASON, DIVISION], calls(r))).toEqual([
      ROOT,
      ORG,
      SEASON,
      DIVISION,
    ]);
  });
});

describe("[stack 8] Add players loses registrations access", () => {
  it("the lost-access sentence is announced and back() leaves [..., team T]", async () => {
    const api = rosterApi();
    const page = await teamPage(api);
    await press(page, "roster-add");
    const pageCalls = calls(page);
    const add = await addPage(api);
    api.ros.noAccess = true;
    await tick(add, REGID(12));
    await press(add, "add-players-submit");
    expect(add.announcements).toContain(
      "You no longer have access to registrations for Boerne Youth Chargers.",
    );
    expect(applyNav(STACK, [...pageCalls, ...calls(add)])).toEqual(STACK);
    // [T050] and as visible text: on the team page it returns to, and in 009's gone notice (the org page's banner)
    expect(textOf(page.byTestId("team-page-notice"))).toBe(
      "You no longer have access to registrations for Boerne Youth Chargers.",
    );
    expect(getGoneNotice()).toBe(
      "You no longer have access to registrations for Boerne Youth Chargers.",
    );
    setGoneNotice(null);
  });
});

describe("[stack 12] Add players finds the team or its season archived", () => {
  it("[..., team T, Add players] + Add (409) -> [..., team T]; the team page shows the sentence and its Roster card is read-only", async () => {
    const api = rosterApi();
    const page = await teamPage(api);
    await press(page, "roster-add");
    const pageCalls = calls(page);
    const add = await addPage(api);
    await tick(add, REGID(12));
    api.ros.archivedSeason = true;
    await press(add, "add-players-submit");
    const said = "Nothing was saved. 3rd–4th Navy or its season was archived.";
    expect(add.announcements).toContain(said);
    expect(applyNav(STACK, [...pageCalls, ...calls(add)])).toEqual(STACK);
    expect(textOf(page.byTestId("team-page-notice"))).toBe(said);
    await page.queryClient.refetchQueries();
    await page.settle();
    expect(page.queryByTestId("roster-add")).toBeNull();
    expect(page.queryByTestId(`roster-remove-${REGID(1)}`)).toBeNull();
    expect(api.ros.rows.find((x) => x.id === REGID(12))?.teamId).toBeNull();
  });
});

describe("[stack 13] a player's registration removed from a team page", () => {
  it("[..., team T, registration] + Remove -> [..., team T] with back(); Registrations is never pushed; focus on the Roster heading, the row gone", async () => {
    const api = rosterApi();
    const page = await teamPage(api);
    await userEvent.press(page.byTestId(`roster-row-${REGID(3)}`));
    await page.settle();
    const pageCalls = calls(page);
    expect(pageCalls.at(-1)?.href).toContain("origin=team");
    const reg = await renderApp(<RegistrationPage />, {
      api,
      params: { orgId: ORG1, seasonId: SID.fall27, registrationId: REGID(3), origin: "team" },
    });
    await press(reg, "registration-remove");
    await press(reg, "registration-remove-confirm");
    expect(reg.router.calls.at(-1)?.method).toBe("back");
    expect(reg.router.hrefs()).toEqual([]);
    expect(applyNav(STACK, [...pageCalls, ...calls(reg)])).toEqual(STACK);
    await page.queryClient.refetchQueries();
    await page.settle();
    const seen = watchFocus(); // the second render took over the focus observer
    await page.nav.refocus();
    expect(page.queryByTestId(`roster-row-${REGID(3)}`)).toBeNull();
    expect(seen.at(-1)).toBe("roster-heading");
    expect(textOf(page.byTestId("roster-heading"))).toBe("Roster · 4");
  });
  it("opened from Registrations (no origin) it still leaves with dismissTo Registrations, as 009", async () => {
    const reg = await renderApp(<RegistrationPage />, {
      api: rosterApi(),
      params: { orgId: ORG1, seasonId: SID.fall27, registrationId: REGID(3) },
    });
    await press(reg, "registration-remove");
    await press(reg, "registration-remove-confirm");
    expect(reg.router.calls.at(-1)?.method).toBe("dismissTo");
  });
});

describe("[stack 9] a player's registration, then the Admin tab", () => {
  it("[..., team T, registration] -> ['/admin']", async () => {
    const page = await teamPage();
    await userEvent.press(page.byTestId(`roster-row-${REGID(3)}`));
    await page.settle();
    const stack = applyNav(STACK, calls(page));
    expect(stack.at(-1)).toBe(`${LIST}/${REGID(3)}?origin=team`);
    // The registration view holds nobody back: Back leaves at once, and the tab's re-press pops to the Admin root.
    const reg = await renderApp(<RegistrationPage />, {
      api: rosterApi(),
      params: { orgId: ORG1, seasonId: SID.fall27, registrationId: REGID(3) },
    });
    await reg.nav.requestBack();
    expect(reg.nav.left).toBe(true);
    expect(applyNav(stack, [REPRESS])).toEqual([ROOT]);
  });
});

describe("[stack 10] [US2-AS1] Registrations keeps its filter across a push and pop", () => {
  it("No team selected -> a registration -> Back: No team is still selected, and the list is still the filtered one", async () => {
    const api = rosterApi();
    const r = await renderApp(<RegistrationsList />, {
      api,
      params: { orgId: ORG1, seasonId: SID.fall27 },
    });
    expect(r.byTestId("registrations-filter-all").props.accessibilityState?.selected).toBe(true);
    await press(r, "registrations-filter-none");
    const first = r.view.getAllByTestId("registrations-row")[0];
    if (!first) throw new Error("no row under No team");
    await userEvent.press(first);
    await r.settle();
    const stack = applyNav([ROOT, ORG, SEASON, LIST], calls(r));
    expect(stack.at(-1)).toMatch(/\/registrations\/[0-9a-f-]{36}$/);
    expect(applyNav(stack, [BACK])).toEqual([ROOT, ORG, SEASON, LIST]);
    await r.nav.refocus();
    expect(r.byTestId("registrations-filter-none").props.accessibilityState?.selected).toBe(true);
    expect(r.byTestId("registrations-filter-all").props.accessibilityState?.selected).toBe(false);
    expect(textOf(r.byTestId("registrations-total"))).toBe("38 registered · 9 have no team");
  });
});

describe("[stack 10b] [T054] Registrations keeps its scroll offset with the filter", () => {
  it("scrolled with No team selected -> a registration -> Back: the same list is kept, never scrolled by the page, No team still selected", async () => {
    const r = await renderApp(<RegistrationsList />, {
      api: rosterApi(),
      params: { orgId: ORG1, seasonId: SID.fall27 },
    });
    await press(r, "registrations-filter-none");
    const list = r.view.getByTestId("screen").children[0];
    fireEvent.scroll(list as never, {
      nativeEvent: {
        contentOffset: { y: 420 },
        contentSize: { height: 2000, width: 390 },
        layoutMeasurement: { height: 844, width: 390 },
      },
    });
    const scrollTo = jest.fn();
    for (const ref of harness.scrollRefs)
      (ref.current as { scrollTo?: unknown }).scrollTo = scrollTo;
    const first = r.view.getAllByTestId("registrations-row")[0];
    if (!first) throw new Error("no row under No team");
    await userEvent.press(first);
    await r.settle();
    await r.nav.refocus();
    expect(r.view.getByTestId("screen").children[0]).toBe(list);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(r.byTestId("registrations-filter-none").props.accessibilityState?.selected).toBe(true);
  });
});

describe("[stack 11] [US4-AS2] a roster notice in Activity opens the child page; Back returns to Activity", () => {
  const ACTIVITY = "/(tabs)/activity";
  const putOn = () =>
    notice({
      id: ID.notice1,
      kind: "registration_team_put_on" as never,
      audience: "guardian",
      organizationId: null,
      childId: ID.c1,
      params: {
        orgName: "Boerne Youth Chargers",
        seasonName: "Fall 2027",
        childFirstName: "Sam",
        teamName: "3rd–4th Navy",
      } as never,
      target: { type: "child", childId: ID.c1 },
    });
  it("the row reads the notice sentence, pushes the child page; its Back reads 'Back to Activity' and ends in Activity", async () => {
    const api = newApi({
      me: aliceMe,
      children: [c1AsAlice()],
      notices: [putOn()],
      activity: { [ID.c1]: [] },
    });
    const act = await renderApp(<Activity />, { api });
    expect(textOf(act.byTestId(`notice-row-${ID.notice1}`))).toContain(
      "Boerne Youth Chargers put Sam on 3rd–4th Navy for Fall 2027.",
    );
    await press(act, `notice-row-${ID.notice1}`);
    expect(act.router.lastHref()).toBe(`/(tabs)/kids/${ID.c1}`);
    const child = await renderApp(<ChildProfile />, { api, params: { childId: ID.c1 } });
    await press(child, "back-to-activity");
    await child.nav.requestBack();
    expect(child.router.hrefs().filter((h) => h === ACTIVITY)).toHaveLength(1);
  });
  it("[T054] a roster notice about a child you can no longer see opens only the notice", async () => {
    const api = newApi({
      me: aliceMe,
      notices: [{ ...putOn(), target: { type: "none" } } as never],
    });
    const act = await renderApp(<Activity />, { api });
    await press(act, `notice-row-${ID.notice1}`);
    expect(act.router.lastHref()).toBe(`/(tabs)/activity/${ID.notice1}`);
    expect(act.router.hrefs().some((h) => h.includes("/kids/"))).toBe(false);
  });
});
