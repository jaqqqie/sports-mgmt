/**
 * T012 [US1] [US3] Season page (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/index`, params `{ orgId, seasonId }`).
 * US1-4/5 (division rows, wording, order FR-008), FR-009 (30 cap), US3-4/5 (archive, restore, delete rules, SI-6, SI-11),
 * Edge (removed while open: 410 -> announcement + org page), navigation table (focus the season name heading).
 * Ids (Appendix A): season-name-heading, season-meta, season-status, season-asof, season-archived-banner,
 * season-divisions-card, season-divisions-empty, season-division-row, season-add-division, season-division-limit,
 * season-edit, season-archive, season-archive-confirm, season-restore, season-delete, season-delete-confirm, season-error.
 */
import { describe, expect, it } from "@jest/globals";
import { queryKeys } from "@/api/keys";
import Page from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/index";
import { adminApi } from "@/features/admin/adminApi";
import { allText, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { pressRow } from "../admin-fixtures";
import { renderApp } from "../render";
import {
  controls,
  DID,
  division,
  expectLeavesViaAdminTab,
  expectNoLongerAdmin,
  FALL27_ORDER,
  fullWorld,
  G,
  loseAdminAccess,
  ORG1,
  removeMeFromOrg,
  rowText,
  SEASONS,
  SID,
  season,
  seasonsPath,
  seasonsWorld,
  TID,
  team,
  teamsWorld,
  thirtyDivisions,
} from "../seasons-support";

const open = (seasonId: string = SID.fall27, api = newApi(fullWorld()), extra = {}) =>
  renderApp(<Page />, { api, params: { orgId: ORG1, seasonId }, ...extra });
const ORG_HREF = `/(tabs)/admin/${ORG1}`;
const at = (...p: string[]) => `${seasonsPath()}/${p.join("/")}`;
const reachedOrgPage = (r: Awaited<ReturnType<typeof open>>) =>
  r.router.wentBack() || r.router.hrefs().includes(ORG_HREF);

describe("[US1-4] [US1-5] what the page shows", () => {
  it("focuses the season name heading, which reads the name", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("season-name-heading");
    expect(textOf(r.byTestId("season-name-heading"))).toBe("Fall 2027");
  });

  it("shows sport, date range, status text and 'Grades and ages as of <date>'", async () => {
    const r = await open();
    expect(textOf(r.byTestId("season-meta"))).toContain("Tackle football");
    expect(textOf(r.byTestId("season-meta"))).toContain("Aug 3 – Nov 14, 2027");
    expect(textOf(r.byTestId("season-status"))).toBe("Current");
    expect(textOf(r.byTestId("season-asof"))).toBe("Grades and ages as of Sep 1, 2027");
    expect(textOf(r.byTestId("season-divisions-card"))).toContain("Divisions");
  });

  it("status text follows the org's today: Upcoming and Ended <date>", async () => {
    expect(textOf((await open(SID.fall28)).byTestId("season-status"))).toBe("Upcoming");
    expect(textOf((await open(SID.spring27)).byTestId("season-status"))).toBe("Ended May 15, 2027");
  });

  it("lists divisions in FR-008 order (grade by start, then age; ties by name ignoring case) with their wording", async () => {
    // Seeded scrambled; 'a Team' and 'B Team' share rangeFrom 5: case-insensitive puts 'a Team' first (a plain
    // code-point sort would put 'B Team' first).
    const r = await open();
    const rows = r.view.getAllByTestId("season-division-row");
    expect(rows).toHaveLength(5);
    FALL27_ORDER.forEach((d, i) => {
      const t = rowText(rows[i] as never);
      expect(t).toContain(d.name);
      expect(t).toContain(d.summary);
    });
  });

  it("a division row opens that division", async () => {
    const r = await open();
    await pressRow(r, "season-division-row", /3rd–4th/);
    expect(r.router.lastHref()).toBe(
      `/(tabs)/admin/${ORG1}/seasons/${SID.fall27}/divisions/${DID(1)}`,
    );
  });

  it("[FR-005] each division row ends with its team count, and the card says how many teams in how many divisions", async () => {
    // Fall 2027 (teams world): 3rd-4th holds 3 teams, 5th holds 2, the other three divisions none.
    const r = await open(SID.fall27, newApi(teamsWorld()));
    const rows = r.view.getAllByTestId("season-division-row").map((n) => rowText(n as never));
    const of = (name: string) => rows.find((t) => t.includes(name)) ?? "";
    expect(of("3rd–4th")).toContain("Max 100 lb · 3 teams");
    expect(of("5th, ")).toMatch(/· 2 teams/);
    expect(of("K–2nd")).toMatch(/· No teams/);
    expect(textOf(r.byTestId("season-teams-line"))).toBe("5 teams in 5 divisions");
  });

  it("[FR-005] one team in one division reads '1 team in 1 division'; divisions without teams read 'No teams yet'", async () => {
    const one = season({
      id: SID.fall27,
      name: "Fall 2027",
      divisions: [
        division({ id: G.g5, name: "5th", teams: [team({ id: TID(4), name: "5th Navy" })] }),
      ],
      teamCount: 1,
    });
    expect(
      textOf(
        (await open(SID.fall27, newApi(seasonsWorld({ org1: [one] })))).byTestId(
          "season-teams-line",
        ),
      ),
    ).toBe("1 team in 1 division");
    const none = season({
      id: SID.fall27,
      name: "Fall 2027",
      divisions: [division({ id: G.g5, name: "5th" })],
    });
    expect(
      textOf(
        (await open(SID.fall27, newApi(seasonsWorld({ org1: [none] })))).byTestId(
          "season-teams-line",
        ),
      ),
    ).toBe("No teams yet");
  });

  it("no divisions: 'No divisions yet', and no teams line", async () => {
    expect((await open(SID.fall28)).queryByTestId("season-teams-line")).toBeNull();
  });

  it("no divisions: 'No divisions yet'", async () => {
    const r = await open(SID.fall28);
    expect(textOf(r.byTestId("season-divisions-empty"))).toBe("No divisions yet");
    expect(r.queryByTestId("season-division-row")).toBeNull();
  });

  it("[SC-003] another org's season id is not this org's: 410, nothing of org 2 is shown", async () => {
    const r = await open(SID.coltsFall27);
    expect(allText(r)).not.toContain("Colts");
    expect(r.announcements).toContain("This season was deleted.");
  });
});

