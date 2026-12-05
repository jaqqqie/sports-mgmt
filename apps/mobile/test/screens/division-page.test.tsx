/**
 * T012 [US1] [US3] Division page
 * (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/index`, params `{ orgId, seasonId, divisionId }`).
 * US1-1/2/5 (what the page shows, the 20-team limit), US2-1/5 (team rows and "Archived teams (N)" open their views),
 * US3-1/2/3 (remove refused with the count, remove empty, Edit division), FR-002, FR-005, FR-006, FR-007, SC-003, SC-006,
 * SC-007, Edge (archived season read-only, removed while open, stale view, retry), navigation and focus contract
 * (heading focus; focus returns to the opener; the "Moved ..." notice; `dismissTo` after Remove).
 * Ids (plan Appendix A): division-page-heading, division-page-limits, division-page-season, division-page-notice,
 * division-page-conflict, division-page-error, division-teams-card, division-teams-heading, division-teams-empty,
 * division-team-row, division-add-team, division-team-limit, division-archived-teams-row, division-edit,
 * division-page-remove(-dialog/-confirm/-cancel), division-remove-refused-dialog, division-remove-refused-confirm.
 *
 * Fixtures: local helpers (`team`, `div`, `teamsWorld`) so this file needs nothing from T040 beyond the fake API's
 * team behaviour (see the report): the fake answers `division_not_empty` (with `teamCount`) for a division that holds
 * teams, sorts `Division.teams` with `compareTeamNames`, and `controls(api).changeAsOtherAdmin` / `removeAsOtherAdmin`
 * accept division ids (004) .
 */
