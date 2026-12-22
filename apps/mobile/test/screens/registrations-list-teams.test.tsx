/**
 * [US2-AS1, FR-004, FR-011, SC-004, SC-007] The Registrations view with teams, filters and no-team counts
 * (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/index`, params `{ orgId, seasonId }`).
 * 039 (H-3): three filters with counts (All, No division, No team; a child with no division also has no team); children with no team come first in their division.
 * Data: `fake-api/rosters.ts` (SC-004: 38 registered, 9 with no team = 2 need a division + 3 in 3rd–4th + 4 in K–2nd).
 * Test ids: 009's registrations-heading, registrations-group-heading, registrations-row, registrations-show-all, plus
 * registrations-filter-all, -division and -none.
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

const metas = (r: RenderedApp) =>
  r.view.getAllByTestId("registrations-group-meta").map((n) => textOf(n));

describe("[US2-AS1, SC-004] [039 A1] the filters", () => {
  it("All (selected first), No division and No team, each with its count", async () => {
    const r = await open();
    expect(textOf(r.byTestId("registrations-filter-all"))).toContain("38");
    expect(textOf(r.byTestId("registrations-filter-division"))).toContain("2");
    expect(textOf(r.byTestId("registrations-filter-none"))).toContain("9");
    expect(sel(r, "registrations-filter-all")).toBe(true);
    expect(sel(r, "registrations-filter-none")).toBe(false);
  });
  it("No division lists only the children who need one", async () => {
    const r = await open();
    await press(r, "registrations-filter-division");
    expect(headings(r)).toEqual(["Needs a division"]);
    expect(rowTexts(r)).toHaveLength(2);
  });
  it.each(["division", "none"])("with nobody left under '%s' it says so", async (f) => {
    const api = rosterApi();
    api.ros.rows = api.ros.rows.filter((x) => x.divisionId !== null && x.teamId !== null);
    const r = await open(api);
    await press(r, `registrations-filter-${f}`);
    expect(r.queryByTestId("registrations-none-left")).not.toBeNull();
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

describe("[US2-AS1] [039 A2, A3] All", () => {
  const all = async () => {
    const r = await open();
    for (const n of r.view.queryAllByTestId("registrations-show-all")) await userEvent.press(n);
    await r.settle();
    return r;
  };
  it("Needs a division, then every division of the season in order", async () => {
    const r = await open();
    expect(headings(r)).toEqual(["Needs a division", "K–2nd", "3rd–4th", "5th", "6th", "7U"]);
  });
  it("a row shows the team, or that there is none, and 'Outside range' where it applies", async () => {
    const texts = rowTexts(await all());
    expect(texts.find((t) => t.includes("Leo Ortega"))).toContain("3rd–4th Gold");
    expect(texts.find((t) => t.includes("Isaiah Brown"))).toContain("No team");
    expect(texts.find((t) => t.includes("Ella Brooks"))).toMatch(/Outside range.*3rd–4th Navy/);
    expect(texts.filter((t) => t.includes("Outside range"))).toHaveLength(1);
  });
  it("children with no team come first in their division, so 'Show all' never hides one", async () => {
    const r = await open();
    const shown = rowTexts(r).filter((t) => t.includes("No team"));
    expect(shown).toHaveLength(7);
    const third = rowTexts(r).findIndex((t) => t.includes("Lily Tran"));
    expect(rowTexts(r)[third + 3]).not.toContain("No team");
  });
});

describe("[US2-AS1] No team", () => {
  const none = async (api = rosterApi()) => {
    const r = await open(api);
    await press(r, "registrations-filter-none");
    return r;
  };
  it("'Needs a division', then how many of each division have no team; divisions with none are hidden", async () => {
    const r = await none();
    expect(headings(r)).toEqual(["Needs a division", "K–2nd", "3rd–4th"]);
    expect(metas(r)[1]).toContain("4 of 12");
    expect(metas(r)[2]).toContain("3 of 14");
  });
  it("lists only the children on no team (9 rows)", async () => {
    const r = await none();
    const names = r.view
      .getAllByTestId("registrations-row")
      .map((n) => String(n.props.accessibilityLabel).split(",")[0]);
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
    expect(headings(r)).toEqual(["Needs a division", "K–2nd"]);
    expect(textOf(r.byTestId("registrations-filter-none"))).toContain("6");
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
    for (const id of ["all", "division", "none"].map((f) => `registrations-filter-${f}`)) {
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
