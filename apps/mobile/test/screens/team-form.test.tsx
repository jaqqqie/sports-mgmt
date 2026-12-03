/**
 * T012 [US1] [US2] Add team and Edit team
 * (`.../seasons/[seasonId]/divisions/[divisionId]/teams/new` and `.../teams/[teamId]`).
 * US1-3/4 (add, validation), US2-1..7 (edit, move, rename+move in one save, archive, delete, conflict), FR-001/002/003/004/012,
 * ADR 0014 (retry reuses the id), SI-2/3/4/9 (notice after a move, archive and delete notices, full target, target gone),
 * Edge (removed while open, archived season), navigation and focus contract (focus the name field with the keyboard;
 * "Discard this team?"; Admin tab leaves without asking; write -> `back()`), SC-007 (accessibility).
 * Ids (plan Appendix A): team-name, team-name-hint, team-name-error, team-save, team-new-cancel, team-error, team-conflict,
 * team-division-choice, team-division-option, team-division-error, team-archive(-dialog/-confirm/-cancel),
 * team-delete(-dialog/-confirm/-cancel), discard-dialog/-confirm/-cancel.
 *
 * Fixtures are local (see division-page.test.tsx). Assumed of the fake API (T040): team endpoints per contracts/api.md that
 * check `expectedVersion` (409 edit_conflict with the whole season as `current`), refuse a taken name, answer 410 for a
 * removed team/division, sort `Division.teams` with `compareTeamNames`; `controls(api).changeAsOtherAdmin` and
 * `removeAsOtherAdmin` accept team ids; `commitThenDropResponse` accepts the route name "addTeam".
 */