import { describe, expect, it } from "@jest/globals";
import type { SeasonDetail, Team } from "@sm/contracts";
import { act, userEvent } from "@testing-library/react-native";
import { queryKeys } from "@/api/keys";
import DivisionPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/index";
import SeasonPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/index";
import { adminApi } from "@/features/admin/adminApi";
import { postDivisionNotice } from "@/features/teams/divisionNotice";
import type { RenderedApp } from "../_helpers";
import { allText, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { renderApp, setScreenFocused } from "../render";
import {
  archivedAt,
  controls,
  dismissTos,
  divHref,
  expectLeavesViaAdminTab,
  expectNoLongerAdmin,
  fall27,
  G,
  loseAdminAccess,
  ORG1,
  rowText,
  SEASON_HREF,
  SID,
  seasonsPath,
  TID,
  team,
  teamsWorld,
} from "../seasons-support";

/* ---- local fixtures (Fall 2027 with teams; Fall 2026 archived; Colts as the second tenant) ---- */

const open = (
  api = newApi(teamsWorld()),
  divisionId: string = G.g34,
  extra: Record<string, unknown> = {},
  seasonId: string = SID.fall27,
) => renderApp(<DivisionPage />, { api, params: { orgId: ORG1, seasonId, divisionId }, ...extra });

const removePath = (id: string) => `${seasonsPath()}/${SID.fall27}/divisions/${id}/remove`;

const rowsOf = (r: RenderedApp, id: string) => r.view.queryAllByTestId(id);
const names = (r: RenderedApp) => rowsOf(r, "division-team-row").map((n) => textOf(n).trim());
async function pressWhere(r: RenderedApp, testID: string, label: RegExp): Promise<void> {
  const hit = r.view.getAllByTestId(testID).find((n) => label.test(rowText(n as never)));
  if (!hit) throw new Error(`No ${testID} matching ${label}`);
  await userEvent.press(hit);
  await r.settle();
}

/** Another admin adds teams to a division after the page loaded (the app's view is now stale). */
function addTeamsAsOtherAdmin(
  world: ReturnType<typeof teamsWorld>,
  divisionId: string,
  added: Team[],
) {
  const s = (world.admin?.seasons?.[ORG1] ?? []).find((x) =>
    x.divisions.some((d) => d.id === divisionId),
  );
  const d = s?.divisions.find((x) => x.id === divisionId);
  if (!s || !d) throw new Error(`no division ${divisionId}`);
  d.teams.push(...added);
  d.teamCount = d.teams.filter((t) => t.archived === null).length;
  d.archivedTeamCount = d.teams.length - d.teamCount;
  d.can.addTeam = d.teams.length < 20;
  s.teamCount = s.divisions.reduce((n, x) => n + x.teamCount, 0);
}

describe("[US1-2] what the division page shows", () => {
  it("focuses the division name heading, which reads the name", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("division-page-heading");
    expect(textOf(r.byTestId("division-page-heading"))).toBe("3rd–4th");
  });

  it("shows the range and weight limit, and the season with its 'as of' date", async () => {
    const r = await open(); // grades 3-4, max 100 lb, Fall 2027, as of Sep 1, 2027
    expect(textOf(r.byTestId("division-page-limits"))).toBe("Grades 3–4 · Max 100 lb");
    expect(textOf(r.byTestId("division-page-season"))).toBe("Fall 2027 · grades as of Sep 1, 2027");
  });

  it("[SI-10] an age division reads 'Ages 7–8' (no weight: range only) and 'ages as of'", async () => {
    const r = await open(newApi(teamsWorld()), G.u7);
    expect(textOf(r.byTestId("division-page-limits"))).toBe("Ages 7–8");
    expect(textOf(r.byTestId("division-page-season"))).toBe("Fall 2027 · ages as of Sep 1, 2027");
  });

  it("[FR-005] the Teams card lists the active teams in name order; archived teams are not listed", async () => {
    // 3rd-4th is seeded Navy, Gold, White; the order the page shows is Gold, Navy, White.
    const withArchived = [
      team({ id: TID(1), name: "3rd–4th Navy", divisionId: G.g34 }),
      team({ id: TID(2), name: "3rd–4th Gold", divisionId: G.g34 }),
      team({ id: TID(3), name: "3rd–4th White", divisionId: G.g34 }),
      team({ id: TID(6), name: "3rd–4th Aqua", divisionId: G.g34, archived: archivedAt }),
    ];
    const r = await open(newApi(teamsWorld(fall27({ g34: withArchived }))));
    expect(textOf(r.byTestId("division-teams-heading"))).toBe("Teams");
    expect(names(r)).toEqual(["3rd–4th Gold", "3rd–4th Navy", "3rd–4th White"]);
    expect(allText(r)).not.toContain("3rd–4th Aqua");
    expect(r.queryByTestId("division-teams-empty")).toBeNull();
  });

  it("[FR-005] natural order: 'Team 2' comes before 'Team 10'", async () => {
    const t = (n: number, name: string) => team({ id: TID(n), name, divisionId: G.g6 });
    const r = await open(
      newApi(teamsWorld(fall27({ g6: [t(10, "Team 10"), t(2, "Team 2"), t(9, "Team 9")] }))),
      G.g6,
    );
    expect(names(r)).toEqual(["Team 2", "Team 9", "Team 10"]);
  });

  it("a division with no teams says 'No teams yet' in the card", async () => {
    const r = await open(newApi(teamsWorld()), G.g6);
    expect(textOf(r.byTestId("division-teams-empty"))).toBe("No teams yet");
    expect(rowsOf(r, "division-team-row")).toHaveLength(0);
  });

  it("offers Add a team, Edit division and Remove division", async () => {
    const r = await open();
    expect(textOf(r.byTestId("division-add-team"))).toContain("Add a team");
    expect(textOf(r.byTestId("division-edit"))).toContain("Edit division");
    expect(textOf(r.byTestId("division-page-remove"))).toContain("Remove division");
    expect(r.queryByTestId("division-team-limit")).toBeNull();
  });

  it("[SC-004] a division id of another org (or season) is not this season's: nothing of org 2 shows", async () => {
    const r = await open(newApi(teamsWorld()), G.colts);
    expect(allText(r)).not.toContain("Colts");
    expect(r.announcements).toContain("This division was removed.");
    expect(dismissTos(r)).toEqual([SEASON_HREF]);
  });
});

describe("[US1-3] Add a team", () => {
  it("opens the add form for this division", async () => {
    const r = await open();
    await press(r, "division-add-team");
    expect(r.router.lastHref()).toBe(`${divHref(G.g34)}/teams/new`);
  });
});