describe("[FR-009] adding divisions and the cap", () => {
  it("'Add a division' opens the add form", async () => {
    const r = await open();
    expect(textOf(r.byTestId("season-add-division"))).toContain("Add a division");
    await press(r, "season-add-division");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${ORG1}/seasons/${SID.fall27}/divisions/new`);
  });

  it("at 30 divisions Add is replaced by 'A season can have up to 30 divisions.'", async () => {
    const full = season({ id: SID.fall27, name: "Fall 2027", divisions: thirtyDivisions() });
    const r = await open(SID.fall27, newApi(seasonsWorld({ org1: [full] })));
    expect(r.queryByTestId("season-add-division")).toBeNull();
    expect(textOf(r.byTestId("season-division-limit"))).toBe(
      "A season can have up to 30 divisions.",
    );
  });

  it("with 29 the Add button is still offered and no limit text shows", async () => {
    const d = thirtyDivisions().slice(0, 29);
    const r = await open(
      SID.fall27,
      newApi(seasonsWorld({ org1: [season({ id: SID.fall27, name: "Fall 2027", divisions: d })] })),
    );
    expect(r.queryByTestId("season-add-division")).not.toBeNull();
    expect(r.queryByTestId("season-division-limit")).toBeNull();
  });
});

describe("[US3-1] Edit season", () => {
  it("opens the edit screen", async () => {
    const r = await open();
    await press(r, "season-edit");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${ORG1}/seasons/${SID.fall27}/edit`);
  });
});

