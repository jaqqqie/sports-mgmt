/**
 * [US2-AS1, FR-004, FR-011, SC-004, SC-007] The Registrations view with teams, filters and no-team counts
 * (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/index`, params `{ orgId, seasonId }`).
 * Wording (contracts/api.md "Wording"): heading line `<total> registered · <n> have no team` (`· …` omitted at 0; registrations needing a division count as having no team);
 * filters `All · <total>` (selected first), `No team · <n>`; All: a placed row's first line `<First Last> · <gradeLine> · <team or "No team">` [+ ` · Outside range`], second line as 009
 * (guardians · date); No team: 009's `Needs a division · <n>` group, then `<division> · <n> of <m> have no team` per division with any, the others hidden;
 * 009's order, "Outside range" and `Show all <n>` kept. (Spec US2-1's example puts the date on the first line; the contract's second line is what the tests pin.)
 * Data: `fake-api/rosters.ts` (SC-004: 38 registered, 9 with no team = 2 need a division + 3 in 3rd–4th + 4 in K–2nd).
 * Test ids: 009's registrations-season-heading, registrations-total, registrations-group-heading, registrations-row, registrations-show-all, plus
 * registrations-filter-all and registrations-filter-none.
 * Excluded from jest and tsc until T030 lands the filters.
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import List from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/index";
import type { RenderedApp } from "../_helpers";
import { allText, itIsAccessibleLargest, press, textOf } from "../_support";
import { type RosterApi, rosterApi, T } from "../fake-api/rosters";
import { renderApp } from "../render";
import { G, ORG1, SID } from "../seasons-support";

const open = (api: RosterApi = rosterApi(), extra: Record<string, unknown> = {}) =>
  renderApp(<List />, { api, params: { orgId: ORG1, seasonId: SID.fall27 }, ...extra });
const headings = (r: RenderedApp) =>
  r.view.getAllByTestId("registrations-group-heading").map((n) => textOf(n));
const rowTexts = (r: RenderedApp) =>
  r.view.queryAllByTestId("registrations-row").map((n) => textOf(n));
const sel = (r: RenderedApp, id: string) =>
  (r.byTestId(id).props.accessibilityState as { selected?: boolean } | undefined)?.selected;

describe("[US2-AS1, SC-004] the heading line and the filters", () => {
  it("focuses the season heading; '38 registered · 9 have no team'", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("registrations-season-heading");
    expect(textOf(r.byTestId("registrations-total"))).toBe("38 registered · 9 have no team");
  });
  it("'· … have no team' is omitted when every registration has a team", async () => {
    const api = rosterApi();
    api.ros.rows = api.ros.rows.filter((x) => x.divisionId !== null);
    for (const x of api.ros.rows) if (x.teamId === null) x.teamId = T.white; // the fake counts by teamId only
    const r = await open(api);
    expect(textOf(r.byTestId("registrations-total"))).toBe("36 registered");
  });
  it("two filters: 'All · 38' (selected first) and 'No team · 9'", async () => {
    const r = await open();
    expect(textOf(r.byTestId("registrations-filter-all"))).toBe("All · 38");
    expect(textOf(r.byTestId("registrations-filter-none"))).toBe("No team · 9");
    expect(sel(r, "registrations-filter-all")).toBe(true);
    expect(sel(r, "registrations-filter-none")).toBe(false);
  });
  it("tapping No team selects it and All is no longer selected", async () => {
    const r = await open();
    await press(r, "registrations-filter-none");
    expect(sel(r, "registrations-filter-none")).toBe(true);
    expect(sel(r, "registrations-filter-all")).toBe(false);
    await press(r, "registrations-filter-all");
    expect(sel(r, "registrations-filter-all")).toBe(true);
  });
});

describe("[US2-AS1] All: each placed row adds its team or 'No team'", () => {
  it("the groups and their order are 009's: Needs a division, then every division of the season, each '<division> · N'", async () => {
    const r = await open();
    expect(headings(r)).toEqual([
      "Needs a division · 2",
      "K–2nd · 12",
      "3rd–4th · 14",
      "5th · 10",
      "6th · 0",
      "7U · 0",
    ]);
  });
  it("first line '<First Last> · <gradeLine> · <team>'; the second line is still guardians · date", async () => {
    const r = await open();
    for (const n of r.view.queryAllByTestId("registrations-show-all")) await userEvent.press(n); // groups over 5 rows show their first 5
    await r.settle();
    const texts = rowTexts(r);
    const leo = texts.find((t) => t.startsWith("Leo Ortega"));
    expect(leo).toContain("Leo Ortega · Grade 3 · 3rd–4th Gold");
    expect(leo).toContain("Priya Ortega, Sam Ortega");
    expect(leo).toMatch(/May 21/);
  });
  it("a child on no team reads '… · No team'; 'Outside range' stays: 'Ella Brooks · Grade 2 · 3rd–4th Navy · Outside range'", async () => {
    const api = rosterApi();
    const r = await open(api);
    for (const n of r.view.queryAllByTestId("registrations-show-all")) await userEvent.press(n);
    await r.settle();
    const texts = rowTexts(r);
    expect(texts.find((t) => t.startsWith("Isaiah Brown"))).toContain(
      "Isaiah Brown · Grade 3 · No team",
    );
    expect(texts.find((t) => t.startsWith("Ella Brooks"))).toContain(
      "Ella Brooks · Grade 2 · 3rd–4th Navy · Outside range",
    );
    expect(texts.filter((t) => t.includes("Outside range"))).toHaveLength(1);
  });
  it("Needs a division rows show no team (they cannot be on one)", async () => {
    const r = await open();
    const mia = rowTexts(r).find((t) => t.startsWith("Mia Castillo"));
    expect(mia).toBeDefined();
    expect(mia).not.toContain("No team");
  });
});

describe("[US2-AS1] No team", () => {
  const none = async (api = rosterApi()) => {
    const r = await open(api);
    await press(r, "registrations-filter-none");
    return r;
  };
  it("'Needs a division · 2' as in 009, then '<division> · N of M have no team' for each division with any; the others are hidden", async () => {
    const r = await none();
    expect(headings(r)).toEqual([
      "Needs a division · 2",
      "K–2nd · 4 of 12 have no team",
      "3rd–4th · 3 of 14 have no team",
    ]);
    expect(allText(r)).not.toMatch(/5th ·|6th ·|7U ·/);
  });
  it("lists only the children on no team (9 rows)", async () => {
    const r = await none();
    const names = rowTexts(r).map((t) => t.match(/^[A-Za-z]+ [A-Za-z]+/)?.[0]);
    expect(names).toHaveLength(9);
    expect(names).toEqual(
      expect.arrayContaining([
        "Isaiah Brown",
        "Zoe Martinez",
        "Lily Tran",
        "Kai Park",
        "Mia Castillo",
        "Jack Wu",
      ]),
    );
    expect(names).not.toContain("Leo Ortega");
    expect(names).not.toContain("Ava Nguyen");
  });
  it("a division where every child has a team is hidden: put 3rd–4th's three on a team and it leaves the list", async () => {
    const api = rosterApi();
    for (const x of api.ros.rows)
      if (x.divisionId === G.g34 && x.teamId === null) x.teamId = T.white;
    const r = await none(api);
    expect(headings(r)).toEqual(["Needs a division · 2", "K–2nd · 4 of 12 have no team"]);
    expect(textOf(r.byTestId("registrations-filter-none"))).toBe("No team · 6");
  });
  it("a row still opens its registration", async () => {
    const r = await none();
    const row = r.view.getAllByTestId("registrations-row")[0];
    if (!row) throw new Error("no row");
    await userEvent.press(row);
    await r.settle();
    expect(r.router.lastHref()).toMatch(/\/registrations\/[0-9a-f-]{36}$/);
  });
});

describe("[FR-011, FR-014] nothing beyond 009's admin view plus the team", () => {
  it("no birth date, phone or email in either filter", async () => {
    const r = await open();
    await press(r, "registrations-filter-none");
    expect(allText(r)).not.toMatch(/2018|\+1415|\(415\)|@example/);
  });
});

describe("[SC-007] accessibility", () => {
  it("the filters expose selected and read as buttons or tabs with their count", async () => {
    const r = await open();
    for (const id of ["registrations-filter-all", "registrations-filter-none"]) {
      const n = r.byTestId(id);
      expect(["button", "tab", "radio"]).toContain(n.props.accessibilityRole ?? n.props.role);
      expect(typeof (n.props.accessibilityState as { selected?: boolean }).selected).toBe(
        "boolean",
      );
    }
  });
  it("group headings are headers", async () => {
    const r = await open();
    for (const h of r.view.getAllByTestId("registrations-group-heading"))
      expect(["header", "heading"]).toContain(h.props.accessibilityRole ?? h.props.role);
  });
  itIsAccessibleLargest("[SC-007]", "Registrations with the No team filter", async (o) => {
    const r = await renderApp(<List />, {
      api: rosterApi(),
      params: { orgId: ORG1, seasonId: SID.fall27 },
      ...o,
    });
    await press(r, "registrations-filter-none");
    return r;
  });
});
