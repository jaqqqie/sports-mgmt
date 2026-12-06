/**
 * [US2-AS2, US2-AS3, US2-AS6, FR-001, FR-002, FR-003, FR-009] The Team card on one registration
 * (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/[registrationId]`, params `{ orgId, seasonId, registrationId }`).
 * Wording (contracts/api.md "Wording"): card heading `Team`; options `<team> · <n> players` / `1 player` / `No players`, the current one marked `now`; `No team`; `Save team`;
 * Needs a division `Place <child> in a division first.` (no choice); archived season: the team as text. Announced after a save: `<First Last> is on <team>.` /
 * `<First Last> has no team.`; focus stays on the Team heading. 409 shows 009's conflict sentence and the current state.
 * Data: `fake-api/rosters.ts` (Lily Tran: 3rd–4th, no team; Leo Ortega: on 3rd–4th Gold; Mia Castillo: needs a division).
 * Test ids proposed: registration-team-heading, registration-team-option-<teamId|none>, registration-team-save, registration-team-needs-division,
 * registration-team-text, registration-team-conflict; 009's registration-child-heading and registration-division stay.
 * Excluded from jest and tsc until T029 lands the card. (The choice's radio and a11y semantics are in team-choice.test.tsx.)
 */
import { describe, expect, it } from "@jest/globals";
import View from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/[registrationId]";
import { allText, press, textOf } from "../_support";
import { REGID, type RosterApi, rosterApi, T } from "../fake-api/rosters";
import { renderApp } from "../render";
import { ORG1, SID } from "../seasons-support";

const LILY = REGID(14);
const LEO = REGID(6);
const MIA = REGID(60);
const open = (id: string, api: RosterApi = rosterApi(), extra: Record<string, unknown> = {}) =>
  renderApp(<View />, {
    api,
    params: { orgId: ORG1, seasonId: SID.fall27, registrationId: id },
    ...extra,
  });
const TEAM_PATH = (id: string) =>
  `POST /v1/admin/orgs/${ORG1}/seasons/${SID.fall27}/registrations/${id}/team`;

describe("[US2-AS2] the Team card follows the Division card", () => {
  it("placed in a division: the division's active teams with player counts, in team-name order, plus No team and Save team", async () => {
    const r = await open(LILY);
    expect(textOf(r.byTestId("registration-team-heading"))).toBe("Team");
    expect(textOf(r.byTestId(`registration-team-option-${T.gold}`))).toContain(
      "3rd–4th Gold · 4 players",
    );
    expect(textOf(r.byTestId(`registration-team-option-${T.navy}`))).toContain(
      "3rd–4th Navy · 5 players",
    );
    expect(textOf(r.byTestId(`registration-team-option-${T.white}`))).toContain(
      "3rd–4th White · 2 players",
    );
    expect(textOf(r.byTestId("registration-team-option-none"))).toContain("No team");
    expect(textOf(r.byTestId("registration-team-save"))).toBe("Save team");
    expect(r.view.queryAllByTestId(/^registration-team-option-/)).toHaveLength(4);
  });
  it("only the division's teams are offered: no 5th or K–2nd team, no archived team", async () => {
    const api = rosterApi();
    api.ros.teams.push({
      id: "e1000000-0000-4000-8000-0000000000aa",
      name: "3rd–4th Old",
      divisionId: "d1000000-0000-4000-8000-000000000001",
      archived: true,
    });
    const r = await open(LILY, api);
    expect(allText(r)).not.toMatch(/5th Navy|K–2nd Red|3rd–4th Old/);
  });
  it("the current team is marked 'now'; a child on no team has 'now' on No team", async () => {
    const leo = await open(LEO);
    expect(textOf(leo.byTestId(`registration-team-option-${T.gold}`))).toContain("now");
    expect(textOf(leo.byTestId(`registration-team-option-${T.navy}`))).not.toContain("now");
    const lily = await open(LILY);
    expect(textOf(lily.byTestId("registration-team-option-none"))).toContain("now");
  });
  it("a count of 1 reads '1 player'; of 0 'No players'", async () => {
    const api = rosterApi();
    for (const x of api.ros.rows) if (x.teamId === T.white && x.id !== REGID(10)) x.teamId = null;
    for (const x of api.ros.rows) if (x.teamId === T.gold) x.teamId = null;
    const r = await open(LILY, api);
    expect(textOf(r.byTestId(`registration-team-option-${T.white}`))).toContain(
      "3rd–4th White · 1 player",
    );
    expect(textOf(r.byTestId(`registration-team-option-${T.gold}`))).toContain(
      "3rd–4th Gold · No players",
    );
  });
  it("Needs a division: 'Place Mia in a division first.' and no choice, no Save team", async () => {
    const r = await open(MIA);
    expect(textOf(r.byTestId("registration-team-needs-division"))).toBe(
      "Place Mia in a division first.",
    );
    expect(r.view.queryAllByTestId(/^registration-team-option-/)).toHaveLength(0);
    expect(r.queryByTestId("registration-team-save")).toBeNull();
  });
  it("an archived season: the team as text, read-only", async () => {
    const r = await open(LEO, rosterApi({ archivedSeason: true }));
    expect(textOf(r.byTestId("registration-team-text"))).toBe("3rd–4th Gold");
    expect(r.view.queryAllByTestId(/^registration-team-option-/)).toHaveLength(0);
    expect(r.queryByTestId("registration-team-save")).toBeNull();
    const none = await open(LILY, rosterApi({ archivedSeason: true }));
    expect(textOf(none.byTestId("registration-team-text"))).toBe("No team");
  });
  it("a reader without rosters.manage: the team as text, no Save", async () => {
    const r = await open(LEO, rosterApi({ canManage: false }));
    expect(textOf(r.byTestId("registration-team-text"))).toBe("3rd–4th Gold");
    expect(r.queryByTestId("registration-team-save")).toBeNull();
  });
  it("the view keeps focusing the child's name on open (009)", async () => {
    const r = await open(LILY);
    expect(r.focus.testID()).toBe("registration-child-heading");
  });
});

