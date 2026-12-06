/**
 * [US2-AS4, FR-004, FR-011, SC-004, SC-007] The division page with player counts and the "No team yet" card
 * (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/index`, params `{ orgId, seasonId, divisionId }`).
 * Wording (contracts/api.md "Wording"): each team row adds `<n> players` / `1 player` / `No players`; the card `No team yet · <n>` follows the Teams card, rows `<First Last>`,
 * `<gradeLine> · Age <n>`, `Assign` (label `Assign <First Last>`); not shown at 0. Counts come from `DivisionRoster` only (one source per view, contracts/api.md "The path of each new key").
 * Data: `fake-api/rosters.ts` (3rd–4th: Navy 5, Gold 4, White 2; no team: Isaiah Brown, Zoe Martinez, Lily Tran). `ros.seasonCountSkew` makes the SeasonDetail's counts wrong on purpose.
 * Test ids: 005's division-teams-card, division-teams-heading, division-team-row; proposed: division-noteam-card, division-noteam-heading, division-noteam-row-<registrationId>, division-assign-<registrationId>.
 * Excluded from jest and tsc until T028 lands the card. (The Assign sheet itself is in assign-sheet.test.tsx.)
 */
import { describe, expect, it } from "@jest/globals";
import DivisionPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/index";
import type { RenderedApp } from "../_helpers";
import { allText, itIsAccessibleLargest, textOf } from "../_support";
import { REGID, type RosterApi, rosterApi, T } from "../fake-api/rosters";
import { renderApp } from "../render";
import { G, ORG1, SID, testIdOrder } from "../seasons-support";

const open = (
  api: RosterApi = rosterApi(),
  divisionId: string = G.g34,
  extra: Record<string, unknown> = {},
) =>
  renderApp(<DivisionPage />, {
    api,
    params: { orgId: ORG1, seasonId: SID.fall27, divisionId },
    ...extra,
  });
const teamRows = (r: RenderedApp) =>
  r.view.queryAllByTestId("division-team-row").map((n) => textOf(n));
const noTeamRows = (r: RenderedApp) =>
  r.view.queryAllByTestId(/^division-noteam-row-/).map((n) => textOf(n));

describe("[US2-AS4] team rows add their player count", () => {
  it("'5 players', '4 players', '2 players' on Navy, Gold and White (Gold, Navy, White order)", async () => {
    const rows = teamRows(await open());
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatch(/3rd–4th Gold.*4 players/);
    expect(rows[1]).toMatch(/3rd–4th Navy.*5 players/);
    expect(rows[2]).toMatch(/3rd–4th White.*2 players/);
  });
  it("'1 player' and 'No players'", async () => {
    const api = rosterApi();
    for (const x of api.ros.rows) if (x.teamId === T.white && x.id !== REGID(10)) x.teamId = null;
    for (const x of api.ros.rows) if (x.teamId === T.gold) x.teamId = null;
    const rows = teamRows(await open(api));
    expect(rows[0]).toMatch(/3rd–4th Gold.*No players/);
    expect(rows[2]).toMatch(/3rd–4th White.*1 player(?!s)/);
  });
  it("[one source per view] the counts come from the division roster, not from SeasonDetail's playerCount", async () => {
    const api = rosterApi();
    api.ros.seasonCountSkew = 100;
    const r = await open(api);
    expect(teamRows(r)[1]).toMatch(/3rd–4th Navy.*5 players/);
    expect(teamRows(r).join("|")).not.toMatch(/10\d players/);
    expect(r.api.callsTo("GET", new RegExp(`/divisions/${G.g34}/roster$`)).length).toBeGreaterThan(
      0,
    );
    expect(textOf(r.byTestId("division-noteam-heading"))).toBe("No team yet · 3");
  });
});

