/**
 * 008b H3, the Admin root with League and Organizations sections: `@/app/(tabs)/admin/orgs` (015: the Admin root moved off the Manage root, which shows My teams for a coach)`.
 * Spec: FR-009, US2 scenarios 1, 2 and 6, "Navigation and focus contract" (Admin root rows), "Wording (app)" (contracts/api.md),
 * plan "Flows (app)" (render only after both queries settle: risk R6).
 * Ids (contracts/api.md wording table): admin-orgs-title (focus, as today), admin-leagues-heading, admin-orgs-heading,
 * admin-league-row (one per league; its text holds the name and the second line), admin-org-row, admin-org-list.
 */
import { describe, expect, it } from "@jest/globals";
import { queryKeys } from "@/api/keys";
import AdminRoot from "@/app/(tabs)/admin/orgs";
import { allText, itIsAccessible, press, textOf } from "../_support";
import { AID, chargers, colts } from "../admin-fixtures";
import {
  CTYFL_NAME,
  ctyfl,
  emptyLeague,
  HCYFL_NAME,
  hcyfl,
  LID,
  leagueApi,
  leagueWorld,
} from "../fake-api/leagues-fixtures";
import { renderApp } from "../render";

const orgsOf = (...o: ReturnType<typeof chargers>[]) => o;
/** The Chargers moved out of any league (US2-6): no second line. */
const standaloneChargers = () => chargers({ league: null });

const open = (a: ReturnType<typeof leagueApi>, extra: Record<string, unknown> = {}) =>
  renderApp(<AdminRoot />, { api: a, ...extra });
const rowTexts = (r: Awaited<ReturnType<typeof open>>, id: string) =>
  r.view.queryAllByTestId(id).map((n) => textOf(n));

// The shared Chargers fixture names its league "HCYFL"; here that league is HCYFL (its full name), so the org row's second line matches.
const chargersInHcyfl = () => chargers({ league: { id: AID.league, name: HCYFL_NAME } });
const dual = () => leagueApi(leagueWorld(orgsOf(chargersInHcyfl()), 1), { entries: [hcyfl()] });
const twoLeaguesTwoOrgs = () =>
  leagueApi(leagueWorld(orgsOf(chargers(), colts()), 2), { entries: [hcyfl(), ctyfl()] });

describe("[US2-AS1] [FR-009] a league admin who is also an org admin: both sections", () => {
  it("shows the title Admin, then League with one row, then Organizations with one row", async () => {
    const r = await open(dual());
    expect(r.focus.testID()).toBe("admin-orgs-title");
    const text = allText(r);
    expect(textOf(r.byTestId("admin-orgs-title"))).toBe("Admin");
    expect(textOf(r.byTestId("admin-leagues-heading"))).toBe("League");
    expect(textOf(r.byTestId("admin-orgs-heading"))).toBe("Organizations");
    // League first, then Organizations (rows included).
    expect(text.indexOf("League")).toBeLessThan(text.indexOf("Organizations"));
    const leagues = rowTexts(r, "admin-league-row");
    expect(leagues).toHaveLength(1);
    // contracts/api.md Wording: second line `<roleLabels joined by ", "> · <count>`; 4 members = "4 member organizations".
    expect(leagues[0]).toContain(HCYFL_NAME);
    expect(leagues[0]).toContain("League admin · 4 member organizations");
    const orgs = rowTexts(r, "admin-org-row");
    expect(orgs).toHaveLength(1);
    expect(orgs[0]).toContain("Boerne Youth Chargers");
    // US2-AS1: the org row's second line is its league's name, as today.
    expect(orgs[0]).toContain(HCYFL_NAME);
  });

  it("the old line 'Choose an organization.' is gone", async () => {
    const r = await open(twoLeaguesTwoOrgs());
    expect(allText(r)).not.toContain("Choose an organization.");
  });

  it("a league row opens the league page; an org row opens the org page", async () => {
    const a = dual();
    const r = await open(a);
    await press(r, "admin-league-row");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/league/${LID.hcyfl}`);
    await press(r, "admin-org-row");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${AID.org1}`);
  });

  it("[US2-AS6] after the org leaves the league its row has no second line and the league row counts 3", async () => {
    const without = hcyfl({
      members: hcyfl().members.filter((m) => m.name !== "Boerne Youth Chargers"),
    });
    const a = leagueApi(leagueWorld(orgsOf(standaloneChargers()), 1), { entries: [without] });
    const r = await open(a);
    const orgRow = rowTexts(r, "admin-org-row")[0] ?? "";
    expect(orgRow).toContain("Boerne Youth Chargers");
    expect(orgRow).not.toContain(HCYFL_NAME);
    expect(rowTexts(r, "admin-league-row")[0]).toContain("League admin · 3 member organizations");
  });
});

