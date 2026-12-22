/**
 * T024 [US2-1, US2-2, US2-3, FR-004, FR-005, FR-017] A registrar's or treasurer's view of the org is today's pages, read-only (board V2a): the org page
 * with the Seasons card only, and the season, division and team pages with no write control and no coach information. Cards and controls show by
 * `OrgDetail.permissions` and the pages' `can.*`, never by role.
 *
 * The caller holds `season_setup.read` only. The fake API must answer as the real API does for such a caller (T009, Mobile lane; the API
 * tests in `office-staff-access.test.ts` prove the service side):
 *   - `OrgDetail`: `permissions ["season_setup.read"]`, `staff: null`, `admins: []`, `openInvites: []`, `activity: []`, `can { invite: false, leave: false }`
 *     (this file passes those as `chargersOver`);
 *   - `SeasonDetail.can`, `DivisionDetail.can` and each `Team.can` follow `season_setup.manage` (all false without it);
 *   - `Team.staff` is `null` without `staff.read` (the team page shows no Coaches card, the division and season pages show no coach or "No coach").
 * Ids reused: org-name-heading, org-league, org-seasons-card, org-season-row, org-season-new, org-admins-card, org-staff-row, org-activity-card,
 * org-backup-admin-card; season-edit, season-archive, season-restore, season-delete, season-add-division; division-add-team, division-edit;
 * team-page-heading, team-settings, team-staff-card, team-staff-add.
 */
import { describe, expect, it } from "@jest/globals";
import { queryKeys } from "@/api/keys";
import OrgPage from "@/app/(tabs)/admin/[orgId]/index";
import DivisionPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/index";
import TeamPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/index";
import Season from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/index";
import type { RenderedApp } from "../_helpers";
import { allText, itIsAccessibleLargest, newApi, textOf } from "../_support";
import { OFFICE_ROLES, officeMe, officeSeason } from "../office-support";
import { renderApp } from "../render";
import {
  coltsSeason,
  expectNoLongerAdmin,
  fall26,
  G,
  loseAdminAccess,
  ORG1,
  SID,
  seasonsWorld,
  TID,
  testIdOrder,
} from "../seasons-support";

/** A registrar or treasurer's world: the Chargers as such a caller reads them. */
const registrarWorld = (permissions: readonly string[] = ["season_setup.read"]) => {
  const w = seasonsWorld({
    org1: [officeSeason(), fall26()],
    org2: [coltsSeason()],
    chargersOver: {
      permissions: [...permissions],
      admins: [],
      openInvites: [],
      activity: [],
      staff: null,
      can: { invite: false, leave: false },
    } as never,
  });
  return {
    ...w,
    me: officeMe(),
    roles: OFFICE_ROLES,
    admin: { ...(w.admin as NonNullable<typeof w.admin>), staff: {} },
  };
};

const WRITE_ID = /(^|-)(edit|new|add|archive|restore|delete|copy|move|remove)(-|$)/;
const writeControls = (r: RenderedApp): string[] =>
  testIdOrder(r).filter(
    (id) => WRITE_ID.test(id) && !/discard|archived-row|archived-teams|archived-seasons/.test(id),
  );
const COACH_WORDS = /No coach|Priya|Luis|Marcus|Natarajan|Ortega|Reyes|Coaches/;

