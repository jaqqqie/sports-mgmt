/**
 * 015 T005 [US3] [FR-010] The admin and Teams stacks: a gate per page (research R2, ADR 0021). Written FIRST: it decides T015.
 *
 * Case 1 is the R2 probe: does expo-router's `Stack` forward the navigator's `screenLayout` at run time, so each screen is wrapped by
 * the function's result with its own route? (Answer recorded in the report of stage 4: yes, it does; the route's `name` is the file's
 * path inside the layout, `index`, `other`, `teams/[teamId]/index`.) The rest run the REAL `(tabs)/admin/_layout`, `(tabs)/teams/_layout` and the real route
 * files in a real router (`ExpoRoot` over a mock route context; `renderApp` supplies the providers and the fake API):
 *  - the Teams tab opens at once, and a team's page is pushed over it (038: a stack of its own);
 *  - a link to an admin page opens it with admin mode's root under it.
 * The two real gates stay as they are (their own tests: admin-gate.test.tsx, teams-notifications-prompt.test.tsx).
 */
import { describe, expect, it, jest } from "@jest/globals";
import { SCHEDULE_PUSH_WORDINGS } from "@sm/contracts";
import { act } from "@testing-library/react-native";
import { ExpoRoot, type Href, router, Stack } from "expo-router";
import { getMockContext } from "expo-router/testing-library";
import type { ReactNode } from "react";
import { Text } from "react-native";
import { ADULT_KEYS } from "@/auth/secure-storage";
import { press } from "../_support";
import { AID, adminMe, adminWorld, chargers, colts } from "../admin-fixtures";
import { aliceMe } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";
import { coachApi015, coachMe015, ID } from "../schedules-support";

// The jest router double's `Stack` renders its children bare, so it can't show whether `screenLayout` is forwarded: this file uses the
// real router (the test below the probe builds the stacks from the real files).
jest.unmock("expo-router");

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

/* ---------------------------------- the real stacks ---------------------------------- */

type Mod = Record<string, unknown>;
/** The stacks' route files, loaded when a test needs them (a missing file fails that test, not the probe). */
const stacksContext = () => {
  return getMockContext({
    "(tabs)/admin/_layout": require("@/app/(tabs)/admin/_layout") as Mod,
    "(tabs)/admin/index": require("@/app/(tabs)/admin/index") as Mod,
    "(tabs)/teams/_layout": require("@/app/(tabs)/teams/_layout") as Mod,
    "(tabs)/teams/index": require("@/app/(tabs)/teams/index") as Mod,
    "(tabs)/admin/[orgId]/index": require("@/app/(tabs)/admin/[orgId]/index") as Mod,
    "(tabs)/teams/[teamId]/index": require("@/app/(tabs)/teams/[teamId]/index") as Mod,
  });
};

type World = {
  /** Orgs the adult administers (0: no admin role). */
  orgs: 0 | 1;
  /** Teams the adult coaches: 0 or 1. */
  teams: 0 | 1;
  url?: string;
  /** Two orgs, so the Admin root is the sectioned list; one org alone makes that org's page the root (today's Admin tab). */
  many?: boolean;
  /** The one-time asks left unanswered (the default: both answered, so only the check can stand in the way). */
  adminAsk?: boolean;
  staffAsk?: boolean;
};
async function openAt({
  orgs,
  teams,
  url = "/admin",
  many = false,
  adminAsk = false,
  staffAsk = false,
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
  const device = createFakeDevice();
  // Both one-time asks answered by default, so nothing stands between the adult and a page.
  if (!adminAsk) device.secureStore.set(key(ADULT_KEYS.adminPushPromptAnswered), "true");
  if (!staffAsk) {
    device.secureStore.set(key(ADULT_KEYS.staffPushPromptAnswered), "true");
    device.secureStore.set(key(ADULT_KEYS.staffPushPromptVersion), SCHEDULE_PUSH_WORDINGS[0]);
  }
  const r = await renderApp(<ExpoRoot context={stacksContext()} location={url} />, {
    api,
    device,
  });
  return { r, api };
}
const go = async (to: "back" | string) => {
  await act(async () => (to === "back" ? router.back() : router.push(to as Href)));
};

describe("[FR-010] the Teams tab opens at once", () => {
  it("a team opens from My teams (a pushed page), and its Back returns there", async () => {
    const { r } = await openAt({ orgs: 1, teams: 1, url: "/teams" });
    await press(r, "my-teams-row");
    expect(r.queryByTestId("coach-team-heading")).not.toBeNull();
    await go("back");
    expect(r.queryByTestId("my-teams-heading")).not.toBeNull();
  });
});

describe("[US3 AS-7] a link to an admin page", () => {
  it("opens the page with admin mode's root under it", async () => {
    const { r } = await openAt({ orgs: 1, teams: 1, url: `/admin/${AID.org1}` });
    expect(r.queryByTestId("org-name-heading")).not.toBeNull();
    await go("back");
    await r.settle();
    expect(r.queryByTestId("admin-link-admins")).not.toBeNull();
  });
});

describe("[R2] one gate at a time: a link to a deep page keeps the root mounted, and only the page in front asks", () => {
  it("the admin notifications ask, answered on the page, does not come back when Back shows the root", async () => {
    const { r } = await openAt({
      orgs: 1,
      teams: 0,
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
    expect(r.queryByTestId("admin-link-admins")).not.toBeNull();
  });

  it("a coach: a link to /teams/<id> asks the staff alerts once; Back shows My teams without asking again", async () => {
    const { r } = await openAt({
      orgs: 0,
      teams: 1,
      url: `/teams/${ID.navy}`,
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