describe("[US3-4] archive", () => {
  it("a season with divisions offers Archive season and no Delete", async () => {
    const r = await open();
    expect(textOf(r.byTestId("season-archive"))).toContain("Archive season");
    expect(r.queryByTestId("season-delete")).toBeNull();
    expect(r.queryByTestId("season-restore")).toBeNull();
  });

  it("asks 'Archive Fall 2027?' with what it means; Archive posts with the version and returns to the org page", async () => {
    const r = await open();
    await press(r, "season-archive");
    expect(r.queryByTestId("season-archive-confirm")).not.toBeNull();
    expect(allText(r)).toContain("Archive Fall 2027?");
    expect(allText(r)).toMatch(
      /It leaves the Seasons card and can.t be changed until you restore it\./,
    );
    expect(r.api.callsTo("POST", at(SID.fall27, "archive"))).toHaveLength(0);
    await press(r, "season-archive-confirm");
    expect(r.api.callsTo("POST", at(SID.fall27, "archive"))[0]?.body).toEqual({
      expectedVersion: 1,
    });
    expect(reachedOrgPage(r)).toBe(true);
  });

  it("cancelling the confirmation archives nothing", async () => {
    const r = await open();
    await press(r, "season-archive");
    await press(r, "season-archive-cancel");
    expect(r.api.callsTo("POST", at(SID.fall27, "archive"))).toHaveLength(0);
    expect(r.queryByTestId("season-archive-confirm")).toBeNull();
  });

  it("[season_archived] a refusal from the server says the season is archived", async () => {
    const api = newApi(fullWorld());
    api.fail("POST", at(SID.fall27, "archive"), { status: 409, code: "season_archived" });
    const r = await open(SID.fall27, api);
    await press(r, "season-archive");
    await press(r, "season-archive-confirm");
    expect(textOf(r.byTestId("season-error"))).toBe(
      "This season is archived. Restore it to make changes.",
    );
  });
});

describe("[US3-5] [SI-6] delete only when empty and not archived", () => {
  it("an empty season offers both Archive season and Delete season", async () => {
    const r = await open(SID.fall28);
    expect(r.queryByTestId("season-archive")).not.toBeNull();
    expect(textOf(r.byTestId("season-delete"))).toContain("Delete season");
  });

  it("asks 'Delete Fall 2028?' / 'This can't be undone.'; Delete posts the version and returns to the org page", async () => {
    const r = await open(SID.fall28);
    await press(r, "season-delete");
    expect(allText(r)).toContain("Delete Fall 2028?");
    expect(allText(r)).toMatch(/This can.t be undone\./);
    await press(r, "season-delete-confirm");
    expect(r.api.callsTo("POST", at(SID.fall28, "delete"))[0]?.body).toEqual({
      expectedVersion: 1,
    });
    expect(reachedOrgPage(r)).toBe(true);
  });

  it("[season_not_empty] a stale page that still offers Delete explains why it was refused", async () => {
    const api = newApi(fullWorld());
    api.fail("POST", at(SID.fall28, "delete"), { status: 409, code: "season_not_empty" });
    const r = await open(SID.fall28, api);
    await press(r, "season-delete");
    await press(r, "season-delete-confirm");
    expect(textOf(r.byTestId("season-error"))).toBe(
      "Remove its divisions first, or archive the season instead.",
    );
  });
});