describe("[US1-5] [FR-002] the 20-team limit counts archived teams", () => {
  const twenty = (archivedCount: number): Team[] =>
    Array.from({ length: 20 }, (_, i) =>
      team({
        id: TID(100 + i),
        name: `Team ${String(i + 1).padStart(2, "0")}`,
        divisionId: G.g6,
        archived: i < archivedCount ? archivedAt : null,
      }),
    );

  it("with 18 active and 2 archived, Add a team is replaced by text explaining the limit", async () => {
    const r = await open(newApi(teamsWorld(fall27({ g6: twenty(2) }))), G.g6);
    expect(r.queryByTestId("division-add-team")).toBeNull();
    expect(textOf(r.byTestId("division-team-limit"))).toBe(
      "A division can have up to 20 teams, archived ones included.",
    );
    expect(rowsOf(r, "division-team-row")).toHaveLength(18);
  });

  it("with 19 (one archived) Add is still offered and no limit text shows", async () => {
    const r = await open(newApi(teamsWorld(fall27({ g6: twenty(1).slice(0, 19) }))), G.g6);
    expect(r.queryByTestId("division-add-team")).not.toBeNull();
    expect(r.queryByTestId("division-team-limit")).toBeNull();
  });
});

describe("[US2-1] [US2-5] [SC-003] rows open their views", () => {
  it("a team row opens the team page (the division page it came from stays under it)", async () => {
    const r = await open();
    await pressWhere(r, "division-team-row", /3rd–4th Gold/);
    expect(r.router.lastHref()).toBe(`${divHref(G.g34)}/teams/${TID(2)}`);
  });

  it("shows 'Archived teams (2)' only when there are archived teams, and it opens the list", async () => {
    const some = [
      team({ id: TID(1), name: "3rd–4th Navy", divisionId: G.g34 }),
      team({ id: TID(6), name: "3rd–4th Aqua", divisionId: G.g34, archived: archivedAt }),
      team({ id: TID(7), name: "3rd–4th Red", divisionId: G.g34, archived: archivedAt }),
    ];
    const r = await open(newApi(teamsWorld(fall27({ g34: some }))));
    expect(textOf(r.byTestId("division-archived-teams-row"))).toContain("Archived teams (2)");
    // Inside the Teams card, after the active rows and Add a team (not a loose row under the card).
    expect(textOf(r.byTestId("division-teams-card"))).toContain("Archived teams (2)");
    await press(r, "division-archived-teams-row");
    expect(r.router.lastHref()).toBe(`${divHref(G.g34)}/teams/archived`);
    expect(r.queryByTestId("division-archived-teams-row")).not.toBeNull();
    expect(
      (await open(newApi(teamsWorld()))).queryByTestId("division-archived-teams-row"),
    ).toBeNull();
  });

  it("[SC-003] any team is two taps from the season page: division row, then team row", async () => {
    const api = newApi(teamsWorld());
    const seasonPage = await renderApp(<SeasonPage />, {
      api,
      params: { orgId: ORG1, seasonId: SID.fall27 },
    });
    await pressWhere(seasonPage, "season-division-row", /3rd–4th/);
    expect(seasonPage.router.lastHref()).toBe(divHref(G.g34));
    const page = await open(api);
    await pressWhere(page, "division-team-row", /3rd–4th White/);
    expect(page.router.lastHref()).toBe(`${divHref(G.g34)}/teams/${TID(3)}`);
  });
});

describe("[Edge] an archived season is read-only", () => {
  it("no Add a team, Edit division, Remove division or limit text; Archived teams is still listed", async () => {
    const r = await open(newApi(teamsWorld()), G.arch, {}, SID.fall26);
    for (const id of [
      "division-add-team",
      "division-edit",
      "division-page-remove",
      "division-team-limit",
    ]) {
      expect(r.queryByTestId(id)).toBeNull();
    }
    expect(textOf(r.byTestId("division-archived-teams-row"))).toContain("Archived teams (1)");
    expect(textOf(r.byTestId("division-page-season"))).toContain("Fall 2026");
  });

  it("[SI-8] its active team rows open the team page (read-only: an archived season)", async () => {
    const r = await open(newApi(teamsWorld()), G.arch, {}, SID.fall26);
    expect(names(r)).toEqual(["Fall26 Navy"]);
    await pressWhere(r, "division-team-row", /Fall26 Navy/);
    expect(r.router.lastHref()).toBe(`${divHref(G.arch, SID.fall26)}/teams/${TID(30)}`);
  });
});

