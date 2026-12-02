/**
 * T012 [US3] Archived seasons list (`@/app/(tabs)/admin/[orgId]/seasons/archived`, params `{ orgId }`).
 * US3-4 (the list, rows open the read-only season page), SI-12 (start date descending, then name), SC-003 (two orgs),
 * navigation table (focus the title), Admin tab tap leaves.
 * Ids (Appendix A): archived-seasons-title, archived-season-row.
 */
import { describe, expect, it } from "@jest/globals";
import { queryKeys } from "@/api/keys";
import Archived from "@/app/(tabs)/admin/[orgId]/seasons/archived";
import { allText, itIsAccessibleLargest, newApi, textOf } from "../_support";
import { pressRow } from "../admin-fixtures";
import { renderApp } from "../render";
import {
  expectLeavesViaAdminTab,
  expectNoLongerAdmin,
  fullWorld,
  loseAdminAccess,
  ORG1,
  ORG2,
  rowText,
  SID,
  season,
  seasonsPath,
  seasonsWorld,
} from "../seasons-support";

const open = (
  api = newApi(fullWorld()),
  extra: Record<string, unknown> = {},
  orgId: string = ORG1,
) => renderApp(<Archived />, { api, params: { orgId }, ...extra });

describe("[US3-4] the archive list", () => {
  it("focuses the title 'Archived seasons'", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("archived-seasons-title");
    expect(textOf(r.byTestId("archived-seasons-title"))).toBe("Archived seasons");
  });

  it("lists archived seasons only, newest start first, each with name, dates and division count", async () => {
    const r = await open();
    const rows = r.view.getAllByTestId("archived-season-row");
    expect(rows).toHaveLength(2);
    expect(rowText(rows[0] as never)).toContain("Fall 2026");
    expect(rowText(rows[0] as never)).toContain("Aug 4 – Nov 15, 2026");
    expect(rowText(rows[0] as never)).toContain("2 divisions");
    expect(rowText(rows[1] as never)).toContain("Fall 2025");
    expect(rowText(rows[1] as never)).toContain("1 division");
    for (const live of ["Fall 2027", "Fall 2028", "Spring 2027"])
      expect(allText(r)).not.toContain(live);
  });

  it("[SI-12] two archived seasons with the same start date are ordered by name, ignoring case", async () => {
    const a = season({
      id: SID.fall26,
      name: "b-team season",
      archived: { at: "2026-12-01T12:00:00.000Z", by: null },
    });
    const b = season({
      id: SID.fall25,
      name: "A-team season",
      archived: { at: "2026-12-01T12:00:00.000Z", by: null },
    });
    const r = await open(newApi(seasonsWorld({ org1: [a, b] })));
    const rows = r.view.getAllByTestId("archived-season-row");
    expect(rowText(rows[0] as never)).toContain("A-team season");
    expect(rowText(rows[1] as never)).toContain("b-team season");
  });

  it("[SC-003] org 1 never lists Colts' archived season; org 2 lists only its own", async () => {
    const r1 = await open();
    expect(allText(r1)).not.toContain("Colts");
    const r2 = await open(newApi(fullWorld()), {}, ORG2);
    const rows = r2.view.getAllByTestId("archived-season-row");
    expect(rows).toHaveLength(1);
    expect(rowText(rows[0] as never)).toContain("Colts Fall 2026");
    expect(allText(r2)).not.toContain("Fall 2025");
  });

  it("a row opens the read-only season page", async () => {
    const r = await open();
    await pressRow(r, "archived-season-row", /Fall 2025/);
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${ORG1}/seasons/${SID.fall25}`);
  });
});

describe("[nav] leaving the list", () => {
  it("Back leaves (nothing to discard)", async () => {
    const r = await open();
    await r.nav.requestBack();
    expect(r.nav.left).toBe(true);
  });

  it("the Admin tab tap leaves without a dialog", async () => {
    await expectLeavesViaAdminTab(await open());
  });
});

describe("[T085] a stale list catches up", () => {
  it("refetches when the list regains focus", async () => {
    const api = newApi(fullWorld());
    const r = await open(api);
    const before = api.callsTo("GET", `${seasonsPath()}/archived`).length;
    await r.nav.refocus();
    await r.settle();
    expect(api.callsTo("GET", `${seasonsPath()}/archived`).length).toBe(before + 1);
  });
});

describe("[Audit] no longer an admin", () => {
  it("a 404 says so and goes to Kids", async () => {
    const api = newApi(fullWorld());
    const r = await open(api);
    await loseAdminAccess(r, api, queryKeys.archivedSeasons(ORG1));
    expectNoLongerAdmin(r);
  });
});

itIsAccessibleLargest("[SC-005] [Constitution XI]", "archived seasons", (v) =>
  open(newApi(fullWorld()), v),
);
