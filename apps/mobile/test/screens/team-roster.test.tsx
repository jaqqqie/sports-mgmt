/**
 * [US1-AS1, US1-AS5, US1-AS6, US1-AS7, FR-001, FR-004, FR-011, SC-004, SC-007] The Roster card on the admin team page
 * (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/index`, params `{ orgId, seasonId, divisionId, teamId }`).
 * Wording (contracts/api.md "Wording"): heading `Players · <n>` (040); line `<n> children in <division> have no team` (omitted at 0; opens Add players); `Add players`; row `<First Last>` then
 * `<gradeLine> · Age <n>` (+ ` · Outside range`), sorted by last name then first name; `Remove` (label `Remove <First Last>`); `No players yet`; confirm
 * `Take <First Last> off <team>?` body `The guardians are told.` `Remove` / `Cancel`; read-only for an archived season or team; hidden when the roster read 404s.
 * Data: `fake-api/rosters.ts` (SC-004's example: 3rd–4th Navy holds Adams, Brooks (grade 2: Outside range), Chen, Davis, Nguyen).
 * Test ids proposed (see the header of fake-api/rosters.ts): roster-card, roster-heading, roster-no-team-line, roster-add, roster-row-<id>, roster-remove-<id>,
 * roster-empty, roster-conflict, roster-remove-dialog/-words/-confirm/-cancel.
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import TeamPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/index";
import type { RenderedApp } from "../_helpers";
import { allText, itIsAccessibleLargest, press, textOf } from "../_support";
import { REGID, type RosterApi, rosterApi, T } from "../fake-api/rosters";
import { renderApp } from "../render";
import { G, ORG1, SID } from "../seasons-support";

/** Holds every answer of the fake until `release()`, so a test can tap again while the first write is in flight. */
const holdAnswers = (api: RosterApi) => {
  let release: () => void = () => {};
  const gate = new Promise<void>((res) => {
    release = res;
  });
  const handle = (api as unknown as { handle: (...a: unknown[]) => Promise<unknown> }).handle;
  (api as unknown as { handle: unknown }).handle = async (...a: unknown[]) => {
    await gate;
    return handle(...a);
  };
  return release;
};

const SEASON = `/(tabs)/admin/${ORG1}/seasons/${SID.fall27}`;
const TEAM_PATH = `/v1/admin/orgs/${ORG1}/seasons/${SID.fall27}/registrations`;
const open = (
  api: RosterApi = rosterApi(),
  teamId: string = T.navy,
  divisionId: string = G.g34,
  seasonId: string = SID.fall27,
) =>
  renderApp(<TeamPage />, {
    api,
    params: { orgId: ORG1, seasonId, divisionId, teamId },
  });
const rowIds = (r: RenderedApp) => r.view.queryAllByTestId(/^roster-row-/);
const rowTexts = (r: RenderedApp) => rowIds(r).map((n) => textOf(n));
/** The child's name, which starts the row's spoken label. */
const rowNames = (r: RenderedApp) =>
  rowIds(r).map((n) => String(n.props.accessibilityLabel).split(",")[0]);
const removeBtns = (r: RenderedApp) => r.view.queryAllByTestId(/^roster-remove-[0-9a-f-]{36}$/);

