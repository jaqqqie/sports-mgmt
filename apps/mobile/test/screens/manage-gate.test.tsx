/**
 * 015 T005 [US3] [FR-010] Manage: one stack, a check per page (research R2, ADR 0021). Written FIRST: it decides T015.
 *
 * Case 1 is the R2 probe: does expo-router's `Stack` forward the navigator's `screenLayout` at run time, so each screen is wrapped by
 * the function's result with its own route? (Answer recorded in the report of stage 4: yes, it does; the route's `name` is the file's
 * path inside the layout, `index`, `other`, `teams/[teamId]/index`.) The rest run the REAL `(tabs)/admin/_layout` and the real route
 * files in a real router (`ExpoRoot` over a mock route context; `renderApp` supplies the providers and the fake API):
 *  - My teams opens with no two-step check, with or without an admin role (FR-010, US3 AS-5, AS-7);
 *  - `admin/orgs` and every `admin/[orgId]/**` page sit behind AdminGate, a pushed page with Back to My teams (US3 AS-7);
 *  - once passed, a second gated page opens at once, with no second check (the `mfa` query is shared);
 *  - an admin with no team gets today's Admin root behind the check at the root (US3 AS-6);
 *  - `admin/teams/<id>` is the coach page, never the `[orgId]` page: a static segment beats a dynamic one (R1);
 *  - a link to an admin page opens behind the check with the Manage root under it (spec "Loaded fresh": as today's Admin tab).
 * The two real gates stay as they are (their own tests: admin-gate.test.tsx, teams-notifications-prompt.test.tsx).
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { SCHEDULE_PUSH_WORDINGS } from "@sm/contracts";
import { act } from "@testing-library/react-native";
import { ExpoRoot, type Href, router, Stack } from "expo-router";
import { getMockContext } from "expo-router/testing-library";
import type { ReactNode } from "react";
import { Text } from "react-native";
import { ADULT_KEYS } from "@/auth/secure-storage";
import { press } from "../_support";
import { AID, adminMe, adminWorld, chargers, colts, pressRow } from "../admin-fixtures";
import { emptyMfaWorld, mfaStatus } from "../fake-api/mfa";
import { fakePasskey } from "../fake-api/mocks/passkey-impl";
import { aliceMe } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";
import { coachApi015, coachMe015, ID } from "../schedules-support";

// The jest router double's `Stack` renders its children bare, so it can't show whether `screenLayout` is forwarded: this file uses the
// real router (the test below the probe builds the Manage stack from the real files).
jest.unmock("expo-router");
jest.mock("@/mfa/passkey/impl", () => require("../fake-api/mocks/passkey-impl"));
beforeEach(() => fakePasskey.reset());

const ADULT = "00000000-0000-4000-8000-0000000000a1";
const key = (name: string) => `${name}.${ADULT}`;

/* ---------------------------------- R2 probe ---------------------------------- */

const seen: string[] = [];
function ProbeLayout() {
  return (
    <Stack
      screenLayout={({ children, route }: { children: ReactNode; route: { name: string } }) => {
        seen.push(route.name);
        return (
          <>
            <Text testID={`wrap-${route.name}`}>wrapped</Text>
            {children}
          </>
        );
      }}
    />
  );
}

describe("[R2 probe] the Stack forwards screenLayout", () => {
  it("wraps each screen with the function's result, given that screen's route", async () => {
    process.env.EXPO_ROUTER_IMPORT_MODE = "sync";
    const context = getMockContext({
      _layout: ProbeLayout,
      index: () => <Text testID="first">first</Text>,
      other: () => <Text testID="second">second</Text>,
    });
    const r = await renderApp(<ExpoRoot context={context} location="/" />);
    expect(r.queryByTestId("first")).not.toBeNull();
    expect(r.queryByTestId("wrap-index")).not.toBeNull();
    await act(async () => router.push("/other" as Href));
    expect(r.queryByTestId("second")).not.toBeNull();
    expect(r.queryByTestId("wrap-other")).not.toBeNull();
    expect(seen).toContain("other");
  });
});

/* ---------------------------------- the real Manage stack ---------------------------------- */