describe("[US2-AS4, SC-004] the No team yet card", () => {
  it("follows the Teams card; heading 'No team yet · 3'", async () => {
    const r = await open();
    expect(textOf(r.byTestId("division-noteam-heading"))).toBe("No team yet · 3");
    const order = testIdOrder(r);
    expect(order.indexOf("division-teams-card")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("division-noteam-card")).toBeGreaterThan(
      order.indexOf("division-teams-card"),
    );
  });
  it("lists each child's name, grade and age with Assign labelled for the child", async () => {
    const r = await open();
    const rows = noTeamRows(r);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain("Isaiah Brown");
    expect(rows[0]).toContain("Grade 3 · Age 8");
    expect(rows.join("|")).toMatch(/Zoe Martinez.*Grade 4 · Age 9/);
    const assign = r.byTestId(`division-assign-${REGID(13)}`);
    expect(assign.props.accessibilityLabel).toBe("Assign Zoe Martinez");
    expect(textOf(assign)).toContain("Assign");
  });
  it("[T052] a child outside the division's range shows ' · Outside range'; the others don't", async () => {
    const api = rosterApi();
    const brown = api.ros.rows.find((x) => x.id === REGID(12));
    if (brown) brown.grade = "2"; // a grades 3-4 division
    const rows = noTeamRows(await open(api));
    expect(rows[0]).toContain("Isaiah Brown");
    expect(rows[0]).toContain("Grade 2 · Age 8 · Outside range");
    expect(rows.slice(1).join("|")).not.toContain("Outside range");
  });
  it("registrations needing a division are never listed (US2 edge)", async () => {
    const r = await open();
    expect(allText(r)).not.toMatch(/Castillo|Wu/);
    expect(textOf(r.byTestId("division-noteam-heading"))).toBe("No team yet · 3");
  });
  it("with no such registrations the card isn't shown", async () => {
    const api = rosterApi();
    for (const x of api.ros.rows)
      if (x.divisionId === G.g34 && x.teamId === null) x.teamId = T.white;
    const r = await open(api);
    expect(r.queryByTestId("division-noteam-card")).toBeNull();
    expect(r.queryByTestId("division-noteam-heading")).toBeNull();
  });
  it("each division sees only its own: K–2nd lists its 4 and not 3rd–4th's", async () => {
    const r = await open(rosterApi(), G.k2);
    expect(textOf(r.byTestId("division-noteam-heading"))).toBe("No team yet · 4");
    expect(noTeamRows(r).join("|")).not.toMatch(/Brown|Martinez|Tran/);
    expect(noTeamRows(r).join("|")).toMatch(/Kai Park/);
  });
  it("an archived season (or a reader without rosters.manage): the counts show, but there is no Assign", async () => {
    for (const api of [rosterApi({ archivedSeason: true }), rosterApi({ canManage: false })]) {
      const r = await open(api);
      expect(teamRows(r)[1]).toMatch(/Navy.*5 players/);
      expect(r.view.queryAllByTestId(/^division-assign-/)).toHaveLength(0);
    }
  });
  it("a reader who lost registrations.read (roster 404): no counts and no card; the page still works", async () => {
    const api = rosterApi();
    api.ros.noAccess = true;
    const r = await open(api);
    expect(r.queryByTestId("division-noteam-card")).toBeNull();
    expect(teamRows(r)).toHaveLength(3);
    expect(teamRows(r).join("|")).not.toMatch(/players?/);
  });
});

describe("[SC-007] accessibility", () => {
  it("the No team yet heading is a header; the Assign buttons are buttons of at least 44 pt", async () => {
    const r = await open();
    const h = r.byTestId("division-noteam-heading");
    expect(["header", "heading"]).toContain(h.props.accessibilityRole ?? h.props.role);
    for (const b of r.view.getAllByTestId(/^division-assign-/))
      expect(b.props.accessibilityRole ?? b.props.role).toBe("button");
  });
  itIsAccessibleLargest("[SC-007]", "the division page with the No team yet card", (o) =>
    open(rosterApi(), G.g34, o),
  );
});
