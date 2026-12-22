/**
 * 020 [US1 AS-6] [SC-003], 038 [A6]: search on admin mode's Sign-ups tab. At least 2 letters and the list gives way to Players, Families
 * and Teams of the chosen season (names matching anywhere, case ignored), each opening today's page; "No matches"; Clear. The Sign-ups page
 * opened from another page is the plain list.
 * World: 010's roster fake (Fall 2027 of the Chargers: Leo Ortega on 3rd–4th Gold with guardians Priya and Sam Ortega; Lily Tran with no
 * team), with the season's registration window open so its list can be read.
 */
import { describe, expect, it } from "@jest/globals";
import type { SeasonRegistration } from "@sm/contracts";
import { userEvent } from "@testing-library/react-native";
import SignUps from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/index";
import { TabPageContext } from "@/features/adminMode/tabPage";
import { allText, fill, press, textOf } from "../_support";
import {
  exampleTeams,
  REGID,
  ROSTER_PERMISSIONS,
  rosterApi,
  rosterSeason,
  T,
} from "../fake-api/rosters";
import { renderApp } from "../render";
import { coltsSeason, ORG1, SID, seasonsWorld } from "../seasons-support";

const registration: SeasonRegistration = {
  state: "open",
  closedReason: null,
  closeDate: null,
  link: null,
  shareLine: null,
  registeredCount: 38,
  needsDivisionCount: 2,
  version: 1,
  updatedAt: null,
  updatedBy: null,
  can: { open: false, close: true, changeCloseDate: true, share: true, seeRegistrations: true },
};

const api = () => {
  const w = seasonsWorld({
    org1: [{ ...rosterSeason(exampleTeams()), registration }],
    org2: [coltsSeason()],
    chargersOver: { permissions: ROSTER_PERMISSIONS },
  });
  return rosterApi({ world: { admin: w.admin, me: w.me } });
};

/** The list itself; the filters stay above the results (039), and tapping one ends the search. */
const LIST = "registrations-group-none";
const open = async (a = api(), tab = true) => {
  const r = await renderApp(
    tab ? (
      <TabPageContext.Provider value="signUps">
        <SignUps />
      </TabPageContext.Provider>
    ) : (
      <SignUps />
    ),
    {
      api: a,
      params: { orgId: ORG1, seasonId: SID.fall27 },
    },
  );
  await r.settle();
  return r;
};
const type = async (r: Awaited<ReturnType<typeof open>>, text: string) => {
  await userEvent.clear(r.byTestId("manage-search"));
  await fill(r, "manage-search", text);
  await r.settle();
};

describe("[US1 AS-6] search", () => {
  it("[SC-003] 'leo' finds Leo Ortega (case ignored) with his team and season; the list gives way", async () => {
    const r = await open();
    await type(r, "leo");
    expect(r.queryByTestId("manage-results")).not.toBeNull();
    expect(r.queryByTestId(LIST)).toBeNull();
    const leo = r.byTestId(`manage-result-player-${REGID(6)}`);
    expect(textOf(leo)).toContain("Leo Ortega");
    expect(textOf(leo)).toContain("3rd–4th Gold · Fall 2027");
  });

  it("a player with no team says so: 'No team · Fall 2027'", async () => {
    const r = await open();
    await type(r, "LILY");
    expect(textOf(r.byTestId(`manage-result-player-${REGID(14)}`))).toContain(
      "No team · Fall 2027",
    );
  });

  it("families: a guardian's name finds them, 'Guardian of Leo Ortega', opening the registration", async () => {
    const r = await open();
    await type(r, "priya");
    const priya = r.byTestId(`manage-result-family-${REGID(6)}-0`);
    expect(textOf(priya)).toContain("Priya Ortega");
    expect(textOf(priya)).toContain("Guardian of Leo Ortega");
    await press(r, `manage-result-family-${REGID(6)}-0`);
    expect(r.router.lastHref()).toBe(
      `/(tabs)/admin/${ORG1}/seasons/${SID.fall27}/registrations/${REGID(6)}`,
    );
  });

  it("teams: 'navy' finds the season's Navy teams, each opening today's admin team page", async () => {
    const r = await open();
    await type(r, "navy");
    expect(r.queryByTestId(`manage-result-team-${T.navy}`)).not.toBeNull();
    expect(r.queryByTestId(`manage-result-team-${T.fifthNavy}`)).not.toBeNull();
    expect(textOf(r.byTestId(`manage-result-team-${T.navy}`))).toContain("3rd–4th · Fall 2027");
    await press(r, `manage-result-team-${T.navy}`);
    expect(r.router.lastHref()).toMatch(
      new RegExp(
        `^/\\(tabs\\)/admin/${ORG1}/seasons/${SID.fall27}/divisions/[^/]+/teams/${T.navy}$`,
      ),
    );
    await r.nav.refocus();
    expect(r.focus.testID()).toBe(`manage-result-team-${T.navy}`);
  });

  it("one letter searches nothing; 'No matches' when nothing matches; Clear empties the field and brings the list back", async () => {
    const r = await open();
    await type(r, "l");
    expect(r.queryByTestId("manage-results")).toBeNull();
    await type(r, "zzzz");
    expect(r.queryByTestId("manage-no-matches")).not.toBeNull();
    expect(allText(r)).toContain("No matches");
    await press(r, "manage-search-clear");
    expect(r.byTestId("manage-search").props.value).toBe("");
    expect(r.queryByTestId("manage-results")).toBeNull();
    expect(r.queryByTestId(LIST)).not.toBeNull();
  });

  it("[039] a filter ends the search and shows its list", async () => {
    const r = await open();
    await type(r, "leo");
    await press(r, "registrations-filter-division");
    expect(r.byTestId("manage-search").props.value).toBe("");
    expect(r.queryByTestId("manage-results")).toBeNull();
    expect(r.view.getAllByTestId("registrations-row")).toHaveLength(2);
  });

  it("[A6] the page opened from another page has no search and no season button", async () => {
    const r = await open(api(), false);
    expect(r.queryByTestId(LIST)).not.toBeNull();
    expect(r.queryByTestId("manage-search")).toBeNull();
    expect(r.queryByTestId("admin-season-button")).toBeNull();
  });
});