describe("[US2-1] the org page: the Seasons card only", () => {
  it("shows the org's name and league and the Seasons card with each season's status and division count", async () => {
    const r = await renderApp(<OrgPage />, {
      api: newApi(registrarWorld()),
      params: { orgId: ORG1 },
    });
    expect(textOf(r.byTestId("org-name-heading"))).toBe("Boerne Youth Chargers");
    expect(textOf(r.byTestId("org-league"))).toBe("HCYFL");
    const rows = r.view.getAllByTestId("org-season-row").map((n) => textOf(n));
    expect(rows).toHaveLength(1); // Fall 2027; Fall 2026 is archived and not on the card
    expect(rows[0]).toContain("Fall 2027");
    expect(rows[0]).toMatch(/Current|Upcoming|Ended/);
  });

  it("has no Admins card, Staff row, Activity card or backup-admin card", async () => {
    const r = await renderApp(<OrgPage />, {
      api: newApi(registrarWorld()),
      params: { orgId: ORG1 },
    });
    for (const id of [
      "org-admins-card",
      "org-staff-row",
      "org-activity-card",
      "org-backup-admin-card",
      "org-invite-button",
    ]) {
      expect({ id, shown: r.queryByTestId(id) !== null }).toEqual({ id, shown: false });
    }
    expect(allText(r)).not.toMatch(/Admins|Activity|Hal Okafor|Alice Rivera/);
  });

  it("[FR-005] has no add-season or copy-season action without season_setup.manage", async () => {
    const r = await renderApp(<OrgPage />, {
      api: newApi(registrarWorld()),
      params: { orgId: ORG1 },
    });
    expect(r.queryByTestId("org-season-new")).toBeNull();
    expect(allText(r)).not.toMatch(/New season/);
    expect(r.queryByTestId("org-seasons-card")).not.toBeNull();
  });

  it("[FR-005] the same card for an admin still has New season (the permission decides, not the role)", async () => {
    const admin = registrarWorld(["season_setup.read", "season_setup.manage"]);
    const r = await renderApp(<OrgPage />, { api: newApi(admin), params: { orgId: ORG1 } });
    expect(r.queryByTestId("org-season-new")).not.toBeNull();
  });

  it("the archived-seasons row is a read (it stays for a reader)", async () => {
    const r = await renderApp(<OrgPage />, {
      api: newApi(registrarWorld()),
      params: { orgId: ORG1 },
    });
    expect(r.queryByTestId("org-seasons-archived-row")).not.toBeNull();
  });
});

describe("[US2-2] the season, division and team pages are read-only, with no coach information", () => {
  it("season page: names, dates, status and divisions are shown; no edit, add, archive, restore or delete; no coach names", async () => {
    const r = await renderApp(<Season />, {
      api: newApi(registrarWorld()),
      params: { orgId: ORG1, seasonId: SID.fall27 },
    });
    expect(textOf(r.byTestId("season-name-heading"))).toBe("Fall 2027");
    expect(r.view.queryAllByTestId("season-division-row")).not.toHaveLength(0);
    expect(writeControls(r)).toEqual([]);
    for (const id of [
      "season-edit",
      "season-archive",
      "season-restore",
      "season-delete",
      "season-add-division",
    ]) {
      expect({ id, shown: r.queryByTestId(id) !== null }).toEqual({ id, shown: false });
    }
    expect(allText(r)).not.toMatch(COACH_WORDS);
  });

  it("division page: the teams are listed by name; no add team, edit or remove; no coach names and no 'No coach'", async () => {
    const r = await renderApp(<DivisionPage />, {
      api: newApi(registrarWorld()),
      params: { orgId: ORG1, seasonId: SID.fall27, divisionId: G.k2 },
    });
    const teams = r.view.queryAllByTestId("division-team-row").map((n) => textOf(n));
    expect(teams.join(" ")).toContain("K–2nd Navy");
    expect(writeControls(r)).toEqual([]);
    for (const id of ["division-add-team", "division-edit"])
      expect({ id, shown: r.queryByTestId(id) !== null }).toEqual({ id, shown: false });
    expect(allText(r)).not.toMatch(COACH_WORDS);
  });

  it("team page: the details are shown; no team settings, no status card, no Coaches card, no Add a coach, no coach names", async () => {
    const r = await renderApp(<TeamPage />, {
      api: newApi(registrarWorld()),
      params: { orgId: ORG1, seasonId: SID.fall27, divisionId: G.k2, teamId: TID(7) },
    });
    expect(textOf(r.byTestId("team-page-heading"))).toBe("K–2nd Navy");
    for (const id of [
      "team-settings",
      "team-status",
      "team-staff-card",
      "team-staff-add",
      "team-staff-row",
      "team-staff-heading",
    ]) {
      expect({ id, shown: r.queryByTestId(id) !== null }).toEqual({ id, shown: false });
    }
    expect(writeControls(r)).toEqual([]);
    expect(allText(r)).not.toMatch(COACH_WORDS);
  });

  it("[FR-005] the team's settings show only when one of can.edit, can.archive, can.delete is true (an admin still sees it)", async () => {
    const admin = registrarWorld([
      "season_setup.read",
      "season_setup.manage",
      "staff.read",
      "staff.manage",
    ]);
    const r = await renderApp(<TeamPage />, {
      api: newApi(admin),
      params: { orgId: ORG1, seasonId: SID.fall27, divisionId: G.k2, teamId: TID(7) },
    });
    expect(r.queryByTestId("team-settings")).not.toBeNull();
    expect(r.queryByTestId("team-staff-card")).not.toBeNull();
  });

  it("[FR-004] the archived season of a reader is read-only too, as in 004 and 005", async () => {
    const r = await renderApp(<Season />, {
      api: newApi(registrarWorld()),
      params: { orgId: ORG1, seasonId: SID.fall26 },
    });
    expect(writeControls(r)).toEqual([]);
    expect(r.queryByTestId("season-restore")).toBeNull();
  });
});