type Mod = Record<string, unknown>;
/** The Manage stack's route files, loaded when a test needs them (a missing file fails that test, not the probe). */
const manageContext = () => {
  return getMockContext({
    "(tabs)/admin/_layout": require("@/app/(tabs)/admin/_layout") as Mod,
    "(tabs)/admin/index": require("@/app/(tabs)/admin/index") as Mod,
    "(tabs)/admin/orgs": require("@/app/(tabs)/admin/orgs") as Mod,
    "(tabs)/admin/[orgId]/index": require("@/app/(tabs)/admin/[orgId]/index") as Mod,
    "(tabs)/admin/teams/[teamId]/index": require("@/app/(tabs)/admin/teams/[teamId]/index") as Mod,
  });
};

type World = {
  /** Orgs the adult administers (0: no admin role). */
  orgs: 0 | 1;
  /** Teams the adult coaches: 0 or 1. */
  teams: 0 | 1;
  /** The adult's second step: none yet, a passkey needing the check, or a passkey checked within 7 days. */
  mfa: "none" | "needs-check" | "checked";
  url?: string;
  /** Two orgs, so the Admin root is the sectioned list; one org alone makes that org's page the root (today's Admin tab). */
  many?: boolean;
  /** The one-time asks left unanswered (the default: both answered, so only the check can stand in the way). */
  adminAsk?: boolean;
  staffAsk?: boolean;
  /** The passkey prompt starts by itself when the check shows, as on a phone (the double's default is off). */
  autoStart?: boolean;
};
async function openManage({
  orgs,
  teams,
  mfa,
  url = "/admin",
  many = false,
  adminAsk = false,
  staffAsk = false,
  autoStart = false,
}: World) {
  const base = orgs ? adminMe(1) : aliceMe;
  const me = teams ? coachMe015(base, orgs) : base;
  const api = coachApi015(me);
  // The orgs the admin administers (coachApi015 seeds the coach's side only): without them the admin pages have nothing to show.
  if (orgs) {
    const w = adminWorld(many ? [chargers(), colts()] : [chargers()]);
    const { me: _adminMe, ...adminSide } = w; // keep the coach-admin `me` built above
    api.seed(adminSide);
  }
  api.seed({
    mfa: {
      ...emptyMfaWorld(),
      status:
        mfa === "none" ? mfaStatus() : mfaStatus({ factor: "passkey", fresh: mfa === "checked" }),
    },
  });
  const device = createFakeDevice();
  // Both one-time asks answered, so only the check itself can stand between the adult and a page.
  if (!adminAsk) device.secureStore.set(key(ADULT_KEYS.adminPushPromptAnswered), "true");
  if (!staffAsk) {
    device.secureStore.set(key(ADULT_KEYS.staffPushPromptAnswered), "true");
    device.secureStore.set(key(ADULT_KEYS.staffPushPromptVersion), SCHEDULE_PUSH_WORDINGS[0]);
  }
  fakePasskey.autoStart = autoStart;
  const r = await renderApp(<ExpoRoot context={manageContext()} location={url} />, {
    api,
    device,
  });
  return { r, api };
}
const mfaCalls = (api: { calls: readonly { path: string }[] }) =>
  api.calls.filter((c) => c.path.startsWith("/v1/mfa"));
const go = async (to: "back" | string) => {
  await act(async () => (to === "back" ? router.back() : router.push(to as Href)));
};

