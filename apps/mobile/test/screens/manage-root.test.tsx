/**
 * 020 [US1] The Manage root (`@/app/(tabs)/admin/index` → `ManageScreen`; the gates are not part of the screen, see manage-gate.test.tsx).
 * AS-1 (heading "Manage", then the parts that apply, in order), AS-2 (My teams cards with Roster, Schedule and Chat), AS-4 (org cards
 * and league rows with counts), AS-5 (a coach who is an admin and whose check is not fresh: today's row "Organizations and leagues",
 * and no admin read at all), AS-7 (no search for a coach), FR-009 (`expectAccessible`, light/dark, phone/iPad, largest text), the
 * navigation contract (focus on "Manage"; Back focuses the opener). To do: manage-todo.test.tsx; search: manage-search.test.tsx.
 *
 * The root reads the two-step check from what the phone already has (a gate's `GET /v1/mfa`), never by itself: `Gate` below stands in
 * for the admin gate that sits in front of an admin-only root.
 */
import { describe, expect, it } from "@jest/globals";
import { useQuery } from "@tanstack/react-query";
import { waitFor } from "@testing-library/react-native";
import { queryKeys } from "@/api/keys";
import Manage from "@/app/(tabs)/admin/index";
import { mfaApi } from "@/mfa/client";
import { allText, itIsAccessibleLargest, newApi, press } from "../_support";
import { ADMIN_PERMISSIONS, AID, adminWorld, chargers, colts } from "../admin-fixtures";
import { chatOn, roomRow } from "../fake-api/chat";
import { hcyfl, LID, leagueApi, leagueWorld } from "../fake-api/leagues-fixtures";
import { mfaStatus } from "../fake-api/mfa";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";
import {
  COACH_DETAIL015,
  COACH_TEAMS015,
  coachMe015,
  expectTapTargets,
  holdGets,
  ID,
  testIdsIn,
} from "../schedules-support";

const fresh = {
  mfa: {
    status: mfaStatus({ factor: "passkey", fresh: true }),
    validCode: "123456",
    rejectPasskey: false,
    failures: 0,
  },
};
const coachWorld = { coach: { teams: COACH_TEAMS015, details: { [ID.navy]: COACH_DETAIL015 } } };
const coachOnly = () => newApi({ me: coachMe015(aliceMe), ...coachWorld });
const adminOnly = (orgs = [chargers()]) => newApi({ ...adminWorld(orgs), ...fresh } as never);
const both = (orgs = [chargers(), colts()], checked = false) => {
  const w = adminWorld(orgs);
  return newApi({
    ...w,
    me: coachMe015(w.me as never, orgs.length),
    ...coachWorld,
    ...(checked ? fresh : null),
  } as never);
};

/** What `AdminGate` does in front of an admin-only root: it reads the check, so the root finds it on the phone. */
function Gate() {
  useQuery({ queryKey: queryKeys.mfa, queryFn: mfaApi.status });
  return null;
}
const open = (api = coachOnly(), extra: Record<string, unknown> = {}, gate = false) =>
  renderApp(
    <>
      {gate ? <Gate /> : null}
      <Manage />
    </>,
    { api, ...extra },
  );