describe("[US3-1] [FR-007] Remove division with teams is refused with the count", () => {
  it("3 teams: a dialog with only OK, naming the count; no request is sent and nothing changes", async () => {
    const r = await open();
    await press(r, "division-page-remove");
    expect(r.queryByTestId("division-remove-refused-dialog")).not.toBeNull();
    expect(allText(r)).toContain("3rd–4th still has 3 teams");
    expect(allText(r)).toContain(
      "Move them to another division or delete them, then remove 3rd–4th.",
    );
    expect(r.queryByTestId("division-remove-refused-confirm")).not.toBeNull();
    expect(textOf(r.byTestId("division-remove-refused-confirm"))).toContain("OK");
    expect(r.queryByTestId("division-remove-refused-cancel")).toBeNull();
    expect(r.queryByTestId("division-page-remove-dialog")).toBeNull();
    expect(r.api.callsTo("POST", removePath(G.g34))).toHaveLength(0);
    await press(r, "division-remove-refused-confirm");
    expect(r.queryByTestId("division-remove-refused-dialog")).toBeNull();
    expect(dismissTos(r)).toEqual([]);
    expect(names(r)).toHaveLength(3);
  });

  it("1 team: the singular wording", async () => {
    const one = [team({ id: TID(1), name: "3rd–4th Navy", divisionId: G.g34 })];
    const r = await open(newApi(teamsWorld(fall27({ g34: one }))));
    await press(r, "division-page-remove");
    expect(allText(r)).toContain("3rd–4th still has 1 team");
    expect(allText(r)).toContain("Move it to another division or delete it, then remove 3rd–4th.");
  });

  it("archived teams count: a division whose only team is archived is refused too", async () => {
    // Active count 0, archived 1: the Teams card says 'No teams yet', the refusal still says 1 team (SI-5).
    const onlyArchived = [
      team({ id: TID(6), name: "6th Old", divisionId: G.g6, archived: archivedAt }),
    ];
    const r = await open(newApi(teamsWorld(fall27({ g6: onlyArchived }))), G.g6);
    await press(r, "division-page-remove");
    expect(allText(r)).toContain("6th still has 1 team");
    expect(r.queryByTestId("division-page-remove-dialog")).toBeNull();
    expect(r.api.callsTo("POST", removePath(G.g6))).toHaveLength(0);
  });

  it("[SC-006] a stale view (the app sees no teams, the service has 3): refused with the service's count, the page reloads", async () => {
    const world = teamsWorld();
    const api = newApi(world);
    const r = await open(api, G.g6);
    addTeamsAsOtherAdmin(
      world,
      G.g6,
      [1, 2, 3].map((n) => team({ id: TID(200 + n), name: `6th Team ${n}`, divisionId: G.g6 })),
    );
    const before = api.callsTo("GET", `${seasonsPath()}/${SID.fall27}`).length;
    await press(r, "division-page-remove");
    await press(r, "division-page-remove-confirm");
    expect(api.callsTo("POST", removePath(G.g6))).toHaveLength(1);
    expect(allText(r)).toContain("6th still has 3 teams");
    expect(r.queryByTestId("division-remove-refused-confirm")).not.toBeNull();
    expect(api.callsTo("GET", `${seasonsPath()}/${SID.fall27}`).length).toBeGreaterThan(before);
    expect(names(r)).toHaveLength(3);
    expect(dismissTos(r)).toEqual([]);
  });
});

