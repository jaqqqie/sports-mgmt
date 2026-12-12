/**
 * T012 [US2] Archived teams list and the read-only team view
 * (`.../divisions/[divisionId]/teams/archived`, and `.../teams/[teamId]/edit` for a team that can't be edited; rows open the
 * team page `.../teams/[teamId]`, 006 SI-14).
 * US2-5 (the list; a row opens the team read-only; Restore returns it to the Teams card), FR-004 (restore),
 * Edge + "Changed after approval" (an archived season's active teams open the same read-only view, SI-8), FR-012 (conflict on
 * restore), navigation table (list: top, focus the title; view: focus the name heading; Restore -> `back()` to the list),
 * SC-004 (nothing of another org), SC-007 (accessibility).
 * Ids (plan Appendix A): archived-teams-title, archived-team-row, team-view-heading, team-view-line, team-restore,
 * team-view-error, team-conflict.
 *
 * Fixtures are local (see division-page.test.tsx). Assumed of the fake API (T040): `POST .../teams/:id/restore` checks
 * `expectedVersion` (409 edit_conflict), moves the team back to the active list and recomputes the counts.
 */
import { describe, expect, it } from "@jest/globals";
import type { Division, SeasonDetail } from "@sm/contracts";
import { userEvent } from "@testing-library/react-native";
import { queryKeys } from "@/api/keys";
import TeamRoute from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/edit";
import ArchivedTeams from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/archived";
import type { RenderedApp } from "../_helpers";
import { allText, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { renderApp } from "../render";
import {
  archivedAt,
  coltsSeason,
  controls,
  dismissTos,
  divHref,
  expectLeavesViaAdminTab,
  expectNoLongerAdmin,
  fall26,
  fall27,
  G,
  loseAdminAccess,
  ORG1,
  rowText,
  SEASON_HREF,
  SID,
  seasonsPath,
  seasonsWorld,
  TID,
  team,
} from "../seasons-support";

/* ---- local fixtures (Fall 2027 with teams; Fall 2026 archived; Colts as the second tenant) ---- */

/** 3rd–4th: two active teams and two archived (Red, Aqua); 5th: one archived team of its own (must not show in 3rd–4th's list). */
const archivedFall27 = (): SeasonDetail =>
  fall27({
    g34: [
      team({ id: TID(1), name: "3rd–4th Navy", divisionId: G.g34 }),
      team({ id: TID(2), name: "3rd–4th Gold", divisionId: G.g34 }),
      team({ id: TID(6), name: "3rd–4th Red", divisionId: G.g34, archived: archivedAt }),
      team({ id: TID(7), name: "3rd–4th Aqua", divisionId: G.g34, archived: archivedAt }),
    ],
    g5: [
      team({ id: TID(4), name: "5th Navy", divisionId: G.g5 }),
      team({ id: TID(8), name: "5th Old", divisionId: G.g5, archived: archivedAt }),
    ],
  });
const teamsWorld = (s: SeasonDetail = archivedFall27()) =>
  seasonsWorld({ org1: [s, fall26()], org2: [coltsSeason()] });

const teamPath = (id: number, ...rest: string[]) =>
  [`${seasonsPath()}/${SID.fall27}/teams/${TID(id)}`, ...rest].join("/");

const listOpen = (
  api = newApi(teamsWorld()),
  extra: Record<string, unknown> = {},
  divisionId: string = G.g34,
  seasonId: string = SID.fall27,
) => renderApp(<ArchivedTeams />, { api, params: { orgId: ORG1, seasonId, divisionId }, ...extra });

const viewOpen = (
  api = newApi(teamsWorld()),
  extra: Record<string, unknown> = {},
  teamId = 6,
  divisionId: string = G.g34,
  seasonId: string = SID.fall27,
) =>
  renderApp(<TeamRoute />, {
    api,
    params: { orgId: ORG1, seasonId, divisionId, teamId: TID(teamId) },
    ...extra,
  });

const rowNames = (r: RenderedApp) =>
  r.view.queryAllByTestId("archived-team-row").map((n) => textOf(n).trim());
const cachedSeason = (r: RenderedApp) =>
  r.queryClient.getQueryData(queryKeys.season(ORG1, SID.fall27)) as SeasonDetail;

/** Nothing that edits: the view is read-only. */
const NO_EDIT_CONTROLS = [
  "team-name",
  "team-save",
  "team-archive",
  "team-delete",
  "team-division-choice",
] as const;

describe("[US2-5] the Archived teams list", () => {
  it("focuses the title 'Archived teams'", async () => {
    const r = await listOpen();
    expect(r.focus.testID()).toBe("archived-teams-title");
    expect(textOf(r.byTestId("archived-teams-title"))).toBe("Archived teams");
  });

  it("lists this division's archived teams in name order; not active teams, not other divisions' archived teams", async () => {
    // Seeded Red, Aqua: the list is Aqua, Red.
    const r = await listOpen();
    expect(rowNames(r)).toEqual(["3rd–4th Aqua", "3rd–4th Red"]);
    expect(allText(r)).not.toContain("3rd–4th Navy");
    expect(allText(r)).not.toContain("5th Old");
  });

  it("another division lists its own", async () => {
    const r = await listOpen(newApi(teamsWorld()), {}, G.g5);
    expect(rowNames(r)).toEqual(["5th Old"]);
  });

  it("a row opens the team page (read-only: an archived team), under this division", async () => {
    const r = await listOpen();
    const row = r.view
      .getAllByTestId("archived-team-row")
      .find((n) => /Red/.test(rowText(n as never)));
    if (!row) throw new Error("no Red row");
    await userEvent.press(row);
    await r.settle();
    expect(r.router.lastHref()).toBe(`${divHref(G.g34)}/teams/${TID(6)}`);
  });

  it("[Edge] a team restored by someone else leaves the list on the next refetch", async () => {
    const world = teamsWorld();
    const api = newApi(world);
    const r = await listOpen(api);
    const d = (world.admin?.seasons?.[ORG1] ?? [])
      .find((s) => s.id === SID.fall27)
      ?.divisions.find((x) => x.id === G.g34);
    const red = d?.teams.find((t) => t.id === TID(6));
    if (!d || !red) throw new Error("fixture");
    red.archived = null;
    d.teamCount = 3;
    d.archivedTeamCount = 1;
    await r.queryClient.refetchQueries({ queryKey: queryKeys.season(ORG1, SID.fall27) });
    await r.settle();
    expect(rowNames(r)).toEqual(["3rd–4th Aqua"]);
  });

  it("[SC-004] a division of another org: nothing of org 2 shows; the division reads as removed and the season page is shown", async () => {
    const r = await listOpen(newApi(teamsWorld()), {}, G.colts);
    expect(allText(r)).not.toContain("Colts");
    expect(r.announcements).toContain("This division was removed.");
    expect(dismissTos(r)).toEqual([SEASON_HREF]);
  });
});

describe("[nav] leaving the list", () => {
  it("Back leaves (nothing to discard)", async () => {
    const r = await listOpen();
    await r.nav.requestBack();
    expect(r.nav.left).toBe(true);
  });

  it("the Admin tab tap leaves without a dialog", async () => {
    await expectLeavesViaAdminTab(await listOpen());
  });

  it("a row opens the team page, and returning focuses that row (focus returns to the opener)", async () => {
    const r = await listOpen();
    await userEvent.press(r.view.getAllByTestId("archived-team-row")[0] as never);
    await r.settle();
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("archived-team-row");
  });
});

describe("[US2-5] the read-only team view of an archived team (reached through Edit team on the team page, SI-14)", () => {
  it("focuses the name heading; shows the division and 'Archived <date>'; no editing controls", async () => {
    const r = await viewOpen(); // 3rd–4th Red, archived Nov 2, 2027
    expect(r.focus.testID()).toBe("team-view-heading");
    expect(r.focus.keyboardRaised()).toBe(false);
    expect(textOf(r.byTestId("team-view-heading"))).toBe("3rd–4th Red");
    expect(textOf(r.byTestId("team-view-line"))).toBe("3rd–4th · Archived Nov 2, 2027");
    for (const id of NO_EDIT_CONTROLS) expect(r.queryByTestId(id)).toBeNull();
    expect(textOf(r.byTestId("team-restore"))).toContain("Restore team");
  });

  it("Restore posts the version, goes back to the Archived teams list (not dismissTo), and the team is active again", async () => {
    const api = newApi(teamsWorld());
    const r = await viewOpen(api);
    await press(r, "team-restore");
    expect(api.callsTo("POST", teamPath(6, "restore"))[0]?.body).toEqual({ expectedVersion: 1 });
    expect(r.router.wentBack()).toBe(true);
    expect(dismissTos(r)).toEqual([]);
    const d = cachedSeason(r).divisions.find((x) => x.id === G.g34) as Division;
    expect(d.teams.find((t) => t.id === TID(6))?.archived).toBeNull();
    expect(d.teamCount).toBe(3);
    expect(d.archivedTeamCount).toBe(1);
    // The list the admin returns to no longer has it (same fake world, a fresh render of the list).
    const list = await listOpen(api);
    expect(rowNames(list)).toEqual(["3rd–4th Aqua"]);
  });

  it("[edit_conflict] restoring a team another admin changed shows the banner with who and when, and restores nothing", async () => {
    const api = newApi(teamsWorld());
    const r = await viewOpen(api);
    controls(api).changeAsOtherAdmin(TID(6), {
      by: { name: "Marcus Lee", isMe: false },
      at: new Date(Date.now() - 60_000).toISOString(),
      patch: { name: "3rd–4th Scarlet" },
    });
    await press(r, "team-restore");
    expect(textOf(r.byTestId("team-conflict"))).toContain("Marcus Lee changed this a moment ago.");
    expect(textOf(r.byTestId("team-conflict"))).toContain("Here's what's saved now.");
    expect(r.router.wentBack()).toBe(false);
    expect(textOf(r.byTestId("team-view-heading"))).toBe("3rd–4th Scarlet");
  });

  it("a refusal from the service shows at the view and does not leave it", async () => {
    const api = newApi(teamsWorld());
    api.fail("POST", teamPath(6, "restore"), { status: 409, code: "season_archived" });
    const r = await viewOpen(api);
    await press(r, "team-restore");
    expect(textOf(r.byTestId("team-view-error"))).toBe(
      "This season is archived. Restore it to make changes.",
    );
    expect(r.router.wentBack()).toBe(false);
  });

  it("[Edge] a team removed by someone else: 'This team was removed.' and `dismissTo` the division page (the team page under the view is gone too)", async () => {
    const api = newApi(teamsWorld());
    const r = await viewOpen(api);
    controls(api).removeAsOtherAdmin(TID(6));
    await press(r, "team-restore");
    expect(r.announcements).toContain("This team was removed.");
    expect(r.router.wentBack()).toBe(false);
    expect(dismissTos(r)).toEqual([divHref(G.g34)]);
  });

  it("[SC-004] a team of another org: nothing of org 2 shows; it reads as removed", async () => {
    const r = await viewOpen(newApi(teamsWorld()), {}, 50);
    expect(allText(r)).not.toContain("Colts");
    expect(r.announcements).toContain("This team was removed.");
  });
});

describe("[SI-8] [Edge] an archived season's teams open the same read-only view", () => {
  it("an active team: name heading, its division only (no 'Archived'), no Restore and no editing controls", async () => {
    const r = await viewOpen(newApi(teamsWorld()), {}, 30, G.arch, SID.fall26);
    expect(r.focus.testID()).toBe("team-view-heading");
    expect(textOf(r.byTestId("team-view-heading"))).toBe("Fall26 Navy");
    expect(textOf(r.byTestId("team-view-line"))).toBe("3rd–4th");
    expect(r.queryByTestId("team-restore")).toBeNull();
    for (const id of NO_EDIT_CONTROLS) expect(r.queryByTestId(id)).toBeNull();
  });

  it("an archived team of an archived season: shown as archived, still no Restore (restore the season first)", async () => {
    const r = await viewOpen(newApi(teamsWorld()), {}, 31, G.arch, SID.fall26);
    expect(textOf(r.byTestId("team-view-line"))).toBe("3rd–4th · Archived Nov 2, 2027");
    expect(r.queryByTestId("team-restore")).toBeNull();
    for (const id of NO_EDIT_CONTROLS) expect(r.queryByTestId(id)).toBeNull();
  });

  it("the Archived teams list of an archived season is still reachable and lists its archived team", async () => {
    const r = await listOpen(newApi(teamsWorld()), {}, G.arch, SID.fall26);
    expect(rowNames(r)).toEqual(["Fall26 Old"]);
  });
});

describe("[nav] the team view: leaving", () => {
  it("the Admin tab tap leaves without a dialog", async () => {
    await expectLeavesViaAdminTab(await viewOpen());
  });
});

describe("[converge 7] the team is deleted by someone else while its view is open", () => {
  it("seen on a refetch: 'This team was removed.' once, and `dismissTo` the division page", async () => {
    const api = newApi(teamsWorld());
    const r = await viewOpen(api);
    expect(r.queryByTestId("team-view-heading")).not.toBeNull();
    controls(api).removeAsOtherAdmin(TID(6));
    await r.queryClient.refetchQueries({ queryKey: queryKeys.season(ORG1, SID.fall27) });
    await r.settle();
    expect(r.announcements.filter((a) => a === "This team was removed.")).toHaveLength(1);
    expect(r.router.wentBack()).toBe(false);
    expect(dismissTos(r)).toEqual([divHref(G.g34)]);
  });

  it("its division removed too: the season page", async () => {
    const api = newApi(teamsWorld());
    const r = await viewOpen(api);
    controls(api).removeAsOtherAdmin(G.g34);
    await r.queryClient.refetchQueries({ queryKey: queryKeys.season(ORG1, SID.fall27) });
    await r.settle();
    expect(r.announcements.filter((a) => a === "This team was removed.")).toHaveLength(1);
    expect(dismissTos(r)).toEqual([SEASON_HREF]);
  });
});

describe("[Audit] no longer an admin", () => {
  // One render per test: two full renders in one test came near jest's 5 s limit on a loaded machine.
  it("a 404 says so and goes to Home (list)", async () => {
    const api = newApi(teamsWorld());
    const r = await listOpen(api);
    await loseAdminAccess(r, api, queryKeys.season(ORG1, SID.fall27));
    expectNoLongerAdmin(r);
  });

  it("a 404 says so and goes to Home (view)", async () => {
    const api = newApi(teamsWorld());
    const r = await viewOpen(api);
    await loseAdminAccess(r, api, queryKeys.season(ORG1, SID.fall27));
    expectNoLongerAdmin(r);
  });
});

itIsAccessibleLargest("[SC-007] [Constitution XI]", "archived teams", (v) =>
  listOpen(newApi(teamsWorld()), v),
);
itIsAccessibleLargest("[SC-007] [Constitution XI]", "archived team view", (v) =>
  viewOpen(newApi(teamsWorld()), v),
);
itIsAccessibleLargest("[SC-007] [Constitution XI]", "team view in an archived season", (v) =>
  viewOpen(newApi(teamsWorld()), v, 30, G.arch, SID.fall26),
);
