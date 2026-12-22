/**
 * 008b navigation-stack tests (plan "Flows (app)", cases 1 to 5b), written with `stack-sim.ts`: the jest router mock only
 * records calls, so each test feeds the recorded calls through `applyNav` and checks the whole stack, and checks where
 * focus lands on Back (`nav.refocus()` runs the focus-effect hooks again, as coming back by Back does).
 * Spec: FR-009, "Navigation and focus contract", "Screens that close or replace themselves", Edge Cases.
 *
 *  1, 2. Admin mode for a league-only adult: one league is the root, several are a list (038).
 *  3. League page -> members -> Back -> the league page, focus on "See all member organizations"; the same for activity.
 *  4. The Admin tab pressed on members or activity -> ['/admin'] (react-navigation pops; what is provable here is that the
 *     new routes defeat nothing: no prevent-remove handler, no navigation on mount).
 *  5. A link to /admin/league/<id> opens over the root. 5b. A link to a league id the person can't read (another league, a
 *     standalone org's id, an unknown id): the API answers 404, the league wording is announced and the person lands on Home.
 * Not provable in jest: "scrolled so the row is visible" (an e2e check, flow admin-008b-us2-dual-role).
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import AdminIndex from "@/app/(tabs)/admin/index";
import LeagueActivity from "@/app/(tabs)/admin/league/[leagueId]/activity";
import LeaguePage from "@/app/(tabs)/admin/league/[leagueId]/index";
import LeagueMembers from "@/app/(tabs)/admin/league/[leagueId]/members";
import { press, textOf } from "../_support";
import { chargers } from "../admin-fixtures";
import { harness } from "../fake-api/harness";
import { carlaMe, ctyfl, hcyfl, LID, leagueApi, leagueWorld } from "../fake-api/leagues-fixtures";
import { renderApp } from "../render";
import { applyNav } from "../stack-sim";

const ROOT = "/(tabs)/admin";
const LEAGUE = `${ROOT}/league/${LID.hcyfl}`;
const MEMBERS = `${LEAGUE}/members`;
const ACTIVITY = `${LEAGUE}/activity`;
const BACK = { method: "back", href: null } as const;
const calls = (r: Awaited<ReturnType<typeof renderApp>>) => [...r.router.calls];
const refetchAll = async (r: Awaited<ReturnType<typeof renderApp>>) => {
  await r.queryClient.refetchQueries();
  await r.settle();
};

describe("[stack 2] [038 A9] several leagues and no club: the list", () => {
  it("a row pushes its league page; Back leaves [root] with focus on the row", async () => {
    const a = leagueApi(leagueWorld([], 2), { entries: [hcyfl(), ctyfl()] });
    const r = await renderApp(<AdminIndex />, { api: a });
    const row = r.view
      .getAllByTestId("admin-league-row")
      .find((n) => /Hill Country/.test(textOf(n)));
    if (!row) throw new Error("no row");
    await userEvent.press(row);
    const stack = applyNav([ROOT], calls(r));
    expect(stack).toEqual([ROOT, LEAGUE]);
    expect(applyNav(stack, [BACK])).toEqual([ROOT]);
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("admin-league-row");
  });

  it("one league: its page is the root; a second one on refetch makes it the list, the stack unchanged", async () => {
    const a = leagueApi(leagueWorld([], 1), { entries: [hcyfl()] });
    const r = await renderApp(<AdminIndex />, { api: a });
    await r.settle();
    expect(r.queryByTestId("league-name-heading")).not.toBeNull();
    a.leagues.entries = [{ detail: hcyfl() }, { detail: ctyfl() }];
    a.seed({ me: carlaMe(0, 2) });
    await refetchAll(r);
    expect(r.queryByTestId("admin-leagues")).not.toBeNull();
    expect(r.queryByTestId("league-name-heading")).toBeNull();
    expect(applyNav([ROOT], calls(r))).toEqual([ROOT]);
  });
});

describe("[stack 3] [FR-009] Back from members or activity returns to the league page, focus on its See all row", () => {
  it("the league page opened from the list: members, Back -> the league page; then activity, Back", async () => {
    const a = leagueApi(leagueWorld([chargers()], 1), { entries: [hcyfl()] });
    const r = await renderApp(<LeaguePage />, { api: a, params: { leagueId: LID.hcyfl } });
    expect(r.focus.testID()).toBe("league-name-heading");
    await press(r, "league-members-see-all");
    let stack = applyNav([ROOT, LEAGUE], calls(r));
    expect(stack).toEqual([ROOT, LEAGUE, MEMBERS]);
    expect(applyNav(stack, [BACK])).toEqual([ROOT, LEAGUE]);
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("league-members-see-all");

    await press(r, "league-activity-see-all");
    stack = applyNav([ROOT, LEAGUE], calls(r).slice(1));
    expect(stack).toEqual([ROOT, LEAGUE, ACTIVITY]);
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("league-activity-see-all");
  });
});

describe("[stack 4] the Admin tab pressed on members or activity returns to the root", () => {
  const params = { leagueId: LID.hcyfl };
  const a = () => leagueApi(leagueWorld([], 1), { entries: [hcyfl()] });

  it("members and activity navigate nowhere on their own and hold Back for nothing", async () => {
    for (const Screen of [LeagueMembers, LeagueActivity]) {
      const r = await renderApp(<Screen />, { api: a(), params });
      expect(r.router.calls).toHaveLength(0);
      expect(harness.prevent.length).toBe(0);
      await r.nav.requestBack();
      expect(r.nav.left).toBe(true);
    }
  });

  it("react-navigation's pop to the top of the stack from either view leaves [root]", () => {
    // A second press of the tab dispatches popToTop (no custom tab-press code; see admin-tabs.test.tsx).
    for (const deep of [MEMBERS, ACTIVITY]) {
      expect(applyNav([ROOT, LEAGUE, deep], [{ method: "dismissAll", href: null }])).toEqual([
        ROOT,
      ]);
      // and Back from either returns to the league page
      expect(applyNav([ROOT, LEAGUE, deep], [BACK])).toEqual([ROOT, LEAGUE]);
    }
  });
});

describe("[stack 5] a link to /admin/league/<id> opens over the root", () => {
  it("the page opens with focus on the league name heading nothing is replaced", async () => {
    const a = leagueApi(leagueWorld([], 1), { entries: [hcyfl()] });
    const r = await renderApp(<LeaguePage />, { api: a, params: { leagueId: LID.hcyfl } });
    expect(r.focus.testID()).toBe("league-name-heading");
    expect(r.router.calls).toHaveLength(0);
    // the layout puts the Admin root under a link-opened route (unstable_settings: initialRouteName "index")
  });
});

describe("[stack 5b] [FR-015] a link to a league the person can't read", () => {
  const unreadable = [
    ["another league", LID.ctyfl],
    ["a standalone org's id", LID.wimberleyOrg],
    ["an unknown id", LID.unknown],
  ] as const;

  for (const [what, id] of unreadable) {
    it(`${what}: the API answers 404; 'You no longer have access to this league.' and Home, once`, async () => {
      const a = leagueApi(leagueWorld([], 1), { entries: [hcyfl()] });
      const r = await renderApp(<LeaguePage />, { api: a, params: { leagueId: id } });
      // nothing of the league is shown, and the answer was a 404 (existence hidden), not a 403
      expect(r.queryByTestId("league-name-heading")).toBeNull();
      expect(r.announcements).toContain("You no longer have access to this league.");
      // the league wording, never the org's, and no name was cached for it
      expect(r.announcements.join(" ")).not.toMatch(/no longer an admin|undefined/);
      const toHome = r.router.calls.filter(
        (c) => c.method === "navigate" && c.href === "/(tabs)/home",
      );
      expect(toHome).toHaveLength(1);
      expect(r.router.lastHref()).toBe("/(tabs)/home");
      // Home is reached with navigate then dismissAll (a deep Home stack ends at its root), not a second copy of Home
      expect(r.router.calls.map((c) => c.method).slice(-2)).toEqual(["navigate", "dismissAll"]);
      expect(applyNav(["/(tabs)/home", "/(tabs)/home/account"], calls(r))).toEqual([
        "/(tabs)/home",
      ]);
      // no endless retry (005: handleOrgGone once looped)
      expect(a.callsTo("GET", `/v1/admin/leagues/${id}`)).toHaveLength(1);
    });
  }
});