describe("[009 FR-015] Remove division with registrations is refused with the count", () => {
  const withRegistrations = (n: number) => {
    const season = fall27({ g6: [] });
    return {
      ...season,
      divisions: season.divisions.map((d) => (d.id === G.g6 ? { ...d, registeredCount: n } : d)),
    };
  };
  it("14 registered: an OK-only dialog 'Move or remove its 14 registrations first.'; no request is sent", async () => {
    const r = await open(newApi(teamsWorld(withRegistrations(14))), G.g6);
    await press(r, "division-page-remove");
    expect(r.queryByTestId("division-remove-registrations-dialog")).not.toBeNull();
    expect(allText(r)).toContain("6th still has 14 registrations");
    expect(allText(r)).toContain("Move or remove its 14 registrations first.");
    expect(r.queryByTestId("division-remove-registrations-cancel")).toBeNull();
    expect(r.queryByTestId("division-page-remove-dialog")).toBeNull();
    expect(r.api.callsTo("POST", removePath(G.g6))).toHaveLength(0);
    await press(r, "division-remove-registrations-confirm");
    expect(r.queryByTestId("division-remove-registrations-dialog")).toBeNull();
  });
  it("1 registered: the singular wording", async () => {
    const r = await open(newApi(teamsWorld(withRegistrations(1))), G.g6);
    await press(r, "division-page-remove");
    expect(allText(r)).toContain("Move or remove its registration first.");
  });
  it("a stale view (the app sees none, the service has 3): refused with the service's count and the page reloads", async () => {
    const api = newApi(teamsWorld());
    api.fail("POST", removePath(G.g6), {
      status: 409,
      code: "division_has_registrations",
      // The fake API sends only what the failure names; the count rides in `registrationCount`.
    });
    const r = await open(api, G.g6);
    const before = api.callsTo("GET", `${seasonsPath()}/${SID.fall27}`).length;
    await press(r, "division-page-remove");
    await press(r, "division-page-remove-confirm");
    expect(r.queryByTestId("division-remove-registrations-dialog")).not.toBeNull();
    expect(api.callsTo("GET", `${seasonsPath()}/${SID.fall27}`).length).toBeGreaterThan(before);
    expect(dismissTos(r)).toEqual([]);
  });
});

describe("[US3-2] remove an empty division", () => {
  it("asks 'Remove 6th from Fall 2027?', posts the version only after Remove, then dismisses to the season page", async () => {
    const r = await open(newApi(teamsWorld()), G.g6);
    await press(r, "division-page-remove");
    expect(r.queryByTestId("division-remove-refused-dialog")).toBeNull();
    expect(allText(r)).toContain("Remove 6th from Fall 2027?");
    expect(r.api.callsTo("POST", removePath(G.g6))).toHaveLength(0);
    await press(r, "division-page-remove-confirm");
    expect(r.api.callsTo("POST", removePath(G.g6))[0]?.body).toEqual({ expectedVersion: 1 });
    expect(dismissTos(r)).toEqual([SEASON_HREF]);
    // Its own removal is not announced as someone else's.
    expect(r.announcements).not.toContain("This division was removed.");
    const cached = r.queryClient.getQueryData(queryKeys.season(ORG1, SID.fall27)) as SeasonDetail;
    expect(cached.divisions.map((d) => d.name)).not.toContain("6th");
  });

  it("cancelling keeps the division", async () => {
    const r = await open(newApi(teamsWorld()), G.g6);
    await press(r, "division-page-remove");
    await press(r, "division-page-remove-cancel");
    expect(r.api.callsTo("POST", removePath(G.g6))).toHaveLength(0);
    expect(r.queryByTestId("division-page-remove-dialog")).toBeNull();
    expect(dismissTos(r)).toEqual([]);
  });

  it("[edit_conflict] another admin changed the division: the banner names who, and nothing is removed", async () => {
    const api = newApi(teamsWorld());
    const r = await open(api, G.g6);
    controls(api).changeAsOtherAdmin(G.g6, {
      by: { name: "Marcus Lee", isMe: false },
      at: new Date(Date.now() - 60_000).toISOString(),
      patch: { weightLimitLb: 150 },
    });
    await press(r, "division-page-remove");
    await press(r, "division-page-remove-confirm");
    const banner = r.byTestId("division-page-conflict");
    expect(textOf(banner)).toContain("Marcus Lee changed this a moment ago.");
    expect(textOf(banner)).toContain("Here's what's saved now.");
    expect(dismissTos(r)).toEqual([]);
    expect(textOf(r.byTestId("division-page-limits"))).toContain("Max 150 lb");
  });

  it("[season_archived] a refusal from the service says the season is archived", async () => {
    const api = newApi(teamsWorld());
    api.fail("POST", removePath(G.g6), { status: 409, code: "season_archived" });
    const r = await open(api, G.g6);
    await press(r, "division-page-remove");
    await press(r, "division-page-remove-confirm");
    expect(textOf(r.byTestId("division-page-error"))).toBe(
      "This season is archived. Restore it to make changes.",
    );
    expect(dismissTos(r)).toEqual([]);
  });
});