describe("[US3-4] [SI-11] an archived season is read-only until restored", () => {
  it("shows 'Archived <date>' and Restore season; no Edit, Add, Archive or Delete", async () => {
    const r = await open(SID.fall26);
    expect(textOf(r.byTestId("season-archived-banner"))).toContain("Archived Nov 20, 2026");
    expect(textOf(r.byTestId("season-restore"))).toContain("Restore season");
    for (const id of [
      "season-edit",
      "season-add-division",
      "season-archive",
      "season-delete",
      "season-division-limit",
    ]) {
      expect(r.queryByTestId(id)).toBeNull();
    }
  });

  it("division rows open the division page too (read-only there)", async () => {
    const r = await open(SID.fall26);
    expect(r.view.getAllByTestId("season-division-row")).toHaveLength(2);
    await pressRow(r, "season-division-row", /3rd–4th/);
    expect(r.router.lastHref()).toContain(`/seasons/${SID.fall26}/divisions/`);
  });

  it("an archived empty season offers Restore only (delete after restoring)", async () => {
    const empty = season({
      id: SID.fall28,
      name: "Fall 2028",
      archived: { at: "2027-08-02T12:00:00.000Z", by: null },
    });
    const r = await open(SID.fall28, newApi(seasonsWorld({ org1: [empty] })));
    expect(r.queryByTestId("season-restore")).not.toBeNull();
    expect(r.queryByTestId("season-delete")).toBeNull();
  });

  it("Restore posts the version and the page becomes editable", async () => {
    const r = await open(SID.fall26);
    await press(r, "season-restore");
    expect(r.api.callsTo("POST", at(SID.fall26, "restore"))[0]?.body).toEqual({
      expectedVersion: 1,
    });
    expect(r.queryByTestId("season-archived-banner")).toBeNull();
    expect(r.queryByTestId("season-edit")).not.toBeNull();
    expect(r.queryByTestId("season-add-division")).not.toBeNull();
    expect(r.queryByTestId("season-restore")).toBeNull();
  });
});

describe("[Edge] removed while open (410 gone)", () => {
  it("on first load: announces 'This season was deleted.' and goes to the org page", async () => {
    const api = newApi(fullWorld());
    controls(api).removeAsOtherAdmin(SID.fall27);
    const r = await open(SID.fall27, api);
    expect(r.announcements).toContain("This season was deleted.");
    expect(r.router.hrefs()).toContain(ORG_HREF);
  });

  it("on an action: Archive after another admin deleted the season does the same", async () => {
    const api = newApi(fullWorld());
    const r = await open(SID.fall27, api);
    controls(api).removeAsOtherAdmin(SID.fall27);
    await press(r, "season-archive");
    await press(r, "season-archive-confirm");
    expect(r.announcements).toContain("This season was deleted.");
    expect(r.router.hrefs()).toContain(ORG_HREF);
  });
});

describe("[nav] leaving the page", () => {
  it("returning by Back keeps focus where it was (the page does not steal it again)", async () => {
    const r = await open();
    const before = r.focus.history().length;
    await r.nav.refocus();
    expect(r.focus.history().length).toBe(before);
  });

  it("the Admin tab tap leaves without a dialog", async () => {
    await expectLeavesViaAdminTab(await open());
  });
});

describe("[T083] leaving after Archive and Delete", () => {
  it("Archive and Delete go back one page (the org page under it, root or [orgId]); they never push another org page", async () => {
    const archive = await open();
    await press(archive, "season-archive");
    await press(archive, "season-archive-confirm");
    expect(archive.router.calls.map((c) => c.method)).toContain("back");
    expect(archive.router.hrefs()).toEqual([]);
    const del = await open(SID.fall28);
    await press(del, "season-delete");
    await press(del, "season-delete-confirm");
    expect(del.router.calls.map((c) => c.method)).toContain("back");
    expect(del.router.hrefs()).toEqual([]);
  });

  it("a season deleted by someone else, with several orgs, dismisses to [orgId]", async () => {
    const api = newApi(fullWorld());
    controls(api).removeAsOtherAdmin(SID.fall27);
    const r = await open(SID.fall27, api);
    expect(r.router.calls.filter((c) => c.method === "dismissTo").map((c) => c.href)).toEqual([
      ORG_HREF,
    ]);
    expect(r.router.calls.filter((c) => c.method === "push")).toEqual([]);
  });

  it("[020 D11] with one org it still dismisses to [orgId]: the org page is never the Manage root now", async () => {
    const api = newApi(seasonsWorld({ org1: [SEASONS.fall27()] }));
    const r = await open(SID.fall27, api);
    r.queryClient.setQueryData(queryKeys.adminOrgs, {
      orgs: [{ id: ORG1, name: "Boerne Youth Chargers", league: { id: "l", name: "League" } }],
    });
    controls(api).removeAsOtherAdmin(SID.fall27);
    await r.queryClient.refetchQueries({ queryKey: queryKeys.season(ORG1, SID.fall27) });
    await r.settle();
    const dismissed = r.router.calls.filter((c) => c.method === "dismissTo").map((c) => c.href);
    expect(dismissed).toContain(ORG_HREF);
    expect(dismissed).not.toContain("/(tabs)/admin");
  });
});

