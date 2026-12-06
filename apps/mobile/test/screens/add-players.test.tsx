/**
 * [US1-AS2, US1-AS3, US1-AS4, US1-AS6, FR-002, FR-003, FR-004, SC-001, SC-004, SC-007] Add players, the full-screen picker
 * (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/add-players`, params `{ orgId, seasonId, divisionId, teamId }`).
 * Wording (contracts/api.md "Wording"): title `Add players to <team>` (focus); `Cancel`; filters `No team · <n>` (selected first) and `On another team · <n>`;
 * row checkbox + `<First Last>`, `<gradeLine> · Age <n> · Registered <May 21>`, on the second filter `on <other team>`; footer `<n> registrations in <season> need a division.
 * Place them in a division first.` (omitted at 0); empty `Everyone in <division> is on a team.` / `No one is on another team.`; button `Add players` (disabled, nothing
 * ticked), `Add <n> player(s)`, `Move <n> player(s)` (only moves), `Add <a>, move <m>`. After Add (announced from the response's `result`, not the ticks):
 * `Added <added> player(s) to <team>.` / `Moved <moved> player(s) to <team>.` / `Added <a> player(s) and moved <m> to <team>.` (plan gate answer 3), then `back()`.
 * Data: `fake-api/rosters.ts` (SC-004: Navy's picker "No team · 3" and "On another team · 6"; 2 registrations need a division).
 * Test ids proposed: add-players-title, add-players-cancel, add-players-filter-none, add-players-filter-other, add-players-row-<registrationId>, add-players-empty,
 * add-players-needs-division, add-players-submit, add-players-conflict.
 * Excluded from jest and tsc until T024 lands the screen.
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import AddPlayers from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/add-players";
import { getGoneNotice, setGoneNotice } from "@/features/admin/goneNotice";
import type { RenderedApp } from "../_helpers";
import { allText, itIsAccessibleLargest, press, textOf } from "../_support";
import { REGID, type RosterApi, rosterApi, T } from "../fake-api/rosters";
import { renderApp } from "../render";
import { G, ORG1, SID } from "../seasons-support";

const PLAYERS = `/v1/admin/orgs/${ORG1}/seasons/${SID.fall27}/teams/${T.navy}/players`;
const BROWN = REGID(12);
const MARTINEZ = REGID(13);
const TRAN = REGID(14);
const LEO = REGID(6); // on 3rd–4th Gold
const open = (
  api: RosterApi = rosterApi(),
  teamId: string = T.navy,
  divisionId: string = G.g34,
  extra: Record<string, unknown> = {},
) =>
  renderApp(<AddPlayers />, {
    api,
    params: { orgId: ORG1, seasonId: SID.fall27, divisionId, teamId },
    ...extra,
  });
const rows = (r: RenderedApp) => r.view.queryAllByTestId(/^add-players-row-/);
const names = (r: RenderedApp) => rows(r).map((n) => textOf(n).match(/^[A-Za-z]+ [A-Za-z]+/)?.[0]);
const tick = async (r: RenderedApp, ...ids: string[]) => {
  for (const id of ids) await press(r, `add-players-row-${id}`);
};
const state = (n: { props: Record<string, unknown> }) =>
  (n.props.accessibilityState ?? {}) as {
    selected?: boolean;
    checked?: boolean;
    disabled?: boolean;
  };
const submitText = (r: RenderedApp) => textOf(r.byTestId("add-players-submit"));

describe("[US1-AS2, SC-004] what the picker shows", () => {
  it("title 'Add players to 3rd–4th Navy' gets focus", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("add-players-title");
    expect(textOf(r.byTestId("add-players-title"))).toBe("Add players to 3rd–4th Navy");
  });
  it("filters 'No team · 3' (selected first) and 'On another team · 6'", async () => {
    const r = await open();
    expect(textOf(r.byTestId("add-players-filter-none"))).toBe("No team · 3");
    expect(textOf(r.byTestId("add-players-filter-other"))).toBe("On another team · 6");
    expect(state(r.byTestId("add-players-filter-none")).selected).toBe(true);
    expect(state(r.byTestId("add-players-filter-other")).selected).toBe(false);
  });
  it("No team lists the division's registrations on no team, by last name; each row is an unticked checkbox with its grade, age and date registered", async () => {
    const r = await open();
    expect(names(r)).toEqual(["Isaiah Brown", "Zoe Martinez", "Lily Tran"]);
    const brown = r.byTestId(`add-players-row-${BROWN}`);
    expect(brown.props.accessibilityRole ?? brown.props.role).toBe("checkbox");
    expect(state(brown).checked).toBe(false);
    expect(textOf(brown)).toContain("Grade 3 · Age 8 · Registered May 21");
    expect(textOf(r.byTestId(`add-players-row-${MARTINEZ}`))).toContain("Grade 4 · Age 9");
  });
  it("On another team lists those on Gold and White, each naming its team ('on 3rd–4th Gold'); Navy's own players are not offered", async () => {
    const r = await open();
    await press(r, "add-players-filter-other");
    expect(state(r.byTestId("add-players-filter-other")).selected).toBe(true);
    expect(state(r.byTestId("add-players-filter-none")).selected).toBe(false);
    expect(rows(r)).toHaveLength(6);
    expect(textOf(r.byTestId(`add-players-row-${LEO}`))).toContain("on 3rd–4th Gold");
    expect(textOf(r.byTestId(`add-players-row-${REGID(10)}`))).toContain("on 3rd–4th White");
    expect(allText(r)).not.toContain("Nguyen");
  });
  it("[T052] a registration outside the division's range carries ' · Outside range' on its row, and only that one", async () => {
    const api = rosterApi();
    const brown = api.ros.rows.find((x) => x.id === BROWN);
    if (brown) brown.grade = "2";
    const r = await open(api);
    expect(textOf(r.byTestId(`add-players-row-${BROWN}`))).toContain(
      "Grade 2 · Age 8 · Outside range · Registered May 21",
    );
    expect(textOf(r.byTestId(`add-players-row-${MARTINEZ}`))).not.toContain("Outside range");
  });
  it("a line says how many registrations in the season need a division and to place them first; they are never offered (FR-002)", async () => {
    const r = await open();
    expect(textOf(r.byTestId("add-players-needs-division"))).toBe(
      "2 registrations in Fall 2027 need a division. Place them in a division first.",
    );
    expect(allText(r)).not.toMatch(/Castillo|Wu/);
  });
  it("the line is omitted when none need a division", async () => {
    const api = rosterApi();
    for (const x of api.ros.rows) if (x.divisionId === null) x.divisionId = G.g6;
    const r = await open(api);
    expect(r.queryByTestId("add-players-needs-division")).toBeNull();
  });
  it("an ended registration is never offered (here one that ended while on Gold)", async () => {
    const api = rosterApi();
    const gone = api.ros.rows.find((x) => x.status === "withdrawn");
    if (gone) gone.teamId = T.gold;
    const r = await open(api);
    expect(textOf(r.byTestId("add-players-filter-other"))).toBe("On another team · 6");
    await press(r, "add-players-filter-other");
    expect(allText(r)).not.toContain("Withdrawn");
  });
  it("a team of another division: its own division's registrations ('5th Navy': 0 on no team, 5 on 5th Gold)", async () => {
    const r = await open(rosterApi(), T.fifthNavy, G.g5);
    expect(textOf(r.byTestId("add-players-title"))).toBe("Add players to 5th Navy");
    expect(textOf(r.byTestId("add-players-filter-none"))).toBe("No team · 0");
    expect(textOf(r.byTestId("add-players-filter-other"))).toBe("On another team · 5");
    expect(textOf(r.byTestId("add-players-empty"))).toBe("Everyone in 5th is on a team.");
  });
  it("'No one is on another team.' when the other filter is empty", async () => {
    const api = rosterApi();
    for (const x of api.ros.rows) if (x.teamId === T.fifthGold) x.teamId = T.fifthNavy;
    const r = await open(api, T.fifthNavy, G.g5);
    await press(r, "add-players-filter-other");
    expect(textOf(r.byTestId("add-players-empty"))).toBe("No one is on another team.");
  });
});

describe("[US1-AS3, US1-AS4] the button and what a save sends", () => {
  it("nothing ticked: 'Add players', disabled; pressing sends nothing", async () => {
    const api = rosterApi();
    const r = await open(api);
    expect(submitText(r)).toBe("Add players");
    expect(state(r.byTestId("add-players-submit")).disabled).toBe(true);
    await userEvent.press(r.byTestId("add-players-submit"));
    await r.settle();
    expect(api.ros.requests).toEqual([]);
  });
  it("ticks toggle and the checkbox state follows; one tick reads 'Add 1 player', two 'Add 2 players'", async () => {
    const r = await open();
    await tick(r, MARTINEZ);
    expect(state(r.byTestId(`add-players-row-${MARTINEZ}`)).checked).toBe(true);
    expect(submitText(r)).toBe("Add 1 player");
    await tick(r, BROWN);
    expect(submitText(r)).toBe("Add 2 players");
    expect(state(r.byTestId("add-players-submit")).disabled).toBeFalsy();
    await tick(r, BROWN);
    expect(state(r.byTestId(`add-players-row-${BROWN}`)).checked).toBe(false);
    expect(submitText(r)).toBe("Add 1 player");
  });
  it("only a row from 'On another team': 'Move 1 player'", async () => {
    const r = await open();
    await press(r, "add-players-filter-other");
    await tick(r, LEO);
    expect(submitText(r)).toBe("Move 1 player");
  });
  it("two with no team and one from another team: 'Add 2, move 1' (ticks survive switching the filter)", async () => {
    const r = await open();
    await tick(r, BROWN, MARTINEZ);
    await press(r, "add-players-filter-other");
    await tick(r, LEO);
    await press(r, "add-players-filter-none");
    expect(state(r.byTestId(`add-players-row-${BROWN}`)).checked).toBe(true);
    expect(submitText(r)).toBe("Add 2, move 1");
  });
  it("Add sends every ticked registration with its version in one request, announces from the result, and closes with back()", async () => {
    const api = rosterApi();
    const r = await open(api);
    await tick(r, BROWN, MARTINEZ);
    await press(r, "add-players-submit");
    expect(api.ros.requests).toHaveLength(1);
    expect(api.ros.requests[0]?.path).toBe(`POST ${PLAYERS}`);
    const sentBody = (api.ros.requests[0]?.body ?? { items: [] }) as {
      items: { registrationId: string; expectedVersion: number }[];
    };
    const items = sentBody.items;
    expect(items).toEqual(
      expect.arrayContaining([
        { registrationId: BROWN, expectedVersion: 1 },
        { registrationId: MARTINEZ, expectedVersion: 1 },
      ]),
    );
    expect(items).toHaveLength(2);
    expect(r.announcements).toContain("Added 2 players to 3rd–4th Navy.");
    expect(r.router.calls.at(-1)?.method).toBe("back");
    expect(r.router.hrefs()).toEqual([]); // no push, no replace: the page below is the team page
    expect(api.ros.rows.filter((x) => x.teamId === T.navy && x.status === "active")).toHaveLength(
      7,
    );
  });
  it("one player: 'Added 1 player to 3rd–4th Navy.'", async () => {
    const r = await open();
    await tick(r, TRAN);
    await press(r, "add-players-submit");
    expect(r.announcements).toContain("Added 1 player to 3rd–4th Navy.");
  });
  it("a mixed save moves Leo off Gold: 'Added 2 players and moved 1 to 3rd–4th Navy.'", async () => {
    const api = rosterApi();
    const r = await open(api);
    await tick(r, BROWN, MARTINEZ);
    await press(r, "add-players-filter-other");
    await tick(r, LEO);
    await press(r, "add-players-submit");
    expect(r.announcements).toContain("Added 2 players and moved 1 to 3rd–4th Navy.");
    expect(api.ros.rows.find((x) => x.id === LEO)?.teamId).toBe(T.navy);
  });
  it("only moves: 'Moved 1 player to 3rd–4th Navy.'", async () => {
    const r = await open();
    await press(r, "add-players-filter-other");
    await tick(r, LEO);
    await press(r, "add-players-submit");
    expect(r.announcements).toContain("Moved 1 player to 3rd–4th Navy.");
  });
  it("[US1-AS3, plan gate 3] the announcement is built from the response's result, not the ticks (2 ticked, the server says 1 added and 1 unchanged)", async () => {
    const api = rosterApi();
    api.ros.resultOverride = { added: 1, moved: 0, unchanged: 1 };
    const r = await open(api);
    await tick(r, BROWN, MARTINEZ);
    await press(r, "add-players-submit");
    expect(r.announcements).toContain("Added 1 player to 3rd–4th Navy.");
    expect(r.announcements.join("|")).not.toContain("Added 2 players");
    expect(r.announcements.join("|")).not.toMatch(/unchanged/i);
  });
});

describe("[Navigation] Cancel", () => {
  it("Cancel discards ticks without asking and closes with back(); nothing is sent", async () => {
    const api = rosterApi();
    const r = await open(api);
    await tick(r, BROWN, MARTINEZ);
    await press(r, "add-players-cancel");
    expect(r.queryByTestId("discard-dialog")).toBeNull();
    expect(r.router.calls.at(-1)?.method).toBe("back");
    expect(r.router.hrefs()).toEqual([]);
    expect(api.ros.requests).toEqual([]);
    expect(r.announcements.join("|")).not.toMatch(/Added|Moved/);
  });
  it("the system back with ticks goes without a discard dialog (the Admin tab too)", async () => {
    const r = await open();
    await tick(r, BROWN);
    await r.nav.requestBack();
    expect(r.queryByTestId("discard-dialog")).toBeNull();
    expect(r.nav.left).toBe(true);
  });
});

describe("[US1-AS6, FR-003] another admin changed a ticked child since the picker opened", () => {
  it("nothing is saved; 009's conflict sentence shows; the list refreshes and ticks stay on rows still offered", async () => {
    const api = rosterApi();
    const r = await open(api);
    await tick(r, BROWN, MARTINEZ);
    // Another admin moved Zoe Martinez to K–2nd (she leaves this division) and put Isaiah Brown on White.
    const z = api.ros.rows.find((x) => x.id === MARTINEZ);
    if (z) {
      z.divisionId = G.k2;
      z.version = 2;
    }
    const b = api.ros.rows.find((x) => x.id === BROWN);
    if (b) {
      b.teamId = T.white;
      b.version = 2;
    }
    await press(r, "add-players-submit");
    expect(textOf(r.byTestId("add-players-conflict"))).toBe(
      "Dana Whitfield changed this a moment ago. Here's what's saved now.",
    );
    expect(api.ros.rows.find((x) => x.id === BROWN)?.teamId).toBe(T.white); // nothing saved
    expect(r.router.wentBack()).toBe(false);
    // Zoe is gone from the list; Isaiah is now under 'On another team' and still ticked.
    expect(textOf(r.byTestId("add-players-filter-none"))).toBe("No team · 1");
    await press(r, "add-players-filter-other");
    expect(state(r.byTestId(`add-players-row-${BROWN}`)).checked).toBe(true);
    expect(r.queryByTestId(`add-players-row-${MARTINEZ}`)).toBeNull();
    expect(submitText(r)).toBe("Move 1 player");
    // The next save uses the fresh versions and works.
    await press(r, "add-players-submit");
    expect(api.ros.rows.find((x) => x.id === BROWN)?.teamId).toBe(T.navy);
  });
  it("a registration that ended meanwhile is a conflict too, and its row is gone after the refresh", async () => {
    const api = rosterApi();
    const r = await open(api);
    await tick(r, TRAN, BROWN);
    const t = api.ros.rows.find((x) => x.id === TRAN);
    if (t) {
      t.status = "withdrawn";
      t.version = 2;
    }
    await press(r, "add-players-submit");
    expect(r.queryByTestId("add-players-conflict")).not.toBeNull();
    expect(r.queryByTestId(`add-players-row-${TRAN}`)).toBeNull();
    expect(submitText(r)).toBe("Add 1 player");
  });
});

describe("[Review] the team or its season was archived, or the team deleted, before the save", () => {
  const NOTHING = "Nothing was saved. 3rd–4th Navy or its season was archived.";
  it("409 season_archived: nothing saved, the sentence is announced, back() to the team page; no error text and no blank title", async () => {
    const api = rosterApi();
    const r = await open(api);
    await tick(r, BROWN);
    api.ros.archivedSeason = true;
    await press(r, "add-players-submit");
    expect(r.announcements).toContain(NOTHING);
    expect(r.router.calls.at(-1)?.method).toBe("back");
    expect(r.router.hrefs()).toEqual([]);
    expect(r.queryByTestId("add-players-error")).toBeNull();
    expect(api.ros.rows.find((x) => x.id === BROWN)?.teamId).toBeNull();
  });
  it("409 team_archived: the same sentence and back()", async () => {
    const api = rosterApi();
    const r = await open(api);
    await tick(r, BROWN);
    const navy = api.ros.teams.find((t) => t.id === T.navy);
    if (navy) navy.archived = true;
    await press(r, "add-players-submit");
    expect(r.announcements).toContain(NOTHING);
    expect(r.router.calls.filter((c) => c.method === "back")).toHaveLength(1);
  });
  it("410 with fields.teamId (the team was deleted): back() once, without the archived sentence (the team page says 'This team was removed.')", async () => {
    const api = rosterApi();
    const r = await open(api);
    await tick(r, BROWN);
    api.ros.teams = api.ros.teams.filter((t) => t.id !== T.navy);
    await press(r, "add-players-submit");
    expect(r.announcements.join("|")).not.toContain("Nothing was saved");
    expect(r.router.calls.filter((c) => c.method === "back")).toHaveLength(1);
    expect(r.router.hrefs()).toEqual([]);
  });
  it("a 410 about a registration (no teamId) stays on the picker with the list refreshed", async () => {
    const api = rosterApi();
    const r = await open(api);
    await tick(r, BROWN);
    api.fail("POST", PLAYERS, { status: 410, code: "gone" });
    await press(r, "add-players-submit");
    expect(r.router.wentBack()).toBe(false);
    expect(r.announcements.join("|")).not.toContain("Nothing was saved");
  });
});

describe("[Navigation] lost access", () => {
  it("a 404 on save: 'You no longer have access to registrations for Boerne Youth Chargers.' is announced, then back()", async () => {
    const api = rosterApi();
    const r = await open(api);
    await tick(r, BROWN);
    api.ros.noAccess = true;
    await press(r, "add-players-submit");
    expect(r.announcements).toContain(
      "You no longer have access to registrations for Boerne Youth Chargers.",
    );
    expect(r.router.calls.at(-1)?.method).toBe("back");
  });
  it("[T050] ... and the sentence is also shown as text, in the gone notice the org page reads", async () => {
    const api = rosterApi();
    const r = await open(api);
    await tick(r, BROWN);
    api.ros.noAccess = true;
    await press(r, "add-players-submit");
    expect(getGoneNotice()).toBe(
      "You no longer have access to registrations for Boerne Youth Chargers.",
    );
    setGoneNotice(null);
  });
  it("opened after access was lost (the roster read is a 404): the same sentence and back()", async () => {
    const api = rosterApi();
    api.ros.noAccess = true;
    const r = await open(api);
    expect(r.announcements).toContain(
      "You no longer have access to registrations for Boerne Youth Chargers.",
    );
    expect(r.router.calls.at(-1)?.method).toBe("back");
  });
});

describe("[SC-007] accessibility", () => {
  it("the title is a header; rows are checkboxes named for the child; filters expose selected; the button names the count", async () => {
    const r = await open();
    const t = r.byTestId("add-players-title");
    expect(["header", "heading"]).toContain(t.props.accessibilityRole ?? t.props.role);
    const row = r.byTestId(`add-players-row-${BROWN}`);
    expect(String(row.props.accessibilityLabel ?? textOf(row))).toContain("Isaiah Brown");
    await tick(r, BROWN, MARTINEZ);
    const submit = r.byTestId("add-players-submit");
    expect(String(submit.props.accessibilityLabel ?? textOf(submit))).toBe("Add 2 players");
    expect(typeof state(r.byTestId("add-players-filter-none")).selected).toBe("boolean");
  });
  itIsAccessibleLargest("[SC-007]", "Add players", (o) => open(rosterApi(), T.navy, G.g34, o));
});
