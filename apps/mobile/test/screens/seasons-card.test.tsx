/**
 * T012 [US1] Seasons card on the org page (`OrgPage`, route `@/app/(tabs)/admin/[orgId]/index`).
 * US1-1 (empty card + New season), US1-7 / FR-003 / FR-006 (status as text, order), FR-004 (counts),
 * SI-1 (order: backup-admin prompt, Seasons, Admins), SC-002 (org page -> season row -> divisions), SC-003 (two orgs),
 * SC-005 (accessible), navigation table (Admin tab tap leaves without asking).
 * Ids (plan Appendix A): org-seasons-card, org-seasons-empty, org-season-row, org-season-status, org-season-new,
 * org-seasons-archived-row; season page: season-division-row.
 */
import { describe, expect, it } from "@jest/globals";
import { SPORT_LABELS } from "@sm/domain";
import OrgPage from "@/app/(tabs)/admin/[orgId]/index";
import SeasonPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/index";
import { allText, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { aliceRow, pressRow, rowByLabel } from "../admin-fixtures";
import { renderApp } from "../render";
import {
  expectLeavesViaAdminTab,
  FALL27_ORDER,
  fullWorld,
  ORG1,
  ORG2,
  rowText,
  SEASONS,
  SID,
  seasonsWorld,
  testIdOrder,
} from "../seasons-support";

const open = (
  api = newApi(fullWorld()),
  extra: Record<string, unknown> = {},
  orgId: string = ORG1,
) => renderApp(<OrgPage />, { api, params: { orgId }, ...extra });

describe("[US1-1] no seasons yet", () => {
  const empty = () => newApi(seasonsWorld());

  it("shows 'Seasons', 'No seasons yet' and a New season button", async () => {
    const r = await open(empty());
    expect(r.queryByTestId("org-seasons-card")).not.toBeNull();
    expect(textOf(r.byTestId("org-seasons-card"))).toContain("Seasons");
    expect(textOf(r.byTestId("org-seasons-empty"))).toBe("No seasons yet");
    expect(textOf(r.byTestId("org-season-new"))).toContain("New season");
    expect(r.queryByTestId("org-season-row")).toBeNull();
    expect(r.queryByTestId("org-seasons-archived-row")).toBeNull();
  });

  it("New season opens the wizard", async () => {
    const r = await open(empty());
    await press(r, "org-season-new");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${ORG1}/seasons/new`);
  });

  it("keeps the org page's own focus: the org name heading", async () => {
    const r = await open(empty());
    expect(r.focus.testID()).toBe("org-name-heading");
  });
});

describe("[US1-7] [FR-003] [FR-004] [FR-006] the rows", () => {
  // Fixture (today 2027-08-10): Fall 2027 current from Aug 3, Fall 2027 Cheer current from Aug 1 (two at once),
  // Fall 2028 upcoming, Spring 2027 Flag ended May 15; Fall 2026 and Fall 2025 are archived (not on the card).
  // FR-006: current, upcoming, ended; start date descending inside a group.
  const ORDER = ["Fall 2027", "Fall 2027 Cheer", "Fall 2028", "Spring 2027 Flag"];

  it("lists the non-archived seasons: current (latest start first), then upcoming, then ended", async () => {
    const r = await open();
    const rows = r.view.getAllByTestId("org-season-row");
    expect(rows).toHaveLength(4);
    ORDER.forEach((name, i) => {
      expect(rowText(rows[i] as never)).toContain(name);
    });
    // "Fall 2027" must not be read as the prefix of "Fall 2027 Cheer": the first row has no "Cheer".
    expect(rowText(rows[0] as never)).not.toContain("Cheer");
  });

  it("each row names the season, sport, dates, status text and division count", async () => {
    const r = await open();
    const row = (re: RegExp) => rowText(rowByLabel(r, "org-season-row", re) as never);
    // Fall 2027: tackle, Aug 3 - Nov 14 2027, current, 5 divisions
    const fall27 = row(/Fall 2027(?! Cheer)/);
    expect(fall27).toContain(SPORT_LABELS.tackle_football);
    expect(fall27).toContain("Aug 3 – Nov 14, 2027");
    expect(fall27).toContain("Current");
    expect(fall27).toContain("5 divisions");
    // Fall 2027 Cheer: no divisions
    const cheer = row(/Cheer/);
    expect(cheer).toContain(SPORT_LABELS.cheer);
    expect(cheer).toContain("No divisions");
    expect(cheer).toContain("Aug 1 – Nov 20, 2027");
    // Fall 2028: across years? no, same year; upcoming
    const f28 = row(/Fall 2028/);
    expect(f28).toContain("Upcoming");
    expect(f28).toContain("No divisions");
    // Spring 2027 Flag: ended, 1 division
    const sp = row(/Spring 2027/);
    expect(sp).toContain(SPORT_LABELS.flag_football);
    expect(sp).toContain("Ended May 15, 2027");
    expect(sp).toContain("1 division");
    expect(sp).not.toContain("1 divisions");
  });

  it("status is text in its own element (never colour alone)", async () => {
    const r = await open();
    const texts = r.view.getAllByTestId("org-season-status").map((n) => textOf(n));
    expect(texts).toEqual(["Current", "Current", "Upcoming", "Ended May 15, 2027"]);
  });

  it("a row opens that season's page", async () => {
    const r = await open();
    await pressRow(r, "org-season-row", /Fall 2028/);
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${ORG1}/seasons/${SID.fall28}`);
  });

  it("archived seasons are not rows; 'Archived seasons (2)' opens the archive list", async () => {
    const r = await open();
    expect(allText(r)).not.toContain("Fall 2026");
    expect(allText(r)).not.toContain("Fall 2025");
    expect(textOf(r.byTestId("org-seasons-archived-row"))).toContain("Archived seasons (2)");
    await press(r, "org-seasons-archived-row");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${ORG1}/seasons/archived`);
  });

  it("no archived row when nothing is archived", async () => {
    const r = await open(newApi(seasonsWorld({ org1: [SEASONS.fall27()] })));
    expect(r.queryByTestId("org-seasons-archived-row")).toBeNull();
  });

  it("with seasons present the empty text is gone and New season is still offered", async () => {
    const r = await open();
    expect(r.queryByTestId("org-seasons-empty")).toBeNull();
    expect(r.queryByTestId("org-season-new")).not.toBeNull();
  });
});

describe("[SC-003] two organizations: each org page shows only its own seasons", () => {
  it("org 1 never shows Colts seasons", async () => {
    const r = await open();
    expect(allText(r)).not.toContain("Colts");
    expect(textOf(r.byTestId("org-seasons-archived-row"))).toContain("(2)");
  });

  it("org 2 shows its own season and its own archived count (1), none of org 1's", async () => {
    const r = await open(newApi(fullWorld()), {}, ORG2);
    const rows = r.view.getAllByTestId("org-season-row");
    expect(rows).toHaveLength(1);
    expect(rowText(rows[0] as never)).toContain("Colts Fall 2027");
    expect(textOf(r.byTestId("org-seasons-archived-row"))).toContain("Archived seasons (1)");
    expect(allText(r)).not.toContain("Spring 2027 Flag");
  });
});

describe("[SI-1] the card's place on the org page", () => {
  it("Seasons comes before Admins and Activity", async () => {
    const r = await open();
    const order = testIdOrder(r);
    const at = (id: string) => order.indexOf(id);
    expect(at("org-seasons-card")).toBeGreaterThan(-1);
    expect(at("org-seasons-card")).toBeLessThan(at("org-admins-card"));
    expect(at("org-seasons-card")).toBeLessThan(at("org-activity-card"));
  });

  it("with one admin the backup-admin prompt stays above the Seasons card", async () => {
    const r = await open(newApi(seasonsWorld({ chargersOver: { admins: [aliceRow] } })));
    const order = testIdOrder(r);
    expect(order.indexOf("org-backup-admin-card")).toBeGreaterThan(-1);
    expect(order.indexOf("org-backup-admin-card")).toBeLessThan(order.indexOf("org-seasons-card"));
    expect(order.indexOf("org-seasons-card")).toBeLessThan(order.indexOf("org-admins-card"));
  });
});

describe("[SC-002] one tap from the org page to a season's divisions", () => {
  it("tap the season row, and the season page lists that season's divisions in FR-008 order", async () => {
    const api = newApi(fullWorld());
    const org = await open(api);
    await pressRow(org, "org-season-row", /Fall 2027(?! Cheer)/);
    const href = org.router.lastHref() as string;
    expect(href).toBe(`/(tabs)/admin/${ORG1}/seasons/${SID.fall27}`);
    const m = /seasons\/([^/?]+)$/.exec(href);
    const page = await renderApp(<SeasonPage />, {
      api,
      params: { orgId: ORG1, seasonId: (m as RegExpExecArray)[1] as string },
    });
    const rows = page.view.getAllByTestId("season-division-row");
    expect(rows).toHaveLength(FALL27_ORDER.length);
    FALL27_ORDER.forEach((d, i) => {
      expect(rowText(rows[i] as never)).toContain(d.name);
    });
  });
});

describe("[FR-027]-style navigation: leaving the org page", () => {
  it("the Admin tab tap leaves without a dialog", async () => {
    await expectLeavesViaAdminTab(await open());
  });
});

itIsAccessibleLargest("[SC-005] [Constitution XI]", "org page with the Seasons card", (v) =>
  open(newApi(fullWorld()), v),
);
itIsAccessibleLargest("[SC-005] [Constitution XI]", "org page, no seasons", (v) =>
  open(newApi(seasonsWorld()), v),
);