describe("[T085] [PE-4] a stale page catches up", () => {
  it("refetches when the page regains focus", async () => {
    const api = newApi(fullWorld());
    const r = await open(SID.fall28, api);
    expect(r.queryByTestId("season-division-row")).toBeNull();
    controls(api).changeAsOtherAdmin(SID.fall28, {
      by: { name: "Marcus Lee", isMe: false },
      at: new Date().toISOString(),
    });
    const before = api.callsTo("GET", at(SID.fall28)).length;
    await r.nav.refocus();
    await r.settle();
    expect(api.callsTo("GET", at(SID.fall28)).length).toBe(before + 1);
  });

  it("season_not_empty on Delete shows the refusal and reloads the season", async () => {
    const api = newApi(fullWorld());
    api.fail("POST", at(SID.fall28, "delete"), { status: 409, code: "season_not_empty" });
    const r = await open(SID.fall28, api);
    const before = api.callsTo("GET", at(SID.fall28)).length;
    await press(r, "season-delete");
    await press(r, "season-delete-confirm");
    expect(api.callsTo("GET", at(SID.fall28)).length).toBe(before + 1);
    expect(textOf(r.byTestId("season-error"))).toContain("Remove its divisions first");
  });

  it("[009 FR-015, plan gate Q5] season_has_registrations on Delete says 'Archive it instead.' and reloads the season", async () => {
    const api = newApi(fullWorld());
    api.fail("POST", at(SID.fall28, "delete"), { status: 409, code: "season_has_registrations" });
    const r = await open(SID.fall28, api);
    const before = api.callsTo("GET", at(SID.fall28)).length;
    await press(r, "season-delete");
    await press(r, "season-delete-confirm");
    expect(api.callsTo("GET", at(SID.fall28)).length).toBe(before + 1);
    expect(textOf(r.byTestId("season-error"))).toBe(
      "This season has registrations. Archive it instead.",
    );
  });

  it("season_archived on Archive reloads the season", async () => {
    const api = newApi(fullWorld());
    api.fail("POST", at(SID.fall27, "archive"), { status: 409, code: "season_archived" });
    const r = await open(SID.fall27, api);
    const before = api.callsTo("GET", at(SID.fall27)).length;
    await press(r, "season-archive");
    await press(r, "season-archive-confirm");
    expect(api.callsTo("GET", at(SID.fall27)).length).toBe(before + 1);
  });
});

describe("[Audit] no longer an admin", () => {
  it("a 404 on the season says so and goes to Home", async () => {
    const api = newApi(fullWorld());
    const r = await open(SID.fall27, api);
    await loseAdminAccess(r, api, queryKeys.season(ORG1, SID.fall27));
    expectNoLongerAdmin(r);
  });

  it("a 404 on Archive does the same", async () => {
    const api = newApi(fullWorld());
    const r = await open(SID.fall27, api);
    await r.queryClient.prefetchQuery({
      queryKey: queryKeys.org(ORG1),
      queryFn: () => adminApi.org(ORG1),
    });
    removeMeFromOrg(api);
    await press(r, "season-archive");
    await press(r, "season-archive-confirm");
    expectNoLongerAdmin(r);
  });
});

itIsAccessibleLargest("[SC-005] [Constitution XI]", "season page", (v) =>
  open(SID.fall27, newApi(fullWorld()), v),
);
itIsAccessibleLargest("[SC-005] [Constitution XI]", "archived season page", (v) =>
  open(SID.fall26, newApi(fullWorld()), v),
);