describe("[US1-AS1, SC-004] what the Roster card shows an admin", () => {
  it("the heading counts the team's players", async () => {
    const r = await open();
    expect(textOf(r.byTestId("roster-heading"))).toMatch(/\b5$/);
  });
  it("'<n> in <division> have no team' counts the division's registrations on no team: 3 in 3rd–4th", async () => {
    const r = await open();
    expect(textOf(r.byTestId("roster-no-team-line"))).toMatch(/^3 .*3rd–4th/);
  });
  it("the line opens Add players for those who can add; for others it is only a line", async () => {
    const r = await open();
    await press(r, "roster-no-team-line");
    expect(r.router.lastHref()).toContain("/add-players");
    const reader = await open(rosterApi({ canManage: false }));
    expect(reader.byTestId("roster-no-team-line").props.accessibilityRole).not.toBe("button");
  });
  it("the line is omitted when every registration of the division has a team", async () => {
    const api = rosterApi();
    for (const x of api.ros.rows)
      if (x.divisionId === G.g34 && x.teamId === null) x.teamId = T.white;
    const r = await open(api);
    expect(r.queryByTestId("roster-no-team-line")).toBeNull();
  });
  it("one row per player sorted by last name then first name; ended registrations are not listed", async () => {
    const r = await open();
    const names = rowNames(r);
    expect(names).toEqual(["Noah Adams", "Ella Brooks", "Isla Chen", "Owen Davis", "Ava Nguyen"]);
    expect(allText(r)).not.toContain("Withdrawn");
  });
  it("sorts a tie on last name by first name", async () => {
    const api = rosterApi();
    const ava = api.ros.rows.find((x) => x.id === REGID(1));
    if (ava) ava.lastName = "Adams"; // Adams: Ava before Noah
    const r = await open(api);
    const order = rowNames(r);
    expect(order.indexOf("Ava Adams")).toBeLessThan(order.indexOf("Noah Adams"));
  });
  it("second line 'Grade <n> · Age <n>' (age on the season's as-of date); 'Outside range' only on Ella Brooks", async () => {
    const r = await open();
    const [adams, brooks, , , nguyen] = rowTexts(r);
    expect(adams).toContain("Grade 3 · Age 8");
    expect(nguyen).toContain("Grade 4 · Age 9");
    expect(brooks).toContain("Grade 2 · Age 7 · Outside range");
    expect(rowTexts(r).filter((t) => t.includes("Outside range"))).toHaveLength(1);
  });
  it("each row has Remove, labelled with the child's name", async () => {
    const r = await open();
    expect(removeBtns(r)).toHaveLength(5);
    expect(removeBtns(r).map((n) => n.props.accessibilityLabel)).toEqual([
      "Remove Noah Adams",
      "Remove Ella Brooks",
      "Remove Isla Chen",
      "Remove Owen Davis",
      "Remove Ava Nguyen",
    ]);
    expect(textOf(r.byTestId("roster-add"))).toBe("Add players");
  });
  it("[FR-011] nothing beyond 009's admin view: no birth date, no guardians, no phone", async () => {
    const r = await open();
    expect(allText(r)).not.toMatch(/2018|Born|Guardian|\+1415|\(415\)/);
  });
  it("an empty team says 'No players yet' and still offers Add players", async () => {
    const api = rosterApi();
    for (const x of api.ros.rows) if (x.teamId === T.navy) x.teamId = null;
    const r = await open(api);
    expect(textOf(r.byTestId("roster-heading"))).toMatch(/\b0$/);
    expect(textOf(r.byTestId("roster-empty"))).toBe("No players yet");
    expect(r.queryByTestId("roster-add")).not.toBeNull();
    expect(textOf(r.byTestId("roster-no-team-line"))).toMatch(/^8 /);
  });
  it("a team of another division lists only its own players (5th Navy: 5)", async () => {
    const r = await open(rosterApi(), T.fifthNavy, G.g5);
    expect(textOf(r.byTestId("roster-heading"))).toMatch(/\b5$/);
    expect(rowNames(r).join("|")).not.toContain("Nguyen");
  });
});

describe("[US1-AS1] a player's name opens the registration", () => {
  it("pushes the registration view (US2's Team card is there too)", async () => {
    const r = await open();
    await userEvent.press(r.byTestId(`roster-row-${REGID(3)}`));
    await r.settle();
    expect(r.router.lastHref()).toBe(`${SEASON}/registrations/${REGID(3)}?origin=team`);
  });
});

describe("[US1-AS5] Remove", () => {
  it("asks 'Take Ava Nguyen off 3rd–4th Navy?' with 'The guardians are told.'; sends nothing yet", async () => {
    const api = rosterApi();
    const r = await open(api);
    await press(r, `roster-remove-${REGID(1)}`);
    expect(r.queryByTestId("roster-remove-dialog")).not.toBeNull();
    const words = textOf(r.byTestId("roster-remove-words"));
    expect(words).toContain("Take Ava Nguyen off 3rd–4th Navy?");
    expect(words).toContain("The guardians are told.");
    expect(textOf(r.byTestId("roster-remove-confirm"))).toBe("Remove");
    expect(textOf(r.byTestId("roster-remove-cancel"))).toBe("Cancel");
    expect(api.ros.requests).toEqual([]);
    expect(r.focus.testID()).toBe("roster-remove-words");
  });
  it("confirm sends { expectedVersion, teamId: null }; the row is gone, the count drops, the registration stays", async () => {
    const api = rosterApi();
    const r = await open(api);
    await press(r, `roster-remove-${REGID(1)}`);
    await press(r, "roster-remove-confirm");
    expect(api.ros.requests).toEqual([
      { path: `POST ${TEAM_PATH}/${REGID(1)}/team`, body: { expectedVersion: 1, teamId: null } },
    ]);
    expect(r.queryByTestId(`roster-row-${REGID(1)}`)).toBeNull();
    expect(textOf(r.byTestId("roster-heading"))).toMatch(/\b4$/);
    expect(textOf(r.byTestId("roster-no-team-line"))).toMatch(/^4 /);
    const ava = api.ros.rows.find((x) => x.id === REGID(1));
    expect(ava?.status).toBe("active");
    expect(ava?.teamId).toBeNull();
    expect(r.router.wentBack()).toBe(false);
  });
  it("Cancel changes nothing", async () => {
    const api = rosterApi();
    const r = await open(api);
    await press(r, `roster-remove-${REGID(1)}`);
    await press(r, "roster-remove-cancel");
    expect(api.ros.requests).toEqual([]);
    expect(r.queryByTestId("roster-remove-dialog")).toBeNull();
    expect(rowIds(r)).toHaveLength(5);
  });
  it("[FR-003] another admin changed that registration meanwhile: 009's conflict sentence, the card shows what is saved now", async () => {
    const api = rosterApi();
    const r = await open(api);
    const ava = api.ros.rows.find((x) => x.id === REGID(1));
    if (ava) {
      ava.teamId = T.gold; // another admin moved Ava
      ava.version = 2;
    }
    await press(r, `roster-remove-${REGID(1)}`);
    await press(r, "roster-remove-confirm");
    expect(textOf(r.byTestId("roster-conflict"))).toBe(
      "Dana Whitfield changed this a moment ago. Here's what's saved now.",
    );
    expect(r.queryByTestId(`roster-row-${REGID(1)}`)).toBeNull(); // she is on Gold now
    expect(textOf(r.byTestId("roster-heading"))).toMatch(/\b4$/);
    expect(ava?.teamId).toBe(T.gold); // nothing overwritten
  });
});

