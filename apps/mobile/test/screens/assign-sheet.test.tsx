/**
 * [US2-AS5, US2-AS6, FR-001, FR-003, SC-002, SC-007] The Assign sheet on the division page
 * (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/index`, params `{ orgId, seasonId, divisionId }`; the sheet is in-screen, not a route).
 * Wording (contracts/api.md "Wording"): title `Put <First Last> on` (focus); one row per active team `<team> · <n> players`; `Cancel`. Tapping a team saves at once: the sheet closes,
 * the row leaves the card, the team's count goes up, and `<First Last> is on <team>.` is announced. 409 shows 009's conflict sentence and the current state.
 * Test ids proposed: assign-sheet, assign-sheet-title, assign-sheet-team-<teamId>, assign-sheet-cancel, division-assign-<registrationId>, division-noteam-conflict.
 * Excluded from jest and tsc until T028 lands the sheet.
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import DivisionPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/index";
import type { RenderedApp } from "../_helpers";
import { allText, itIsAccessibleLargest, press, tapSize, textOf } from "../_support";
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

const ZOE = REGID(13);
const PATH = `POST /v1/admin/orgs/${ORG1}/seasons/${SID.fall27}/registrations/${ZOE}/team`;
const open = (api: RosterApi = rosterApi(), extra: Record<string, unknown> = {}) =>
  renderApp(<DivisionPage />, {
    api,
    params: { orgId: ORG1, seasonId: SID.fall27, divisionId: G.g34 },
    ...extra,
  });
const sheet = async (api: RosterApi = rosterApi(), extra: Record<string, unknown> = {}) => {
  const r = await open(api, extra);
  await press(r, `division-assign-${ZOE}`);
  return r;
};
const noTeamIds = (r: RenderedApp) =>
  r.view.queryAllByTestId(/^division-noteam-row-/).map((n) => String(n.props.testID));

describe("[US2-AS5] what the sheet shows", () => {
  it("title 'Put Zoe Martinez on' gets focus", async () => {
    const r = await sheet();
    expect(r.queryByTestId("assign-sheet")).not.toBeNull();
    expect(r.focus.testID()).toBe("assign-sheet-title");
    expect(textOf(r.byTestId("assign-sheet-title"))).toBe("Put Zoe Martinez on");
  });
  it("one row per active team of the division with its count, in team-name order; Cancel", async () => {
    const r = await sheet();
    const rows = r.view.getAllByTestId(/^assign-sheet-team-/).map((n) => textOf(n));
    expect(rows).toEqual([
      expect.stringContaining("3rd–4th Gold · 4 players"),
      expect.stringContaining("3rd–4th Navy · 5 players"),
      expect.stringContaining("3rd–4th White · 2 players"),
    ]);
    expect(textOf(r.byTestId("assign-sheet-cancel"))).toBe("Cancel");
  });
  it("archived teams and other divisions' teams are not offered", async () => {
    const api = rosterApi();
    const t = api.ros.teams.find((x) => x.id === T.white);
    if (t) t.archived = true;
    const r = await sheet(api);
    expect(r.view.queryAllByTestId(/^assign-sheet-team-/)).toHaveLength(2);
    expect(allText(r)).not.toMatch(/5th Navy|K–2nd Red|3rd–4th White ·/);
  });
  it("the sheet carries nothing about the child beyond the name (no birth date, no guardian)", async () => {
    const r = await sheet();
    expect(textOf(r.byTestId("assign-sheet"))).not.toMatch(/2018|Guardian|Born/);
  });
});

describe("[US2-AS5, SC-002] tapping a team saves at once", () => {
  it("one request { expectedVersion, teamId }; the sheet closes; the row leaves the card; the count goes up; 'Zoe Martinez is on 3rd–4th Navy.' is announced", async () => {
    const api = rosterApi();
    const r = await sheet(api);
    await press(r, `assign-sheet-team-${T.navy}`);
    expect(api.ros.requests).toEqual([
      { path: PATH, body: { expectedVersion: 1, teamId: T.navy } },
    ]);
    expect(r.queryByTestId("assign-sheet")).toBeNull();
    expect(noTeamIds(r)).not.toContain(`division-noteam-row-${ZOE}`);
    expect(textOf(r.byTestId("division-noteam-heading"))).toBe("No team yet · 2");
    expect(textOf(r.view.getAllByTestId("division-team-row")[1] as never)).toMatch(
      /3rd–4th Navy.*6 players/,
    );
    expect(r.announcements).toContain("Zoe Martinez is on 3rd–4th Navy.");
    expect(r.router.calls).toEqual([]); // no navigation at all: two taps, Assign and a team
  });
  it("Cancel closes the sheet and sends nothing", async () => {
    const api = rosterApi();
    const r = await sheet(api);
    await press(r, "assign-sheet-cancel");
    expect(r.queryByTestId("assign-sheet")).toBeNull();
    expect(api.ros.requests).toEqual([]);
    expect(noTeamIds(r)).toContain(`division-noteam-row-${ZOE}`);
  });
});

describe("[US2-AS6, FR-003] another admin changed the registration meanwhile", () => {
  it("409: 009's conflict sentence, the card shows what is saved now, nothing is overwritten", async () => {
    const api = rosterApi();
    const r = await sheet(api);
    const zoe = api.ros.rows.find((x) => x.id === ZOE);
    if (zoe) {
      zoe.teamId = T.white; // the other admin put her on White
      zoe.version = 2;
    }
    await press(r, `assign-sheet-team-${T.navy}`);
    expect(textOf(r.byTestId("division-noteam-conflict"))).toBe(
      "Dana Whitfield changed this a moment ago. Here's what's saved now.",
    );
    expect(zoe?.teamId).toBe(T.white);
    expect(r.queryByTestId("assign-sheet")).toBeNull();
    expect(noTeamIds(r)).not.toContain(`division-noteam-row-${ZOE}`);
    expect(r.announcements.join("|")).not.toContain("Zoe Martinez is on");
  });
  it("a team archived meanwhile (team_archived): nothing saved; the sheet's list refreshes without it", async () => {
    const api = rosterApi();
    const r = await sheet(api);
    const t = api.ros.teams.find((x) => x.id === T.navy);
    if (t) t.archived = true;
    await press(r, `assign-sheet-team-${T.navy}`);
    expect(api.ros.rows.find((x) => x.id === ZOE)?.teamId).toBeNull();
    await press(r, `division-assign-${ZOE}`);
    expect(r.queryByTestId(`assign-sheet-team-${T.navy}`)).toBeNull();
  });
});

describe("[SC-007] accessibility", () => {
  it("the title is a header; each team and Cancel are buttons of at least 44 pt, named for the team and its count", async () => {
    const r = await sheet();
    const t = r.byTestId("assign-sheet-title");
    expect(["header", "heading"]).toContain(t.props.accessibilityRole ?? t.props.role);
    for (const n of r.view.getAllByTestId(/^assign-sheet-team-/)) {
      expect(n.props.accessibilityRole ?? n.props.role).toBe("button");
      expect(tapSize(n).height).toBeGreaterThanOrEqual(44);
      expect(String(n.props.accessibilityLabel ?? textOf(n))).toMatch(/players/);
    }
    expect(tapSize(r.byTestId("assign-sheet-cancel")).height).toBeGreaterThanOrEqual(44);
  });
  itIsAccessibleLargest("[SC-007]", "the Assign sheet", async (o) => {
    const r = await open(rosterApi(), o);
    await press(r, `division-assign-${ZOE}`);
    return r;
  });
});

describe("[Review] a double tap is one write", () => {
  it("tapping a team twice while the first save is in flight sends one request, not a second that conflicts", async () => {
    const api = rosterApi();
    const r = await sheet(api);
    const release = holdAnswers(api);
    const row = r.byTestId(`assign-sheet-team-${T.navy}`);
    await userEvent.press(row);
    await userEvent.press(row);
    release();
    await r.settle();
    expect(api.ros.requests.filter((q) => q.path === PATH)).toHaveLength(1);
    expect(r.queryByTestId("division-noteam-conflict")).toBeNull();
  });
});