describe("[US3-3] Edit division", () => {
  it("opens 004's division form under this division (not the season page's)", async () => {
    const r = await open();
    await press(r, "division-edit");
    expect(r.router.lastHref()).toBe(`${divHref(G.g34)}/edit`);
  });
});

describe("[Edge] the division is removed by someone else while the page is open", () => {
  it("on a refetch: announces 'This division was removed.' and dismisses to the season page", async () => {
    const api = newApi(teamsWorld());
    const r = await open(api, G.g6);
    expect(dismissTos(r)).toEqual([]);
    controls(api).removeAsOtherAdmin(G.g6);
    await r.queryClient.refetchQueries({ queryKey: queryKeys.season(ORG1, SID.fall27) });
    await r.settle();
    expect(r.announcements).toContain("This division was removed.");
    expect(dismissTos(r)).toEqual([SEASON_HREF]);
  });

  it("[principal 2] with another screen on top, only that screen acts: nothing until this one is focused again, then once", async () => {
    const api = newApi(teamsWorld());
    const r = await open(api, G.g6);
    await setScreenFocused(false);
    controls(api).removeAsOtherAdmin(G.g6);
    await r.queryClient.refetchQueries({ queryKey: queryKeys.season(ORG1, SID.fall27) });
    await r.settle();
    expect(r.announcements).not.toContain("This division was removed.");
    expect(dismissTos(r)).toEqual([]);
    await setScreenFocused(true);
    await r.settle();
    expect(r.announcements.filter((a) => a === "This division was removed.")).toHaveLength(1);
    expect(dismissTos(r)).toEqual([SEASON_HREF]);
  });

  it("[principal 9] Remove on a division that was already missing (page not in front): 410 leaves right there, once", async () => {
    const api = newApi(teamsWorld());
    const r = await open(api, G.g6);
    await setScreenFocused(false);
    controls(api).removeAsOtherAdmin(G.g6);
    await press(r, "division-page-remove");
    await press(r, "division-page-remove-confirm");
    expect(r.announcements.filter((a) => a === "This division was removed.")).toHaveLength(1);
    expect(dismissTos(r)).toEqual([SEASON_HREF]);
    await setScreenFocused(true);
    await r.settle();
    expect(r.announcements.filter((a) => a === "This division was removed.")).toHaveLength(1);
    expect(dismissTos(r)).toEqual([SEASON_HREF]);
  });

  it("[Edge] its Remove after another admin removed it: 410 gets the same answer", async () => {
    const api = newApi(teamsWorld());
    const r = await open(api, G.g6);
    controls(api).removeAsOtherAdmin(G.g6);
    await press(r, "division-page-remove");
    await press(r, "division-page-remove-confirm");
    expect(r.announcements).toContain("This division was removed.");
    expect(dismissTos(r)).toEqual([SEASON_HREF]);
  });
});