describe("[US1-AS7, FR-009] read-only", () => {
  it("an archived season: the roster is listed, no Add players, no Remove", async () => {
    const r = await open(rosterApi({ archivedSeason: true }));
    expect(textOf(r.byTestId("roster-heading"))).toMatch(/\b5$/);
    expect(rowIds(r)).toHaveLength(5);
    expect(r.queryByTestId("roster-add")).toBeNull();
    expect(removeBtns(r)).toHaveLength(0);
  });
  it("an archived team: the roster is listed, no Add players, no Remove", async () => {
    const api = rosterApi();
    const t = api.ros.teams.find((x) => x.id === T.navy);
    if (t) t.archived = true;
    const r = await open(api);
    expect(rowIds(r)).toHaveLength(5);
    expect(r.queryByTestId("roster-add")).toBeNull();
    expect(removeBtns(r)).toHaveLength(0);
  });
  it("a reader without rosters.manage (can.manage false): the same", async () => {
    const r = await open(rosterApi({ canManage: false }));
    expect(rowIds(r)).toHaveLength(5);
    expect(r.queryByTestId("roster-add")).toBeNull();
    expect(removeBtns(r)).toHaveLength(0);
  });
});

describe("[Edge] a registrar or a lost registrations.read", () => {
  it("the roster read answers 404: no Roster card, no 'have no team' count, and no placeholder either", async () => {
    const api = rosterApi();
    api.ros.noAccess = true;
    const r = await open(api);
    expect(r.queryByTestId("roster-card")).toBeNull();
    expect(r.queryByTestId("roster-heading")).toBeNull();
    expect(allText(r)).not.toMatch(/have no team|No players yet/);
    expect(r.queryByTestId("team-page-heading")).not.toBeNull(); // the page itself still works
  });
});

describe("[Navigation, FR-023] focus", () => {
  it("opening the page still focuses the team name heading (006), not the Roster card", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("team-page-heading");
    expect(r.focus.history()).toEqual(["team-page-heading"]);
  });
  it("Add players pushes the picker for this team", async () => {
    const r = await open();
    await press(r, "roster-add");
    expect(r.router.lastHref()).toBe(`${SEASON}/divisions/${G.g34}/teams/${T.navy}/add-players`);
  });
});

describe("[SC-007] accessibility", () => {
  it("the Roster heading is a header", async () => {
    const r = await open();
    const h = r.byTestId("roster-heading");
    const role = h.props.accessibilityRole ?? h.props.role;
    expect(["header", "heading"]).toContain(role);
  });
  it("a row opens the registration: a button named for the child; Remove and Add have names", async () => {
    const r = await open();
    const row = r.byTestId(`roster-row-${REGID(1)}`);
    expect(row.props.accessibilityRole ?? row.props.role).toBe("button");
    expect(String(row.props.accessibilityLabel ?? textOf(row))).toContain("Ava Nguyen");
    expect(r.byTestId(`roster-remove-${REGID(1)}`).props.accessibilityLabel).toBe(
      "Remove Ava Nguyen",
    );
  });
  itIsAccessibleLargest("[SC-007]", "the team page with a Roster card", (o) =>
    renderApp(<TeamPage />, {
      api: rosterApi(),
      params: { orgId: ORG1, seasonId: SID.fall27, divisionId: G.g34, teamId: T.navy },
      ...o,
    }),
  );
});

describe("[Review] Remove: a double tap is one write", () => {
  it("confirming twice while the first save is in flight sends one request", async () => {
    const api = rosterApi();
    const r = await open(api);
    await press(r, `roster-remove-${REGID(1)}`);
    const release = holdAnswers(api);
    const confirm = r.byTestId("roster-remove-confirm");
    await userEvent.press(confirm);
    await userEvent.press(confirm);
    release();
    await r.settle();
    expect(api.ros.requests).toHaveLength(1);
    expect(r.queryByTestId("roster-conflict")).toBeNull();
  });
});