describe("[US2-AS3] Save team", () => {
  it("put on: sends { expectedVersion, teamId }; announces 'Lily Tran is on 3rd–4th White.'; focus stays on the Team heading; the choice shows the new count and 'now'", async () => {
    const api = rosterApi();
    const r = await open(LILY, api);
    await press(r, `registration-team-option-${T.white}`);
    await press(r, "registration-team-save");
    expect(api.ros.requests).toEqual([
      { path: TEAM_PATH(LILY), body: { expectedVersion: 1, teamId: T.white } },
    ]);
    expect(r.announcements).toContain("Lily Tran is on 3rd–4th White.");
    expect(r.focus.testID()).toBe("registration-team-heading");
    expect(textOf(r.byTestId(`registration-team-option-${T.white}`))).toContain(
      "3rd–4th White · 3 players",
    );
    expect(textOf(r.byTestId(`registration-team-option-${T.white}`))).toContain("now");
    expect(r.router.wentBack()).toBe(false);
    expect(api.ros.rows.find((x) => x.id === LILY)?.teamId).toBe(T.white);
  });
  it("moved: Leo from Gold to Navy", async () => {
    const api = rosterApi();
    const r = await open(LEO, api);
    await press(r, `registration-team-option-${T.navy}`);
    await press(r, "registration-team-save");
    expect(api.ros.requests[0]?.body).toEqual({ expectedVersion: 1, teamId: T.navy });
    expect(r.announcements).toContain("Leo Ortega is on 3rd–4th Navy.");
  });
  it("taken off: No team sends teamId null; announces 'Leo Ortega has no team.'", async () => {
    const api = rosterApi();
    const r = await open(LEO, api);
    await press(r, "registration-team-option-none");
    await press(r, "registration-team-save");
    expect(api.ros.requests[0]?.body).toEqual({ expectedVersion: 1, teamId: null });
    expect(r.announcements).toContain("Leo Ortega has no team.");
    expect(textOf(r.byTestId("registration-team-option-none"))).toContain("now");
  });
  it("a second save uses the version the first answered (no spurious conflict)", async () => {
    const api = rosterApi();
    const r = await open(LILY, api);
    await press(r, `registration-team-option-${T.white}`);
    await press(r, "registration-team-save");
    await press(r, `registration-team-option-${T.gold}`);
    await press(r, "registration-team-save");
    expect(api.ros.requests[1]?.body).toEqual({ expectedVersion: 2, teamId: T.gold });
    expect(r.queryByTestId("registration-team-conflict")).toBeNull();
  });
});

describe("[US2-AS6, FR-003] two admins change the same registration's team", () => {
  it("the second save is refused with 009's conflict sentence and shows the current state; nothing is overwritten", async () => {
    const api = rosterApi();
    const r = await open(LILY, api);
    const lily = api.ros.rows.find((x) => x.id === LILY);
    if (lily) {
      lily.teamId = T.gold; // the other admin got there first
      lily.version = 2;
    }
    await press(r, `registration-team-option-${T.white}`);
    await press(r, "registration-team-save");
    expect(textOf(r.byTestId("registration-team-conflict"))).toBe(
      "Dana Whitfield changed this a moment ago. Here's what's saved now.",
    );
    expect(lily?.teamId).toBe(T.gold);
    expect(textOf(r.byTestId(`registration-team-option-${T.gold}`))).toContain("now");
    expect(r.announcements.join("|")).not.toContain("Lily Tran is on");
  });
  it("after the conflict a new choice saves", async () => {
    const api = rosterApi();
    const r = await open(LILY, api);
    const lily = api.ros.rows.find((x) => x.id === LILY);
    if (lily) lily.version = 2;
    await press(r, `registration-team-option-${T.white}`);
    await press(r, "registration-team-save");
    await press(r, `registration-team-option-${T.navy}`);
    await press(r, "registration-team-save");
    expect(lily?.teamId).toBe(T.navy);
  });
});

describe("[FR-002, FR-009] refusals the service makes whatever the app shows", () => {
  it("season_archived: the card shows the team as text after the refresh", async () => {
    const api = rosterApi();
    const r = await open(LILY, api);
    api.ros.archivedSeason = true;
    await press(r, `registration-team-option-${T.white}`);
    await press(r, "registration-team-save");
    expect(api.ros.rows.find((x) => x.id === LILY)?.teamId).toBeNull();
    expect(r.router.wentBack()).toBe(false);
    expect(r.queryByTestId("registration-team-save")).toBeNull();
    expect(r.queryByTestId("registration-team-text")).not.toBeNull();
  });
  it("a team archived meanwhile (409 team_archived): nothing saved, the choice refreshes without it", async () => {
    const api = rosterApi();
    const r = await open(LILY, api);
    const t = api.ros.teams.find((x) => x.id === T.white);
    if (t) t.archived = true;
    await press(r, `registration-team-option-${T.white}`);
    await press(r, "registration-team-save");
    expect(api.ros.rows.find((x) => x.id === LILY)?.teamId).toBeNull();
    expect(r.queryByTestId(`registration-team-option-${T.white}`)).toBeNull();
  });
});