describe("[US1 AS-1] [AS-2] a coach with no admin role", () => {
  it("sees 'Manage', then My teams as cards; no search, no To do, no admin row, no admin or check read", async () => {
    const api = coachOnly();
    const r = await open(api);
    expect(r.byTestId("manage-title")).toBeTruthy();
    expect(allText(r)).toContain("Manage");
    expect(r.queryByTestId("manage-my-teams")).not.toBeNull();
    expect(r.queryByTestId(`manage-team-card-${ID.navy}`)).not.toBeNull();
    expect(allText(r)).toContain("3rd–4th Navy");
    expect(r.queryByTestId("manage-search")).toBeNull();
    expect(r.queryByTestId("manage-todo")).toBeNull();
    expect(r.queryByTestId("manage-orgs")).toBeNull();
    expect(r.queryByTestId("manage-admin-row")).toBeNull();
    expect(r.queryByTestId("manage-root")).not.toBeNull();
    expect(api.callsTo("GET", /^\/v1\/admin\//)).toEqual([]);
    expect(api.callsTo("GET", /^\/v1\/mfa/)).toEqual([]);
  });

  it("focus lands on 'Manage'", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("manage-title");
  });

  it("the card's title opens today's coach team page; Back focuses it", async () => {
    const r = await open();
    await press(r, "my-teams-row");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/teams/${ID.navy}`);
    expect(r.router.calls.at(-1)?.method).toBe("push");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("my-teams-row");
  });

  it("Roster opens the team page at its Roster card; Schedule opens the coach schedule; Back focuses each", async () => {
    const r = await open();
    await press(r, `manage-team-roster-${ID.navy}`);
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/teams/${ID.navy}?section=roster`);
    await r.nav.refocus();
    expect(r.focus.testID()).toBe(`manage-team-roster-${ID.navy}`);
    await press(r, `manage-team-schedule-${ID.navy}`);
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/teams/${ID.navy}/schedule`);
    await r.nav.refocus();
    expect(r.focus.testID()).toBe(`manage-team-schedule-${ID.navy}`);
  });

  it("the quick actions say which team: 'Roster, 3rd–4th Navy'", async () => {
    const r = await open();
    expect(r.byTestId(`manage-team-roster-${ID.navy}`).props.accessibilityLabel).toBe(
      "Roster, 3rd–4th Navy",
    );
    expect(r.byTestId(`manage-team-schedule-${ID.navy}`).props.accessibilityLabel).toBe(
      "Schedule, 3rd–4th Navy",
    );
  });

  it("no Chat when the coach is not in the team's room", async () => {
    const r = await open();
    expect(r.queryByTestId(`manage-team-chat-${ID.navy}`)).toBeNull();
  });

  it("Chat when the coach is in the room: it opens the room in the Manage stack", async () => {
    const api = chatOn(coachOnly(), {
      list: { active: [roomRow({ teamId: ID.navy })], archived: [] },
    });
    const r = await open(api);
    await press(r, `manage-team-chat-${ID.navy}`);
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/teams/${ID.navy}/chat`);
    expect(r.router.calls.at(-1)?.method).toBe("push");
  });

  it("[FR-009] the title and the quick actions reach 44 pt", async () => {
    const r = await open();
    expectTapTargets(r, "my-teams-row", `manage-team-roster-${ID.navy}`);
  });
});

describe("[US1 AS-4] an admin with no team (behind the check)", () => {
  it("one org: a card with Seasons & teams, Staff and Admins, with counts; the root id says one", async () => {
    const r = await open(adminOnly(), {}, true);
    await waitFor(() => expect(r.queryByTestId(`manage-org-${AID.org1}`)).not.toBeNull());
    await r.settle();
    expect(r.queryByTestId("manage-root-one")).not.toBeNull();
    expect(r.queryByTestId("manage-my-teams")).toBeNull();
    expect(r.queryByTestId("org-name-heading")).toBeNull();
    const seasons = r.byTestId(`manage-org-seasons-${AID.org1}`);
    expect(seasons.props.accessibilityLabel).toMatch(
      /^Seasons & teams, Boerne Youth Chargers, \d+ seasons?$/,
    );
    expect(r.byTestId(`manage-org-admins-${AID.org1}`).props.accessibilityLabel).toMatch(
      /^Admins, Boerne Youth Chargers, \d+ admins?$/,
    );
    expect(r.byTestId(`manage-org-staff-${AID.org1}`).props.accessibilityLabel).toMatch(
      /^Staff, Boerne Youth Chargers, \d+ (person|people)$/,
    );
    expect(r.queryByTestId("manage-search")).not.toBeNull();
  });

  it("Seasons & teams opens today's org page, Admins the org page at its Admins card, Staff the Staff page", async () => {
    const r = await open(adminOnly(), {}, true);
    await waitFor(() => expect(r.queryByTestId(`manage-org-${AID.org1}`)).not.toBeNull());
    await press(r, `manage-org-seasons-${AID.org1}`);
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${AID.org1}`);
    await r.nav.refocus();
    expect(r.focus.testID()).toBe(`manage-org-seasons-${AID.org1}`);
    await press(r, `manage-org-admins-${AID.org1}`);
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${AID.org1}?section=admins`);
    await press(r, `manage-org-staff-${AID.org1}`);
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${AID.org1}/staff`);
  });

  it("several orgs: one card each, in name order; the root id is the plain one", async () => {
    const r = await open(adminOnly([colts(), chargers()]), {}, true);
    await waitFor(() => expect(r.queryByTestId(`manage-org-${AID.org2}`)).not.toBeNull());
    const ids = testIdsIn(r.view.container);
    expect(ids.indexOf(`manage-org-${AID.org1}`)).toBeLessThan(
      ids.indexOf(`manage-org-${AID.org2}`),
    );
    expect(r.queryByTestId("manage-root")).not.toBeNull();
  });

  it("an office role without staff.read: Seasons & teams only (no Staff, no Admins)", async () => {
    const office = chargers({ permissions: ["season_setup.read", "registrations.read"] });
    const r = await open(adminOnly([office]), {}, true);
    await waitFor(() => expect(r.queryByTestId(`manage-org-${AID.org1}`)).not.toBeNull());
    expect(r.queryByTestId(`manage-org-seasons-${AID.org1}`)).not.toBeNull();
    expect(r.queryByTestId(`manage-org-staff-${AID.org1}`)).toBeNull();
    expect(r.queryByTestId(`manage-org-admins-${AID.org1}`)).toBeNull();
  });

  it("a league admin: the league's row with today's second line opens the league page", async () => {
    const api = leagueApi({ ...leagueWorld([], 1), ...fresh } as never, { entries: [hcyfl()] });
    const r = await open(api, {}, true);
    await waitFor(() => expect(r.queryByTestId(`manage-league-${LID.hcyfl}`)).not.toBeNull());
    expect(allText(r)).toMatch(/League admin · \d+ member organizations?/);
    await press(r, `manage-league-${LID.hcyfl}`);
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/league/${LID.hcyfl}`);
  });
});