describe("[US2-AS2] [FR-009] one page as root, or the sectioned list", () => {
  it("[020] exactly one league and no org: the list with its one League row (never the league page drawn in place)", async () => {
    const a = leagueApi(leagueWorld([], 1), { entries: [hcyfl()] });
    const r = await open(a);
    expect(r.focus.testID()).toBe("admin-orgs-title");
    expect(r.queryByTestId("admin-leagues-heading")).not.toBeNull();
    expect(r.queryByTestId("league-name-heading")).toBeNull();
    expect(allText(r)).toContain(HCYFL_NAME);
  });

  it("[020] exactly one org and no league: the list with its one row", async () => {
    const a = leagueApi(leagueWorld(orgsOf(chargers()), 0), { entries: [] });
    const r = await open(a);
    expect(r.focus.testID()).toBe("admin-orgs-title");
    expect(r.queryByTestId("org-name-heading")).toBeNull();
    expect(r.queryByTestId("admin-leagues-heading")).toBeNull();
  });

  it("one league and one org: two in total, so the sectioned list", async () => {
    const r = await open(dual());
    expect(r.queryByTestId("league-name-heading")).toBeNull();
    expect(r.queryByTestId("org-name-heading")).toBeNull();
  });

  it("two leagues and no org: the heading reads Leagues, alphabetical, and no Organizations section", async () => {
    const a = leagueApi(leagueWorld([], 2), { entries: [hcyfl(), ctyfl()] });
    const r = await open(a);
    expect(textOf(r.byTestId("admin-leagues-heading"))).toBe("Leagues");
    expect(r.queryByTestId("admin-orgs-heading")).toBeNull();
    const names = rowTexts(r, "admin-league-row");
    expect(names).toHaveLength(2);
    // Central Texas sorts before Hill Country.
    expect(names[0]).toContain(CTYFL_NAME);
    expect(names[1]).toContain(HCYFL_NAME);
    // CTYFL has one member: "1 member organization" (singular).
    expect(names[0]).toContain("League admin · 1 member organization");
  });

  it("no league, two orgs: no League section, Organizations alphabetical", async () => {
    const a = leagueApi(leagueWorld(orgsOf(colts(), chargers()), 0), { entries: [] });
    const r = await open(a);
    expect(r.queryByTestId("admin-leagues-heading")).toBeNull();
    expect(textOf(r.byTestId("admin-orgs-heading"))).toBe("Organizations");
    const orgs = rowTexts(r, "admin-org-row");
    expect(orgs[0]).toContain("Boerne Youth Chargers");
    expect(orgs[1]).toContain("Comfort Colts");
  });

  it("nothing at all: today's short explanation, not a blank page", async () => {
    const a = leagueApi(leagueWorld([], 0), { entries: [] });
    const r = await open(a);
    expect(r.queryByTestId("admin-orgs-empty")).not.toBeNull();
  });
});

describe("[Wording] the league row's second line", () => {
  it("a league with no members reads 'No member organizations'", async () => {
    const a = leagueApi(leagueWorld(orgsOf(chargers()), 1), { entries: [emptyLeague()] });
    const r = await open(a);
    expect(rowTexts(r, "admin-league-row")[0]).toContain("League admin · No member organizations");
  });

  it("several role labels are joined by a comma and a space (labels are data, never keys)", async () => {
    const a = leagueApi(leagueWorld(orgsOf(chargers()), 1), {
      entries: [{ detail: hcyfl(), roleLabels: ["League admin", "Commissioner"] }],
    });
    const r = await open(a);
    expect(rowTexts(r, "admin-league-row")[0]).toContain(
      "League admin, Commissioner · 4 member organizations",
    );
  });
});

describe("[R6] [FR-009] the root renders only after both lists have settled", () => {
  it("while the league list is pending it shows neither the single org's page nor a half list", async () => {
    const a = leagueApi(leagueWorld(orgsOf(chargers()), 1), { entries: [hcyfl()] });
    const release = a.holdLeagueList();
    const r = await open(a);
    // The org list came back with one org; without waiting, the org page would flash as the root.
    expect(r.queryByTestId("org-name-heading")).toBeNull();
    expect(a.callsTo("GET", `/v1/admin/orgs/${AID.org1}`).length).toBe(0);
    expect(r.queryByTestId("admin-org-row")).toBeNull();
    release();
    await r.settle();
    expect(r.queryByTestId("admin-league-row")).not.toBeNull();
    expect(r.queryByTestId("admin-org-row")).not.toBeNull();
    expect(a.callsTo("GET", `/v1/admin/orgs/${AID.org1}`).length).toBe(0);
  });
});

describe("states", () => {
  it("a 403 mfa_required on the league list invalidates the MFA status (the gate returns)", async () => {
    const a = dual();
    a.fail("GET", "/v1/admin/leagues", { status: 403, code: "mfa_required" }, Infinity);
    const r = await open(a);
    expect(a.callsTo("GET", "/v1/admin/leagues")).toHaveLength(1);
    r.queryClient.setQueryData(queryKeys.mfa, { adminOrgCount: 1, adminLeagueCount: 1 });
    await r.queryClient.refetchQueries({ queryKey: queryKeys.adminLeagues });
    await r.settle();
    expect(r.queryClient.getQueryState(queryKeys.mfa)?.isInvalidated).toBe(true);
  });

  it("offline: banner with Retry, then the list", async () => {
    const a = twoLeaguesTwoOrgs();
    a.setOffline(true);
    const r = await open(a);
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
    a.setOffline(false);
    await press(r, "banner-retry");
    // two leagues in this world: `queryByTestId` would throw on the second match
    expect(r.view.queryAllByTestId("admin-league-row")).toHaveLength(2);
  });
});

const sectioned = (a: ReturnType<typeof leagueApi>) => async (v: Record<string, unknown>) => {
  const r = await open(a, v);
  // the sectioned list is what is checked, not the org page that stands in for it today
  expect(r.view.queryAllByTestId("admin-league-row").length).toBeGreaterThan(0);
  return r;
};
itIsAccessible("[FR-026] [SC-007]", "admin root, League and Organizations", sectioned(dual()));
itIsAccessible(
  "[FR-026] [SC-007]",
  "admin root, two leagues and two orgs",
  sectioned(twoLeaguesTwoOrgs()),
);
