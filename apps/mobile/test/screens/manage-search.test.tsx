/**
 * 020 [US1 AS-6, AS-7] [SC-003] Search on the Manage root: an admin whose check is fresh types at least 2 letters and the root's other
 * parts give way to Players, Families and Teams (names matching anywhere, case ignored), each opening today's page; "No matches";
 * Clear. Registrations are read only once the field is first focused (D4). No search for a coach with no admin role (AS-7).
 * World: 010's roster fake (Fall 2027 of the Chargers: Leo Ortega on 3rd–4th Gold with guardians Priya and Sam Ortega; Lily Tran with no
 * team), with the season's registration window open so its list can be read.
 */
import { describe, expect, it } from "@jest/globals";
import type { SeasonRegistration } from "@sm/contracts";
import { useQuery } from "@tanstack/react-query";
import { act, fireEvent, userEvent, waitFor } from "@testing-library/react-native";
import { queryKeys } from "@/api/keys";
import Manage from "@/app/(tabs)/admin/index";
import { mfaApi } from "@/mfa/client";
import { allText, fill, newApi, press, textOf } from "../_support";
import { mfaStatus } from "../fake-api/mfa";
import {
  exampleTeams,
  REGID,
  ROSTER_PERMISSIONS,
  rosterApi,
  rosterSeason,
  T,
} from "../fake-api/rosters";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";
import { COACH_DETAIL015, COACH_TEAMS015, coachMe015, ID } from "../schedules-support";
import { coltsSeason, ORG1, SID, seasonsWorld } from "../seasons-support";

const fresh = {
  mfa: {
    status: mfaStatus({ factor: "passkey", fresh: true }),
    validCode: "123456",
    rejectPasskey: false,
    failures: 0,
  },
};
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
  return rosterApi({ world: { admin: w.admin, me: w.me, ...fresh } });
};

function Gate() {
  useQuery({ queryKey: queryKeys.mfa, queryFn: mfaApi.status });
  return null;
}
const open = async (a = api()) => {
  const r = await renderApp(
    <>
      <Gate />
      <Manage />
    </>,
    { api: a },
  );
  await waitFor(() => expect(r.queryByTestId("manage-search")).not.toBeNull());
  await r.settle();
  return r;
};
const type = async (r: Awaited<ReturnType<typeof open>>, text: string) => {
  await userEvent.clear(r.byTestId("manage-search"));
  await fill(r, "manage-search", text);
  await r.settle();
};
const REGS = `/v1/admin/orgs/${ORG1}/seasons/${SID.fall27}/registrations`;

describe("[US1 AS-6] search", () => {
  it("reads registrations only once the field is first focused", async () => {
    const a = api();
    const r = await open(a);
    expect(a.callsTo("GET", REGS)).toEqual([]);
    await act(async () => fireEvent(r.byTestId("manage-search"), "focus"));
    await r.settle();
    expect(a.callsTo("GET", REGS)).toHaveLength(1);
  });

  it("[SC-003] 'leo' finds Leo Ortega (case ignored) with his team and season; the root's other parts give way", async () => {
    const r = await open();
    await type(r, "leo");
    expect(r.queryByTestId("manage-results")).not.toBeNull();
    expect(r.queryByTestId("manage-orgs")).toBeNull();
    expect(r.queryByTestId("manage-todo")).toBeNull();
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

  it("one letter searches nothing; 'No matches' when nothing matches; Clear empties the field and brings the root back", async () => {
    const r = await open();
    await type(r, "l");
    expect(r.queryByTestId("manage-results")).toBeNull();
    await type(r, "zzzz");
    expect(r.queryByTestId("manage-no-matches")).not.toBeNull();
    expect(allText(r)).toContain("No matches");
    await press(r, "manage-search-clear");
    expect(r.byTestId("manage-search").props.value).toBe("");
    expect(r.queryByTestId("manage-results")).toBeNull();
    expect(r.queryByTestId("manage-orgs")).not.toBeNull();
  });
});

describe("[US1 AS-7] a coach with no admin role", () => {
  it("has no search field", async () => {
    const r = await renderApp(<Manage />, {
      api: newApi({
        me: coachMe015(aliceMe),
        coach: { teams: COACH_TEAMS015, details: { [ID.navy]: COACH_DETAIL015 } },
      }),
    });
    expect(r.queryByTestId("manage-my-teams")).not.toBeNull();
    expect(r.queryByTestId("manage-search")).toBeNull();
  });
});
