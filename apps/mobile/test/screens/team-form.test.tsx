/**
 * [US1] Add team (`.../divisions/[divisionId]/teams/new`): US1-3/4 (add, validation), FR-001/002/012, ADR 0014 (retry reuses the id),
 * Edge (removed while open, archived season), focus (the name field with the keyboard; "Discard this team?"; Admin tab leaves without
 * asking; write -> `back()`), SC-007. Changing a team is on the team page: `team-settings.test.tsx` (040).
 */
import { describe, expect, it } from "@jest/globals";
import type { SeasonDetail } from "@sm/contracts";
import { fireEvent } from "@testing-library/react-native";
import { queryKeys } from "@/api/keys";
import NewTeam from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/new";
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

const addOpen = (
  api = newApi(teamsWorld()),
  extra: Record<string, unknown> = {},
  divisionId: string = G.g34,
  seasonId: string = SID.fall27,
) => renderApp(<NewTeam />, { api, params: { orgId: ORG1, seasonId, divisionId }, ...extra });

const posts = (r: RenderedApp, divisionId?: string) =>
  r.api.callsTo("POST", addPath(divisionId)).map((c) => c.body as Record<string, unknown>);
const cachedSeason = (r: RenderedApp, seasonId: string = SID.fall27) =>
  r.queryClient.getQueryData(queryKeys.season(ORG1, seasonId)) as SeasonDetail;
const teamsOf = (r: RenderedApp, divisionId: string) =>
  cachedSeason(r)
    .divisions.find((d) => d.id === divisionId)
    ?.teams.map((t) => t.name);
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

describe("[Audit] no longer an admin", () => {
  it("a 404 says so and goes to Home (add)", async () => {
    const api = newApi(teamsWorld());
    const r = await addOpen(api);
    await loseAdminAccess(r, api, queryKeys.season(ORG1, SID.fall27));
    expectNoLongerAdmin(r);
  });
});

itIsAccessibleLargest("[SC-007] [Constitution XI]", "add team", (v) =>
  addOpen(newApi(teamsWorld()), v),
);