describe("[nav] focus returns to the opener (useReturnFocus)", () => {
  it("opening the page focuses the heading and nothing else", async () => {
    const r = await open();
    expect(r.focus.history()).toEqual(["division-page-heading"]);
  });

  it("back from Add a team focuses Add a team", async () => {
    const r = await open();
    await press(r, "division-add-team");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("division-add-team");
  });

  it("back from Edit division focuses Edit division", async () => {
    const r = await open();
    await press(r, "division-edit");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("division-edit");
  });

  it("back from Archived teams focuses that row", async () => {
    const some = [
      team({ id: TID(6), name: "3rd–4th Aqua", divisionId: G.g34, archived: archivedAt }),
    ];
    const r = await open(newApi(teamsWorld(fall27({ g34: some }))));
    await press(r, "division-archived-teams-row");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("division-archived-teams-row");
  });

  it("back from a team row focuses a team row (the one that opened it)", async () => {
    const r = await open();
    await pressWhere(r, "division-team-row", /3rd–4th Navy/);
    const before = r.focus.history().length;
    await r.nav.refocus();
    expect(r.focus.history().length).toBe(before + 1);
    expect(r.focus.testID()).toBe("division-team-row");
  });

  it("when the opener is gone (the team moved away), focus falls back to the Teams card heading", async () => {
    const api = newApi(teamsWorld());
    const r = await open(api);
    await pressWhere(r, "division-team-row", /3rd–4th White/);
    // Another admin deleted it (a moved team leaves the list the same way): its row is gone.
    controls(api).removeAsOtherAdmin(TID(3));
    await r.queryClient.refetchQueries({ queryKey: queryKeys.season(ORG1, SID.fall27) });
    await r.settle();
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("division-teams-heading");
  });

  it("[US2-2] after a move the page shows 'Moved 5th White to 5th.' and returning focuses that notice", async () => {
    const r = await open();
    await pressWhere(r, "division-team-row", /3rd–4th White/);
    await act(async () => {
      postDivisionNotice(G.g34, "Moved 5th White to 5th.");
    });
    expect(textOf(r.byTestId("division-page-notice"))).toBe("Moved 5th White to 5th.");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("division-page-notice");
  });

  it("[SI-3] archive and delete notices show the same way", async () => {
    await act(async () => {
      postDivisionNotice(G.g5, "Archived 5th Gold.");
    });
    const r = await open(newApi(teamsWorld()), G.g5);
    expect(textOf(r.byTestId("division-page-notice"))).toBe("Archived 5th Gold.");
  });

  it("the notice shows once: not on a later visit", async () => {
    await act(async () => {
      postDivisionNotice(G.g34, "Moved 5th White to 5th.");
    });
    const first = await open();
    expect(first.queryByTestId("division-page-notice")).not.toBeNull();
    await first.view.unmount();
    const later = await open();
    expect(later.queryByTestId("division-page-notice")).toBeNull();
  });

  it("a notice for one division does not show on another", async () => {
    await act(async () => {
      postDivisionNotice(G.g34, "Moved 5th White to 5th.");
    });
    const r = await open(newApi(teamsWorld()), G.g5);
    expect(r.queryByTestId("division-page-notice")).toBeNull();
  });
});

describe("[nav] leaving the page", () => {
  it("the Admin tab tap leaves without a dialog", async () => {
    await expectLeavesViaAdminTab(await open());
  });
});

describe("[Audit] no longer an admin", () => {
  it("a 404 on the season says so and goes to Kids", async () => {
    const api = newApi(teamsWorld());
    const r = await open(api);
    await loseAdminAccess(r, api, queryKeys.season(ORG1, SID.fall27));
    expectNoLongerAdmin(r);
  });

  it("a 404 on Remove does the same", async () => {
    const api = newApi(teamsWorld());
    const r = await open(api, G.g6);
    await r.queryClient.prefetchQuery({
      queryKey: queryKeys.org(ORG1),
      queryFn: () => adminApi.org(ORG1),
    });
    for (const method of ["GET", "POST"] as const) {
      api.fail(
        method,
        /\/v1\/admin\/orgs\//,
        { status: 404, code: "not_found" },
        Number.POSITIVE_INFINITY,
      );
    }
    await press(r, "division-page-remove");
    await press(r, "division-page-remove-confirm");
    expectNoLongerAdmin(r);
  });
});

itIsAccessibleLargest("[SC-007] [Constitution XI]", "division page", (v) =>
  open(newApi(teamsWorld()), G.g34, v),
);
itIsAccessibleLargest("[SC-007] [Constitution XI]", "division page, no teams", (v) =>
  open(newApi(teamsWorld()), G.g6, v),
);
itIsAccessibleLargest("[SC-007] [Constitution XI]", "division page of an archived season", (v) =>
  open(newApi(teamsWorld()), G.arch, v, SID.fall26),
);
itIsAccessibleLargest(
  "[SC-007] [Constitution XI]",
  "division page with the refusal dialog open",
  async (v) => {
    const r = await open(newApi(teamsWorld()), G.g34, v);
    await press(r, "division-page-remove");
    return r;
  },
);