describe("[US1 AS-5] a coach who is also an admin", () => {
  it("check not fresh: My teams, then the row 'Organizations and leagues'; no search, no To do, no admin read", async () => {
    const api = both();
    const r = await open(api);
    const ids = testIdsIn(r.view.container);
    expect(ids.indexOf("manage-my-teams")).toBeLessThan(ids.indexOf("manage-admin-row"));
    expect(JSON.stringify(r.byTestId("manage-admin-row").children)).toContain(
      "Organizations and leagues",
    );
    expect(r.queryByTestId("manage-search")).toBeNull();
    expect(r.queryByTestId("manage-orgs")).toBeNull();
    expect(api.callsTo("GET", /^\/v1\/admin\//)).toEqual([]);
    expect(api.callsTo("GET", /^\/v1\/mfa/)).toEqual([]);
  });

  it("the row pushes /(tabs)/admin/orgs, and Back focuses it again", async () => {
    const r = await open(both());
    await press(r, "manage-admin-row");
    expect(r.router.lastHref()).toBe("/(tabs)/admin/orgs");
    expect(r.router.calls.at(-1)?.method).toBe("push");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("manage-admin-row");
  });

  it("check fresh (passed this session): search, My teams, then the org cards, in that order; no row", async () => {
    const r = await open(both(undefined, true), {}, true);
    await waitFor(() => expect(r.queryByTestId(`manage-org-${AID.org1}`)).not.toBeNull());
    const ids = testIdsIn(r.view.container);
    expect(ids.indexOf("manage-search")).toBeLessThan(ids.indexOf("manage-my-teams"));
    expect(ids.indexOf("manage-my-teams")).toBeLessThan(ids.indexOf("manage-orgs"));
    expect(r.queryByTestId("manage-admin-row")).toBeNull();
  });
});

itIsAccessibleLargest("[FR-009] [US1 AS-2]", "Manage, a coach", (v) => open(coachOnly(), v));
itIsAccessibleLargest("[FR-009] [US1 AS-4]", "Manage, an admin of one org", (v) =>
  open(adminOnly([chargers({ permissions: [...ADMIN_PERMISSIONS] })]), v, true),
);
itIsAccessibleLargest("[FR-009] [US1 AS-5]", "Manage, a coach who is an admin", (v) =>
  open(both(), v),
);

describe("[Edge] `me` is not here yet, or failed, with nothing cached", () => {
  it("while it loads the 014 placeholder shows, not a blank screen", async () => {
    const api = coachOnly();
    const hold = holdGets(api, /^\/v1\/me$/);
    const r = await open(api);
    expect(r.queryByTestId("manage-loading")).not.toBeNull();
    expect(r.queryByTestId("placeholder")).not.toBeNull();
    expect(r.queryByTestId("manage-my-teams")).toBeNull();
    hold.release();
    await r.settle();
    expect(r.queryByTestId("manage-my-teams")).not.toBeNull();
    expect(r.queryByTestId("manage-loading")).toBeNull();
  });

  it("when it fails the error box shows with Try again, and Try again loads the root", async () => {
    const api = coachOnly();
    api.fail("GET", "/v1/me", { status: 500, code: "internal" }, 3);
    const r = await open(api);
    await waitFor(() => expect(r.queryByTestId("manage-load-error")).not.toBeNull());
    await press(r, "banner-retry");
    await waitFor(() => expect(r.queryByTestId("manage-my-teams")).not.toBeNull());
    expect(r.queryByTestId("manage-load-error")).toBeNull();
  });
});