describe("[FR-010] My teams never meets the check", () => {
  it.each([
    ["a coach with no admin role", { orgs: 0, teams: 1, mfa: "none" }],
    ["a coach who is an admin, with no second step set up", { orgs: 1, teams: 1, mfa: "none" }],
    ["a coach who is an admin, whose check has expired", { orgs: 1, teams: 1, mfa: "needs-check" }],
  ] as const)("%s: Manage opens on My teams and asks nothing", async (_n, world) => {
    const { r, api } = await openManage(world);
    expect(r.queryByTestId("manage-my-teams")).not.toBeNull();
    expect(r.queryByTestId("my-teams-heading")).not.toBeNull();
    expect(r.queryByTestId("mfa-setup-heading")).toBeNull();
    expect(r.queryByTestId("mfa-check-heading")).toBeNull();
    expect(mfaCalls(api)).toEqual([]);
  });

  it("a team opens from My teams (a pushed page) with no check, and its Back returns to My teams", async () => {
    const { r, api } = await openManage({ orgs: 1, teams: 1, mfa: "needs-check" });
    await press(r, "my-teams-row");
    expect(r.queryByTestId("coach-team-heading")).not.toBeNull();
    expect(mfaCalls(api)).toEqual([]);
    await go("back");
    expect(r.queryByTestId("my-teams-heading")).not.toBeNull();
  });

  it("[R1] /admin/teams/<id> is the coach page, never the [orgId] page (a static segment beats a dynamic one)", async () => {
    const { r, api } = await openManage({
      orgs: 1,
      teams: 1,
      mfa: "needs-check",
      url: `/admin/teams/${ID.navy}`,
    });
    expect(r.queryByTestId("coach-team-heading")).not.toBeNull();
    expect(r.queryByTestId("org-name-heading")).toBeNull();
    expect(api.callsTo("GET", /^\/v1\/admin\/orgs/)).toEqual([]);
    expect(mfaCalls(api)).toEqual([]);
  });
});

describe("[US3 AS-7] a coach who is an admin: the admin row opens behind the check", () => {
  it("shows the row 'Organizations and leagues' under My teams; a coach with no admin role has none", async () => {
    const both = await openManage({ orgs: 1, teams: 1, mfa: "none" });
    expect(both.r.queryByTestId("manage-admin-row")).not.toBeNull();
    expect(JSON.stringify(both.r.byTestId("manage-admin-row").children)).toContain(
      "Organizations and leagues",
    );
    const coach = await openManage({ orgs: 0, teams: 1, mfa: "none" });
    expect(coach.r.queryByTestId("manage-admin-row")).toBeNull();
  });

  it("the row opens a pushed page, gated: no second step yet shows setup; Back returns to My teams", async () => {
    const { r } = await openManage({ orgs: 1, teams: 1, mfa: "none" });
    await press(r, "manage-admin-row");
    expect(r.queryByTestId("mfa-setup-heading")).not.toBeNull();
    expect(r.queryByTestId("admin-orgs-title")).toBeNull();
    await go("back");
    expect(r.queryByTestId("my-teams-heading")).not.toBeNull();
  });

  it("an expired check shows the check; passing it shows the list of orgs, and a second gated page then opens at once", async () => {
    const { r, api } = await openManage({ orgs: 1, teams: 1, mfa: "needs-check", many: true });
    await press(r, "manage-admin-row");
    expect(r.queryByTestId("mfa-check-heading")).not.toBeNull();
    await press(r, "mfa-check-passkey");
    expect(r.queryByTestId("mfa-check-heading")).toBeNull();
    expect(r.queryByTestId("admin-orgs-title")).not.toBeNull();
    await pressRow(r, "admin-org-row", /Chargers/);
    expect(r.queryByTestId("org-name-heading")).not.toBeNull();
    expect(r.queryByTestId("mfa-check-heading")).toBeNull();
    expect(api.callsTo("POST", "/v1/mfa/verify")).toHaveLength(1);
  });

  it("with the check already passed, the row opens the list of orgs at once", async () => {
    const { r } = await openManage({ orgs: 1, teams: 1, mfa: "checked", many: true });
    await press(r, "manage-admin-row");
    expect(r.queryByTestId("admin-orgs-title")).not.toBeNull();
    expect(r.queryByTestId("mfa-check-heading")).toBeNull();
  });

  it("a link to an admin page opens behind the check, and Back goes to the Manage root", async () => {
    const { r } = await openManage({
      orgs: 1,
      teams: 1,
      mfa: "needs-check",
      url: `/admin/${AID.org1}`,
    });
    expect(r.queryByTestId("mfa-check-heading")).not.toBeNull();
    expect(r.queryByTestId("org-name-heading")).toBeNull();
    await press(r, "mfa-check-passkey");
    expect(r.queryByTestId("org-name-heading")).not.toBeNull();
    await go("back");
    expect(r.queryByTestId("manage-my-teams")).not.toBeNull();
  });
});