import { describe, expect, it } from "@jest/globals";
import type { SeasonDetail } from "@sm/contracts";
import { fireEvent, userEvent } from "@testing-library/react-native";
import { Text } from "react-native";
import { queryKeys } from "@/api/keys";
import EditTeam from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/edit";
import NewTeam from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/new";
import { formatWhen } from "@/features/common/format";
import { useTeamNotice } from "@/features/staff/teamNotice";
import { useDivisionNotice } from "@/features/teams/divisionNotice";
import type { RenderedApp } from "../_helpers";
import { allText, fill, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { renderApp } from "../render";
import {
  archivedAt,
  coltsSeason,
  controls,
  DID,
  dismissTos,
  div,
  divHref,
  expectLeavesViaAdminTab,
  expectNoLongerAdmin,
  fall26,
  fall27,
  G,
  loseAdminAccess,
  ORG1,
  SEASON_HREF,
  SID,
  season,
  seasonsPath,
  seasonsWorld,
  TID,
  team,
} from "../seasons-support";
import { role, teamStaffEntry } from "../staff-support";

/* ---- local fixtures (Fall 2027 with teams; Fall 2026 archived; Colts as the second tenant) ---- */

/** Fall 2028 (upcoming): its own '3rd–4th' division with no teams, to prove a name can repeat across seasons. */
const GF28 = DID(60);
const fall28 = (): SeasonDetail =>
  season({
    id: SID.fall28,
    name: "Fall 2028",
    startDate: "2028-08-01",
    endDate: "2028-11-12",
    ageAsOf: "2028-09-01",
    divisions: [div({ id: GF28, name: "3rd–4th" }, [])],
  });

/** An archived team in 5th, to prove a taken name counts archived teams (any case). */
const withArchivedInFifth = (): SeasonDetail =>
  fall27({
    g5: [
      team({ id: TID(4), name: "5th Navy", divisionId: G.g5 }),
      team({ id: TID(5), name: "5th Gold", divisionId: G.g5 }),
      team({ id: TID(8), name: "5th Old", divisionId: G.g5, archived: archivedAt }),
    ],
  });

const teamsWorld = (s: SeasonDetail = fall27()) =>
  seasonsWorld({ org1: [s, fall26(), fall28()], org2: [coltsSeason()] });

const ORG_HREF = `/(tabs)/admin/${ORG1}`;
const base = `${seasonsPath()}/${SID.fall27}`;
const addPath = (divisionId: string = G.g34) => `${base}/divisions/${divisionId}/teams`;
const teamPath = (id: number, ...rest: string[]) => [`${base}/teams/${TID(id)}`, ...rest].join("/");

const addOpen = (
  api = newApi(teamsWorld()),
  extra: Record<string, unknown> = {},
  divisionId: string = G.g34,
  seasonId: string = SID.fall27,
) => renderApp(<NewTeam />, { api, params: { orgId: ORG1, seasonId, divisionId }, ...extra });

/**
 * Shows what Edit team posts, through the public hooks: for the division page ("Deleted ...", `postDivisionNotice`) and,
 * since 006 (D-I1), for the team page it returns to ("Moved ...", "Archived ...", `postTeamNotice`).
 */
function NoticeProbe({ divisionId, teamId }: { divisionId: string; teamId: string }) {
  const notice = useDivisionNotice(divisionId) as unknown;
  const teamNotice = useTeamNotice(teamId) as unknown;
  return (
    <>
      <Text testID="notice-probe">{typeof notice === "string" ? notice : ""}</Text>
      <Text testID="team-notice-probe">{typeof teamNotice === "string" ? teamNotice : ""}</Text>
    </>
  );
}

/** Edit team 3rd–4th White (TID 3) from the 3rd–4th division page, unless told otherwise. */
const editOpen = (
  api = newApi(teamsWorld()),
  extra: Record<string, unknown> = {},
  teamId = 3,
  divisionId: string = G.g34,
) =>
  renderApp(
    <>
      <EditTeam />
      <NoticeProbe divisionId={divisionId} teamId={TID(teamId)} />
    </>,
    {
      api,
      params: { orgId: ORG1, seasonId: SID.fall27, divisionId, teamId: TID(teamId) },
      ...extra,
    },
  );

const posts = (r: RenderedApp, divisionId?: string) =>
  r.api.callsTo("POST", addPath(divisionId)).map((c) => c.body as Record<string, unknown>);
const patches = (r: RenderedApp, id = 3) =>
  r.api.callsTo("PATCH", teamPath(id)).map((c) => c.body as Record<string, unknown>);
/** The division page's notice. */
const notice = (r: RenderedApp) => textOf(r.byTestId("notice-probe"));
/** The team page's notice. */
const teamNotice = (r: RenderedApp) => textOf(r.byTestId("team-notice-probe"));
const cachedSeason = (r: RenderedApp, seasonId: string = SID.fall27) =>
  r.queryClient.getQueryData(queryKeys.season(ORG1, seasonId)) as SeasonDetail;
const teamsOf = (r: RenderedApp, divisionId: string) =>
  cachedSeason(r)
    .divisions.find((d) => d.id === divisionId)
    ?.teams.map((t) => t.name);
const clear = (r: RenderedApp, id: string) => userEvent.clear(r.byTestId(id));
async function pickDivision(r: RenderedApp, name: string): Promise<void> {
  const hit = r.view
    .getAllByTestId("team-division-option")
    .find((n) => n.props.accessibilityLabel === name);
  if (!hit) throw new Error(`No division option ${name}`);
  await userEvent.press(hit);
  await r.settle();
}
const optionNames = (r: RenderedApp) =>
  r.view.queryAllByTestId("team-division-option").map((n) => textOf(n).trim());
const selectedOption = (r: RenderedApp) =>
  r.view
    .getAllByTestId("team-division-option")
    .filter((n) => (n.props.accessibilityState as { selected?: boolean } | undefined)?.selected)
    .map((n) => textOf(n).trim());

describe("[US1-3] Add team: the form", () => {
  it("focuses the team name field with the keyboard; title 'Add a team'; the hint; no Division choice", async () => {
    const r = await addOpen();
    expect(r.focus.testID()).toBe("team-name");
    expect(r.focus.keyboardRaised()).toBe(true);
    expect(allText(r)).toContain("Add a team");
    expect(textOf(r.byTestId("team-name-hint"))).toBe(
      "Each team in the season needs its own name.",
    );
    // Spec "Changed after approval": a team is always added from its division's page, so there is no choice.
    expect(r.queryByTestId("team-division-choice")).toBeNull();
    expect(textOf(r.byTestId("team-save"))).toContain("Add team");
  });

  it("posts the name with a client id to this division, then goes back; the division lists it in name order", async () => {
    const r = await addOpen();
    await fill(r, "team-name", "3rd–4th Silver");
    await press(r, "team-save");
    const [b] = posts(r);
    expect(b).toMatchObject({ name: "3rd–4th Silver" });
    expect(b?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(Object.keys(b ?? {}).sort()).toEqual(["id", "name"]);
    expect(r.router.wentBack()).toBe(true);
    expect(dismissTos(r)).toEqual([]);
    // Seeded Navy, Gold, White; Silver sorts between Navy and White (FR-005).
    expect(teamsOf(r, G.g34)).toEqual([
      "3rd–4th Gold",
      "3rd–4th Navy",
      "3rd–4th Silver",
      "3rd–4th White",
    ]);
  });

  it("the name is trimmed", async () => {
    const r = await addOpen();
    await fill(r, "team-name", "  Aces  ");
    await press(r, "team-save");
    expect(posts(r)[0]?.name).toBe("Aces");
  });

  it("[FR-012] [ADR 0014] a retry after a lost answer sends the same id and ends with one team", async () => {
    const api = newApi(teamsWorld());
    const r = await addOpen(api);
    await fill(r, "team-name", "3rd–4th Silver");
    controls(api).commitThenDropResponse("addTeam" as never);
    await press(r, "team-save");
    expect(r.router.wentBack()).toBe(false);
    await press(r, "team-save");
    const bodies = posts(r);
    expect(bodies).toHaveLength(2);
    expect(bodies[1]?.id).toBe(bodies[0]?.id);
    expect(r.router.wentBack()).toBe(true);
    expect(teamsOf(r, G.g34)?.filter((n) => n === "3rd–4th Silver")).toHaveLength(1);
    expect(teamsOf(r, G.g34)).toHaveLength(4);
  });
});

describe("[US1-4] validation: says what to fix next to the field and saves nothing", () => {
  it("empty name", async () => {
    const r = await addOpen();
    await press(r, "team-save");
    expect(textOf(r.byTestId("team-name-error"))).toBe("Enter a team name.");
    expect(posts(r)).toHaveLength(0);
    expect(r.router.wentBack()).toBe(false);
  });

  it("only spaces counts as empty", async () => {
    const r = await addOpen();
    await fill(r, "team-name", "   ");
    await press(r, "team-save");
    expect(textOf(r.byTestId("team-name-error"))).toBe("Enter a team name.");
    expect(posts(r)).toHaveLength(0);
  });

  it("41 characters is too long; 40 is accepted", async () => {
    const r = await addOpen();
    await fireEvent.changeText(r.byTestId("team-name"), "x".repeat(41));
    await press(r, "team-save");
    expect(textOf(r.byTestId("team-name-error"))).toBe("Use 40 characters or fewer.");
    expect(posts(r)).toHaveLength(0);
    await fireEvent.changeText(r.byTestId("team-name"), "x".repeat(40));
    await press(r, "team-save");
    expect(posts(r)[0]?.name).toBe("x".repeat(40));
  });

  it("taken by a team of another division of the season, in another case: refused at the field, nothing sent", async () => {
    const r = await addOpen(); // adding to 3rd-4th; '5th Navy' is in 5th
    await fill(r, "team-name", "5TH navy");
    await press(r, "team-save");
    expect(textOf(r.byTestId("team-name-error"))).toBe(
      "Another team in this season is called 5TH navy.",
    );
    expect(posts(r)).toHaveLength(0);
    expect(r.router.wentBack()).toBe(false);
  });

  it("taken by an ARCHIVED team of the season counts too", async () => {
    const r = await addOpen(newApi(teamsWorld(withArchivedInFifth())));
    await fill(r, "team-name", "5TH OLD");
    await press(r, "team-save");
    expect(textOf(r.byTestId("team-name-error"))).toBe(
      "Another team in this season is called 5TH OLD.",
    );
    expect(posts(r)).toHaveLength(0);
  });

  it("the same name is fine in another season (Fall 2028 has no '3rd–4th Navy')", async () => {
    const r = await addOpen(newApi(teamsWorld()), {}, GF28, SID.fall28);
    await fill(r, "team-name", "3rd–4th Navy");
    await press(r, "team-save");
    expect(
      r.api.callsTo("POST", `${seasonsPath()}/${SID.fall28}/divisions/${GF28}/teams`),
    ).toHaveLength(1);
    expect(r.router.wentBack()).toBe(true);
  });

  it("[name_taken] a name taken meanwhile (stale form): the service's answer shows at the name field", async () => {
    const api = newApi(teamsWorld());
    api.fail("POST", addPath(), { status: 409, code: "name_taken", fields: { name: "taken" } });
    const r = await addOpen(api);
    await fill(r, "team-name", "Aces");
    await press(r, "team-save");
    expect(textOf(r.byTestId("team-name-error"))).toBe(
      "Another team in this season is called Aces.",
    );
    expect(r.router.wentBack()).toBe(false);
  });

  it("[FR-002] [team_limit] a form for a division that filled up meanwhile says so", async () => {
    const api = newApi(teamsWorld());
    api.fail("POST", addPath(), { status: 409, code: "team_limit" });
    const r = await addOpen(api);
    await fill(r, "team-name", "Aces");
    await press(r, "team-save");
    expect(textOf(r.byTestId("team-error"))).toBe(
      "A division can have up to 20 teams, archived ones included.",
    );
    expect(r.router.wentBack()).toBe(false);
  });

  it("[season_archived] a form for an archived season says to restore it", async () => {
    const api = newApi(teamsWorld());
    api.fail("POST", `${seasonsPath()}/${SID.fall26}/divisions/${G.arch}/teams`, {
      status: 409,
      code: "season_archived",
    });
    const r = await addOpen(api, {}, G.arch, SID.fall26);
    await fill(r, "team-name", "Aces");
    await press(r, "team-save");
    expect(textOf(r.byTestId("team-error"))).toBe(
      "This season is archived. Restore it to make changes.",
    );
  });
});

describe("[Edge] Add team while the division or season is removed", () => {
  it("another admin removed the division: 'This division was removed.' and the season page", async () => {
    const api = newApi(teamsWorld());
    const r = await addOpen(api, {}, G.g6);
    controls(api).removeAsOtherAdmin(G.g6);
    await fill(r, "team-name", "Aces");
    await press(r, "team-save");
    expect(r.announcements).toContain("This division was removed.");
    expect(dismissTos(r)).toEqual([SEASON_HREF]);
  });

  it("another admin deleted the season: 004's 'This season was deleted.' and the org page", async () => {
    const api = newApi(teamsWorld());
    const r = await addOpen(api);
    controls(api).removeAsOtherAdmin(SID.fall27);
    await fill(r, "team-name", "Aces");
    await press(r, "team-save");
    expect(r.announcements).toContain("This season was deleted.");
    expect(dismissTos(r)).toContain(ORG_HREF);
  });
});

describe("[nav] Add team: discard", () => {
  it("Cancel with nothing typed goes back without asking", async () => {
    const r = await addOpen();
    await press(r, "team-new-cancel");
    expect(r.queryByTestId("discard-dialog")).toBeNull();
    expect(r.router.wentBack()).toBe(true);
  });

  it("after typing, leaving asks 'Discard this team?'; Keep editing stays, Discard leaves", async () => {
    const r = await addOpen();
    await fill(r, "team-name", "Ac");
    await r.nav.requestBack();
    expect(r.queryByTestId("discard-dialog")).not.toBeNull();
    expect(allText(r)).toContain("Discard this team?");
    expect(allText(r)).toMatch(/What you entered hasn.t been saved\./);
    await press(r, "discard-cancel");
    expect(r.queryByTestId("discard-dialog")).toBeNull();
    expect(r.nav.left).toBe(false);
    await r.nav.requestBack();
    await press(r, "discard-confirm");
    expect(r.nav.left).toBe(true);
  });

  it("the Admin tab tap with typed input leaves without asking", async () => {
    const r = await addOpen();
    await fill(r, "team-name", "Aces");
    await expectLeavesViaAdminTab(r);
  });
});

describe("[US2-1] Edit team: the form", () => {
  it("focuses the name field with the keyboard; title 'Edit team'; the name is prefilled", async () => {
    const r = await editOpen();
    expect(r.focus.testID()).toBe("team-name");
    expect(r.focus.keyboardRaised()).toBe(true);
    expect(allText(r)).toContain("Edit team");
    expect(r.byTestId("team-name").props.value).toBe("3rd–4th White");
    expect(textOf(r.byTestId("team-save"))).toContain("Save");
  });

  it("the Division choice lists the season's divisions only, in division order, with the current one selected", async () => {
    const r = await editOpen();
    expect(r.byTestId("team-division-choice").props.accessibilityRole).toBe("radiogroup");
    // Fall 2027's divisions; none of Fall 2026's or the Colts'.
    expect(optionNames(r)).toEqual(["K–2nd", "3rd–4th", "5th", "6th", "7U"]);
    expect(selectedOption(r)).toEqual(["3rd–4th"]);
    expect(allText(r)).not.toContain("Colts");
  });

  it("offers Archive team and Delete team", async () => {
    const r = await editOpen();
    expect(textOf(r.byTestId("team-archive"))).toContain("Archive team");
    expect(textOf(r.byTestId("team-delete"))).toContain("Delete team");
  });

  it("Save with nothing changed goes back without a request", async () => {
    const r = await editOpen();
    await press(r, "team-save");
    expect(patches(r)).toHaveLength(0);
    expect(r.router.wentBack()).toBe(true);
  });
});

describe("[US2-2] [US2-3] [FR-003] rename, move, or both in one save", () => {
  it("rename only: one PATCH with the loaded version and the name; back; no 'Moved' notice", async () => {
    const r = await editOpen();
    await clear(r, "team-name");
    await fill(r, "team-name", "3rd–4th Platinum");
    await press(r, "team-save");
    expect(patches(r)).toEqual([{ expectedVersion: 1, name: "3rd–4th Platinum" }]);
    expect(r.router.wentBack()).toBe(true);
    expect(dismissTos(r)).toEqual([]);
    expect(notice(r)).toBe("");
    expect(teamNotice(r)).toBe("");
    expect(teamsOf(r, G.g34)).toContain("3rd–4th Platinum");
  });

  it("move only: one PATCH with divisionId; back to the team page; 'Moved 3rd–4th White to 5th.' is announced and posted for the team page", async () => {
    const r = await editOpen();
    await pickDivision(r, "5th");
    expect(selectedOption(r)).toEqual(["5th"]);
    await press(r, "team-save");
    expect(patches(r)).toEqual([{ expectedVersion: 1, divisionId: G.g5 }]);
    expect(r.router.wentBack()).toBe(true);
    expect(r.announcements).toContain("Moved 3rd–4th White to 5th.");
    expect(teamNotice(r)).toBe("Moved 3rd–4th White to 5th.");
    expect(notice(r)).toBe("");
    expect(teamsOf(r, G.g34)).not.toContain("3rd–4th White");
    expect(teamsOf(r, G.g5)).toContain("3rd–4th White");
  });

  it("[SI-2] rename and move together: ONE PATCH with both, and the notice uses the new name", async () => {
    const r = await editOpen();
    await clear(r, "team-name");
    await fill(r, "team-name", "5th White");
    await pickDivision(r, "5th");
    await press(r, "team-save");
    expect(patches(r)).toEqual([{ expectedVersion: 1, name: "5th White", divisionId: G.g5 }]);
    expect(r.announcements).toContain("Moved 5th White to 5th.");
    expect(teamNotice(r)).toBe("Moved 5th White to 5th.");
    expect(r.router.wentBack()).toBe(true);
  });

  it("[team_limit] a move into a division that filled up meanwhile: the target's message under the choice, season refreshed", async () => {
    const api = newApi(teamsWorld());
    api.fail("PATCH", teamPath(3), { status: 409, code: "team_limit" });
    const r = await editOpen(api);
    await pickDivision(r, "5th");
    const reads = r.api.callsTo("GET", base).length;
    await press(r, "team-save");
    expect(textOf(r.byTestId("team-division-error"))).toBe(
      "5th already has 20 teams. Choose another division.",
    );
    expect(r.queryByTestId("team-error")).toBeNull();
    expect(r.api.callsTo("GET", base).length).toBeGreaterThan(reads);
    expect(r.router.wentBack()).toBe(false);
  });

  it("[SI-4] a target that already holds 20 teams (archived included): refused at the choice, nothing sent", async () => {
    const twenty = Array.from({ length: 20 }, (_, i) =>
      team({
        id: TID(300 + i),
        name: `Full ${String(i + 1).padStart(2, "0")}`,
        divisionId: G.g5,
        archived: i < 2 ? archivedAt : null,
      }),
    );
    const r = await editOpen(newApi(teamsWorld(fall27({ g5: twenty }))));
    await pickDivision(r, "5th");
    await press(r, "team-save");
    expect(textOf(r.byTestId("team-division-error"))).toBe(
      "5th already has 20 teams. Choose another division.",
    );
    expect(patches(r)).toHaveLength(0);
    expect(r.router.wentBack()).toBe(false);
  });

  it("rename to a name another team of the season has (any division, any case): refused at the field", async () => {
    const r = await editOpen();
    await clear(r, "team-name");
    await fill(r, "team-name", "5TH GOLD");
    await press(r, "team-save");
    expect(textOf(r.byTestId("team-name-error"))).toBe(
      "Another team in this season is called 5TH GOLD.",
    );
    expect(patches(r)).toHaveLength(0);
  });

  it("changing only the case of its own name is allowed (it is not 'another team')", async () => {
    const r = await editOpen();
    await clear(r, "team-name");
    await fill(r, "team-name", "3rd–4th WHITE");
    await press(r, "team-save");
    expect(patches(r)).toEqual([{ expectedVersion: 1, name: "3rd–4th WHITE" }]);
    expect(r.router.wentBack()).toBe(true);
  });

  it("an empty name is refused at the field", async () => {
    const r = await editOpen();
    await clear(r, "team-name");
    await press(r, "team-save");
    expect(textOf(r.byTestId("team-name-error"))).toBe("Enter a team name.");
    expect(patches(r)).toHaveLength(0);
  });

  it("[SI-9] [Edge] the target division was removed meanwhile: the form stays, the list refreshes, the choice resets, the typed name stays", async () => {
    const api = newApi(teamsWorld());
    const r = await editOpen(api);
    await clear(r, "team-name");
    await fill(r, "team-name", "5th White");
    await pickDivision(r, "5th");
    controls(api).removeAsOtherAdmin(G.g5);
    api.fail("PATCH", teamPath(3), { status: 410, code: "gone", fields: { divisionId: "gone" } });
    await press(r, "team-save");
    expect(textOf(r.byTestId("team-division-error"))).toBe(
      "That division was removed. Choose again.",
    );
    expect(r.router.wentBack()).toBe(false);
    expect(optionNames(r)).toEqual(["K–2nd", "3rd–4th", "6th", "7U"]);
    expect(selectedOption(r)).toEqual(["3rd–4th"]);
    expect(r.byTestId("team-name").props.value).toBe("5th White");
  });

  it("a stale form for an archived team is refused: 'This team is archived. Restore it to make changes.'", async () => {
    const api = newApi(teamsWorld());
    api.fail("PATCH", teamPath(3), { status: 409, code: "team_archived" });
    const r = await editOpen(api);
    await clear(r, "team-name");
    await fill(r, "team-name", "Aces");
    await press(r, "team-save");
    expect(textOf(r.byTestId("team-error"))).toBe(
      "This team is archived. Restore it to make changes.",
    );
    expect(r.router.wentBack()).toBe(false);
  });
});

describe("[US2-4] [FR-004] archive", () => {
  const open5Gold = (api = newApi(teamsWorld())) => editOpen(api, {}, 5, G.g5);

  it("asks 'Archive 5th Gold?'; Archive posts the version, goes back (not dismissTo) to the team page and posts 'Archived 5th Gold.' there", async () => {
    const r = await open5Gold();
    await press(r, "team-archive");
    expect(r.queryByTestId("team-archive-dialog")).not.toBeNull();
    expect(allText(r)).toContain("Archive 5th Gold?");
    expect(allText(r)).toMatch(/It leaves the Teams card\. You can restore it later\./);
    expect(r.api.callsTo("POST", teamPath(5, "archive"))).toHaveLength(0);
    await press(r, "team-archive-confirm");
    expect(r.api.callsTo("POST", teamPath(5, "archive"))[0]?.body).toEqual({ expectedVersion: 1 });
    expect(r.router.wentBack()).toBe(true);
    expect(dismissTos(r)).toEqual([]);
    expect(r.announcements).toContain("Archived 5th Gold.");
    expect(teamNotice(r)).toBe("Archived 5th Gold.");
    expect(notice(r)).toBe("");
    const archived = cachedSeason(r).divisions.find((d) => d.id === G.g5);
    expect(archived?.teamCount).toBe(1);
    expect(archived?.archivedTeamCount).toBe(1);
  });

  it("cancelling archives nothing", async () => {
    const r = await open5Gold();
    await press(r, "team-archive");
    await press(r, "team-archive-cancel");
    expect(r.api.callsTo("POST", teamPath(5, "archive"))).toHaveLength(0);
    expect(r.queryByTestId("team-archive-dialog")).toBeNull();
    expect(r.router.wentBack()).toBe(false);
  });

  it("[team_archived] a stale refusal shows 'Restore it to make changes.'", async () => {
    const api = newApi(teamsWorld());
    api.fail("POST", teamPath(5, "archive"), { status: 409, code: "team_archived" });
    const r = await open5Gold(api);
    await press(r, "team-archive");
    await press(r, "team-archive-confirm");
    expect(textOf(r.byTestId("team-error"))).toBe(
      "This team is archived. Restore it to make changes.",
    );
  });
});

describe("[US2-6] [FR-004] delete", () => {
  const open5Navy = (api = newApi(teamsWorld())) => editOpen(api, {}, 4, G.g5);

  it("asks 'Delete 5th Navy?' / 'This can't be undone.'; Delete posts the version, `dismissTo` the division page (the team page is gone too) and posts 'Deleted 5th Navy.'", async () => {
    const r = await open5Navy();
    await press(r, "team-delete");
    expect(r.queryByTestId("team-delete-dialog")).not.toBeNull();
    expect(allText(r)).toContain("Delete 5th Navy?");
    expect(allText(r)).toMatch(/This can.t be undone\./);
    expect(r.api.callsTo("POST", teamPath(4, "delete"))).toHaveLength(0);
    await press(r, "team-delete-confirm");
    expect(r.api.callsTo("POST", teamPath(4, "delete"))[0]?.body).toEqual({ expectedVersion: 1 });
    expect(r.router.wentBack()).toBe(false);
    expect(dismissTos(r)).toEqual([divHref(G.g5)]);
    expect(r.announcements).toContain("Deleted 5th Navy.");
    expect(notice(r)).toBe("Deleted 5th Navy.");
    expect(teamsOf(r, G.g5)).toEqual(["5th Gold"]);
  });

  it("cancelling deletes nothing", async () => {
    const r = await open5Navy();
    await press(r, "team-delete");
    await press(r, "team-delete-cancel");
    expect(r.api.callsTo("POST", teamPath(4, "delete"))).toHaveLength(0);
    expect(r.queryByTestId("team-delete-dialog")).toBeNull();
  });
});

describe("[US2-6] [FR-004] delete is refused while the team has coaches (006, spec Edge 'Deleting a team')", () => {
  const COACH = role({
    key: "coach",
    label: "Coach",
    pluralLabel: "Coaches",
    positions: { head: "Head coach", assistant: "Assistant" },
    permissions: ["own_teams.read"],
  });
  const coachOn = (position: "head" | "assistant" = "head") =>
    teamStaffEntry({
      kind: "member",
      firstName: "Luis",
      lastName: "Ortega",
      roleKey: "coach",
      position,
    });
  const pendingInvite = () =>
    teamStaffEntry({
      kind: "invite",
      inviteeName: "Ashley Moore",
      roleKey: "coach",
      position: "assistant",
    });
  const withStaff = (staff: ReturnType<typeof coachOn | typeof pendingInvite>[]) => {
    const s = fall27({
      g5: [
        team({ id: TID(4), name: "5th Navy", divisionId: G.g5, staff }),
        team({ id: TID(5), name: "5th Gold", divisionId: G.g5 }),
      ],
    });
    return { ...teamsWorld(s), roles: [COACH] };
  };
  const dialog = "team-delete-refused-dialog";

  it("a team with a coach: Delete shows the OK-only refusal and sends nothing", async () => {
    const r = await editOpen(newApi(withStaff([coachOn()])), {}, 4, G.g5);
    await press(r, "team-delete");
    expect(r.queryByTestId(dialog)).not.toBeNull();
    expect(r.queryByTestId("team-delete-dialog")).toBeNull(); // not asked 'Delete 5th Navy?'
    expect(allText(r)).toContain("5th Navy still has coaches");
    expect(allText(r)).toContain("Remove 5th Navy's coaches first, or archive it.");
    expect(r.queryByTestId("team-delete-refused-cancel")).toBeNull(); // OK only
    expect(r.api.callsTo("POST", teamPath(4, "delete"))).toHaveLength(0);
    await press(r, "team-delete-refused-confirm");
    expect(r.queryByTestId(dialog)).toBeNull();
    expect(r.api.callsTo("POST", teamPath(4, "delete"))).toHaveLength(0);
    expect(r.router.wentBack()).toBe(false);
    expect(dismissTos(r)).toEqual([]);
  });

  it("a pending coach invite counts too", async () => {
    const r = await editOpen(newApi(withStaff([pendingInvite()])), {}, 4, G.g5);
    await press(r, "team-delete");
    expect(r.queryByTestId(dialog)).not.toBeNull();
    expect(r.api.callsTo("POST", teamPath(4, "delete"))).toHaveLength(0);
  });

  it("a team with no coach is asked as before", async () => {
    const r = await editOpen(newApi(withStaff([coachOn()])), {}, 5, G.g5);
    await press(r, "team-delete");
    expect(r.queryByTestId("team-delete-dialog")).not.toBeNull();
    expect(r.queryByTestId(dialog)).toBeNull();
  });

  it("[team_has_staff] a coach added meanwhile: the API's refusal shows the same dialog, nothing is deleted", async () => {
    const api = newApi(withStaff([]));
    const r = await editOpen(api, {}, 4, G.g5);
    api.fail("POST", teamPath(4, "delete"), { status: 409, code: "team_has_staff" });
    await press(r, "team-delete");
    await press(r, "team-delete-confirm");
    expect(r.queryByTestId(dialog)).not.toBeNull();
    expect(r.queryByTestId("team-error")).toBeNull();
    expect(r.router.wentBack()).toBe(false);
    expect(dismissTos(r)).toEqual([]);
  });
});

describe("[Edge] the team or its division is removed by someone else while the form is open (410 gone)", () => {
  it("Save after the team was deleted: 'This team was removed.' and `dismissTo` the division page (the team page under it is gone too)", async () => {
    const api = newApi(teamsWorld());
    const r = await editOpen(api);
    controls(api).removeAsOtherAdmin(TID(3));
    await clear(r, "team-name");
    await fill(r, "team-name", "Aces");
    await press(r, "team-save");
    expect(r.announcements).toContain("This team was removed.");
    expect(r.router.wentBack()).toBe(false);
    expect(dismissTos(r)).toEqual([divHref(G.g34)]);
  });

  it("Save after the team's division was removed too: the season page, past the division page", async () => {
    const api = newApi(teamsWorld());
    const r = await editOpen(api);
    controls(api).removeAsOtherAdmin(G.g34);
    await clear(r, "team-name");
    await fill(r, "team-name", "Aces");
    await press(r, "team-save");
    expect(r.announcements).toContain("This team was removed.");
    expect(dismissTos(r)).toEqual([SEASON_HREF]);
  });

  it("[converge 7] deleted by someone else while open, seen on a refetch: announced, `dismissTo` the division page, typing untouched", async () => {
    const api = newApi(teamsWorld());
    const r = await editOpen(api);
    await clear(r, "team-name");
    await fill(r, "team-name", "Aces");
    controls(api).removeAsOtherAdmin(TID(3));
    await r.queryClient.refetchQueries({ queryKey: queryKeys.season(ORG1, SID.fall27) });
    await r.settle();
    expect(r.announcements.filter((a) => a === "This team was removed.")).toHaveLength(1);
    expect(r.router.wentBack()).toBe(false);
    expect(dismissTos(r)).toEqual([divHref(G.g34)]);
    expect(r.byTestId("team-name").props.value).toBe("Aces");
  });

  it("[converge 7] its division removed too: the season page, once", async () => {
    const api = newApi(teamsWorld());
    const r = await editOpen(api);
    controls(api).removeAsOtherAdmin(G.g34);
    await r.queryClient.refetchQueries({ queryKey: queryKeys.season(ORG1, SID.fall27) });
    await r.settle();
    expect(r.announcements.filter((a) => a === "This team was removed.")).toHaveLength(1);
    expect(dismissTos(r)).toEqual([SEASON_HREF]);
    expect(r.router.wentBack()).toBe(false);
  });

  it("its own Delete is not announced as someone else's", async () => {
    const r = await editOpen(newApi(teamsWorld()), {}, 4, G.g5);
    await press(r, "team-delete");
    await press(r, "team-delete-confirm");
    expect(r.announcements).not.toContain("This team was removed.");
    expect(r.router.calls.filter((c) => c.method === "dismissTo")).toHaveLength(1);
    expect(r.router.calls.filter((c) => c.method === "back")).toHaveLength(0);
  });

  it("Archive after the team was deleted does the same", async () => {
    const api = newApi(teamsWorld());
    const r = await editOpen(api);
    controls(api).removeAsOtherAdmin(TID(3));
    await press(r, "team-archive");
    await press(r, "team-archive-confirm");
    expect(r.announcements).toContain("This team was removed.");
    expect(dismissTos(r)).toEqual([divHref(G.g34)]);
  });

  it("[SC-004] a team id of another org: nothing of org 2 is shown, and it reads as removed", async () => {
    const r = await editOpen(newApi(teamsWorld()), {}, 50);
    expect(allText(r)).not.toContain("Colts");
    expect(r.announcements).toContain("This team was removed.");
  });
});

describe("[US2-7] [FR-012] edit conflict: who and when are separate choices", () => {
  const FIVE_MIN = 5 * 60 * 1000;
  const cases = [
    [
      "exactly 5 minutes ago, named",
      FIVE_MIN,
      { name: "Marcus Lee", isMe: false as const },
      "Marcus Lee",
      "moment",
    ],
    [
      "5 minutes 1 second ago, named",
      FIVE_MIN + 1000,
      { name: "Marcus Lee", isMe: false as const },
      "Marcus Lee",
      "time",
    ],
    ["exactly 5 minutes ago, no name", FIVE_MIN, null, "Another admin", "moment"],
    ["5 minutes 1 second ago, no name", FIVE_MIN + 1000, null, "Another admin", "time"],
  ] as const;

  it.each(cases)("%s", async (_n, ago, by, who, when) => {
    const api = newApi(teamsWorld());
    const r = await editOpen(api);
    const changedAt = new Date(Date.now() - ago).toISOString();
    controls(api).changeAsOtherAdmin(TID(3), {
      by,
      at: changedAt,
      patch: { name: "3rd–4th Platinum" },
    });
    await fill(r, "team-name", " Varsity");
    await press(r, "team-save");
    const banner = r.byTestId("team-conflict");
    expect(
      banner.props.accessibilityRole === "alert" ||
        banner.props.role === "alert" ||
        banner.props.accessibilityLiveRegion,
    ).toBeTruthy();
    const text = textOf(banner);
    const wording = when === "moment" ? "a moment ago" : `at ${formatWhen(changedAt)}`;
    expect(text).toContain(`${who} changed this ${wording}.`);
    expect(text).toContain("Here's what's saved now.");
    if (when === "moment") expect(text).not.toMatch(/changed this at /);
    else expect(text).not.toContain("a moment ago");
  });

  it("shows the saved values, overwrites nothing, and saving again uses the new version", async () => {
    const api = newApi(teamsWorld());
    const r = await editOpen(api);
    controls(api).changeAsOtherAdmin(TID(3), {
      by: { name: "Marcus Lee", isMe: false },
      at: new Date(Date.now() - 60_000).toISOString(),
      patch: { name: "3rd–4th Platinum" },
    });
    await fill(r, "team-name", " Varsity");
    await press(r, "team-save");
    expect(patches(r)).toHaveLength(1);
    expect(r.router.wentBack()).toBe(false);
    expect(r.byTestId("team-name").props.value).toBe("3rd–4th Platinum");
    expect(teamsOf(r, G.g34)).toContain("3rd–4th Platinum");
    await fill(r, "team-name", " Varsity");
    await press(r, "team-save");
    expect(patches(r)).toHaveLength(2);
    expect(patches(r)[1]).toEqual({ expectedVersion: 2, name: "3rd–4th Platinum Varsity" });
    expect(r.router.wentBack()).toBe(true);
  });

  it("archive after another admin changed the team shows the same banner, and archives nothing", async () => {
    const api = newApi(teamsWorld());
    const r = await editOpen(api);
    controls(api).changeAsOtherAdmin(TID(3), {
      by: { name: "Marcus Lee", isMe: false },
      at: new Date(Date.now() - 60_000).toISOString(),
      patch: { name: "3rd–4th Platinum" },
    });
    await press(r, "team-archive");
    await press(r, "team-archive-confirm");
    expect(textOf(r.byTestId("team-conflict"))).toContain("Marcus Lee changed this a moment ago.");
    expect(r.router.wentBack()).toBe(false);
  });

  it("[PE-6] the caller's own change reads 'You'", async () => {
    for (const ago of [60_000, 3_600_000]) {
      const api = newApi(teamsWorld());
      const r = await editOpen(api);
      const changedAt = new Date(Date.now() - ago).toISOString();
      controls(api).changeAsOtherAdmin(TID(3), {
        by: { name: "Alice Rivera", isMe: true },
        at: changedAt,
        patch: { name: "3rd–4th Platinum" },
      });
      await fill(r, "team-name", " Varsity");
      await press(r, "team-save");
      const text = textOf(r.byTestId("team-conflict"));
      expect(text).toContain(
        ago < 300_000
          ? "You changed this a moment ago."
          : `You changed this at ${formatWhen(changedAt)}.`,
      );
      expect(text).not.toContain("Alice");
    }
  });
});

describe("[nav] Edit team: discard", () => {
  it("unchanged: leaving asks nothing", async () => {
    const r = await editOpen();
    await r.nav.requestBack();
    expect(r.queryByTestId("discard-dialog")).toBeNull();
    expect(r.nav.left).toBe(true);
  });

  it("changed: asks 'Discard changes?'; Keep editing stays, Discard leaves", async () => {
    const r = await editOpen();
    await fill(r, "team-name", "X");
    await r.nav.requestBack();
    expect(allText(r)).toContain("Discard changes?");
    await press(r, "discard-cancel");
    expect(r.nav.left).toBe(false);
    await r.nav.requestBack();
    await press(r, "discard-confirm");
    expect(r.nav.left).toBe(true);
  });

  it("a changed division choice counts as a change", async () => {
    const r = await editOpen();
    await pickDivision(r, "5th");
    await r.nav.requestBack();
    expect(allText(r)).toContain("Discard changes?");
  });

  it("the Admin tab tap with typed input leaves without asking", async () => {
    const r = await editOpen();
    await fill(r, "team-name", "X");
    await expectLeavesViaAdminTab(r);
  });
});

describe("[PE-1] a background refetch does not take the typing away", () => {
  it("keeps what was typed when a newer version arrives; saving then shows the conflict banner", async () => {
    const api = newApi(teamsWorld());
    const r = await editOpen(api);
    await fill(r, "team-name", " Varsity");
    controls(api).changeAsOtherAdmin(TID(3), {
      by: { name: "Marcus Lee", isMe: false },
      at: new Date().toISOString(),
      patch: { name: "3rd–4th Platinum" },
    });
    await r.queryClient.refetchQueries({ queryKey: queryKeys.season(ORG1, SID.fall27) });
    await r.settle();
    expect(r.byTestId("team-name").props.value).toBe("3rd–4th White Varsity");
    expect(r.queryByTestId("team-conflict")).toBeNull();
    await press(r, "team-save");
    expect(patches(r)[0]).toMatchObject({ expectedVersion: 1 });
    expect(textOf(r.byTestId("team-conflict"))).toContain("Marcus Lee changed this");
    expect(r.byTestId("team-name").props.value).toBe("3rd–4th Platinum");
  });
});

describe("[Audit] no longer an admin", () => {
  // One render per test: two in one test ran close to jest's 5 s limit on a loaded machine (the flake).
  it("a 404 says so and goes to Kids (edit)", async () => {
    const api = newApi(teamsWorld());
    const r = await editOpen(api);
    await loseAdminAccess(r, api, queryKeys.season(ORG1, SID.fall27));
    expectNoLongerAdmin(r);
  });

  it("a 404 says so and goes to Kids (add)", async () => {
    const api = newApi(teamsWorld());
    const r = await addOpen(api);
    await loseAdminAccess(r, api, queryKeys.season(ORG1, SID.fall27));
    expectNoLongerAdmin(r);
  });
});

itIsAccessibleLargest("[SC-007] [Constitution XI]", "add team", (v) =>
  addOpen(newApi(teamsWorld()), v),
);
itIsAccessibleLargest("[SC-007] [Constitution XI]", "edit team", (v) =>
  editOpen(newApi(teamsWorld()), v),
);
itIsAccessibleLargest(
  "[SC-007] [Constitution XI]",
  "edit team with the archive dialog open",
  async (v) => {
    const r = await editOpen(newApi(teamsWorld()), v);
    await press(r, "team-archive");
    return r;
  },
);