describe("[US2-3] a registrar who is also a coach (Priya)", () => {
  it("the Admin side shows only what the registrar role allows: the team page has no Coaches card even for her own team", async () => {
    // Her coach role gives own_teams.read (Teams tab); in the Admin tab nothing but season_setup.read is held.
    const w = registrarWorld(["season_setup.read", "own_teams.read"]);
    const r = await renderApp(<TeamPage />, {
      api: newApi(w),
      params: { orgId: ORG1, seasonId: SID.fall27, divisionId: G.k2, teamId: TID(7) },
    });
    expect(r.queryByTestId("team-staff-card")).toBeNull();
    expect(r.queryByTestId("team-settings")).toBeNull();
    expect(allText(r)).not.toMatch(/Priya|Natarajan/);
  });
});

describe("[Navigation, analyze C3] a registrar whose role ends while on the org page", () => {
  it("the next load answers 404: 002's lost-access path (announcement, Kids, me and the org list refreshed)", async () => {
    const api = newApi(registrarWorld());
    const r = await renderApp(<OrgPage />, { api, params: { orgId: ORG1 } });
    r.queryClient.setQueryData(queryKeys.me, officeMe());
    r.queryClient.setQueryData(queryKeys.adminOrgs, { orgs: [] });
    await loseAdminAccess(r, api, queryKeys.org(ORG1));
    expect(r.announcements).toContain("You're no longer an admin of Boerne Youth Chargers.");
    expect(r.router.lastHref()).toBe("/(tabs)/home");
    expect(r.queryClient.getQueryState(queryKeys.me)?.isInvalidated).toBe(true);
  });

  it("the same on the season page (the shared helper path)", async () => {
    const api = newApi(registrarWorld());
    const r = await renderApp(<Season />, { api, params: { orgId: ORG1, seasonId: SID.fall27 } });
    await loseAdminAccess(r, api, queryKeys.season(ORG1, SID.fall27));
    expectNoLongerAdmin(r);
  });
});

itIsAccessibleLargest("[FR-017] [SC-006]", "org page of a registrar", (v) =>
  renderApp(<OrgPage />, { api: newApi(registrarWorld()), params: { orgId: ORG1 }, ...v }),
);
itIsAccessibleLargest("[FR-017] [SC-006]", "season page of a registrar", (v) =>
  renderApp(<Season />, {
    api: newApi(registrarWorld()),
    params: { orgId: ORG1, seasonId: SID.fall27 },
    ...v,
  }),
);
itIsAccessibleLargest("[FR-017] [SC-006]", "team page of a registrar", (v) =>
  renderApp(<TeamPage />, {
    api: newApi(registrarWorld()),
    params: { orgId: ORG1, seasonId: SID.fall27, divisionId: G.k2, teamId: TID(7) },
    ...v,
  }),
);