describe("[US3 AS-6] [020 FR-001] an admin with no team: the Manage root behind the check", () => {
  it("the root itself is gated: the check first, then the Manage root with the org's card; no My teams", async () => {
    const { r } = await openManage({ orgs: 1, teams: 0, mfa: "needs-check" });
    expect(r.queryByTestId("mfa-check-heading")).not.toBeNull();
    expect(r.queryByTestId("manage-my-teams")).toBeNull();
    await press(r, "mfa-check-passkey");
    await r.settle();
    // 020: one org no longer lands on the org page; the org page is one tap away (Seasons & teams)
    expect(r.queryByTestId("manage-title")).not.toBeNull();
    expect(r.queryByTestId("manage-root-one")).not.toBeNull();
    expect(r.queryByTestId("org-name-heading")).toBeNull();
    expect(r.queryByTestId("manage-my-teams")).toBeNull();
    await press(r, `manage-org-seasons-${AID.org1}`);
    expect(r.queryByTestId("org-name-heading")).not.toBeNull();
    expect(r.queryByTestId("mfa-check-heading")).toBeNull();
  });

  it("no second step yet: setup at the root", async () => {
    const { r } = await openManage({ orgs: 1, teams: 0, mfa: "none" });
    expect(r.queryByTestId("mfa-setup-heading")).not.toBeNull();
  });
});

describe("[R2] one gate at a time: a link to a deep page keeps the root mounted, and only the page in front asks", () => {
  it("admin only, a link to /admin/<orgId>: ONE check starts and ONE verify is sent; Back shows the root without a second check", async () => {
    const { r, api } = await openManage({
      orgs: 1,
      teams: 0,
      mfa: "needs-check",
      many: true,
      url: `/admin/${AID.org1}`,
      autoStart: true,
    });
    await r.settle();
    // the passkey prompt ran once (two gates would have run it twice), and the page it was for is open
    expect(fakePasskey.gets).toHaveLength(1);
    expect(api.callsTo("POST", "/v1/mfa/verify")).toHaveLength(1);
    expect(r.queryByTestId("org-name-heading")).not.toBeNull();
    await go("back");
    await r.settle();
    expect(r.queryByTestId("manage-orgs")).not.toBeNull();
    expect(r.queryByTestId("mfa-check-heading")).toBeNull();
    expect(fakePasskey.gets).toHaveLength(1);
    expect(api.callsTo("POST", "/v1/mfa/verify")).toHaveLength(1);
  });

  it("the root under a link does not show its own check: only the page's heading is on screen", async () => {
    const { r } = await openManage({
      orgs: 1,
      teams: 0,
      mfa: "needs-check",
      many: true,
      url: `/admin/${AID.org1}`,
    });
    expect(r.view.queryAllByTestId("mfa-check-heading")).toHaveLength(1);
    expect(r.queryByTestId("org-name-heading")).toBeNull();
  });

  it("the admin notifications ask, answered on the page, does not come back when Back shows the root", async () => {
    const { r } = await openManage({
      orgs: 1,
      teams: 0,
      mfa: "checked",
      many: true,
      url: `/admin/${AID.org1}`,
      adminAsk: true,
    });
    expect(r.view.queryAllByTestId("admin-push-heading")).toHaveLength(1);
    await press(r, "admin-push-later");
    expect(r.queryByTestId("org-name-heading")).not.toBeNull();
    await go("back");
    await r.settle();
    expect(r.queryByTestId("admin-push-heading")).toBeNull();
    expect(r.queryByTestId("manage-orgs")).not.toBeNull();
  });

  it("a coach: a link to /admin/teams/<id> asks the staff alerts once; Back shows My teams without asking again", async () => {
    const { r } = await openManage({
      orgs: 0,
      teams: 1,
      mfa: "none",
      url: `/admin/teams/${ID.navy}`,
      staffAsk: true,
    });
    expect(r.view.queryAllByTestId("teams-notifications-heading")).toHaveLength(1);
    await press(r, "teams-notifications-not-now");
    expect(r.queryByTestId("coach-team-heading")).not.toBeNull();
    await go("back");
    await r.settle();
    expect(r.queryByTestId("teams-notifications-heading")).toBeNull();
    expect(r.queryByTestId("my-teams-heading")).not.toBeNull();
  });
});
