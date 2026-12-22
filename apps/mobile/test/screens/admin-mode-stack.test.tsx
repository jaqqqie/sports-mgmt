/**
 * 038 [A1, A5-A9] Admin mode in the real router: the real tabs layout, admin stack and pages (`ExpoRoot`). The way in from Home, the
 * bar, a tab always opening its first page, one season across the tabs, the way out, a link with Back under it, exits that go
 * "back to the Staff page", and a role that is lost.
 */
import { describe, expect, it, jest } from "@jest/globals";
import type { MeResponse } from "@sm/contracts";
import { act } from "@testing-library/react-native";
import { ExpoRoot, type Href, router } from "expo-router";
import { getMockContext } from "expo-router/testing-library";
import { View } from "react-native";
import { ADULT_KEYS } from "@/auth/secure-storage";
import { chooseSeason } from "@/features/adminMode/choice";
import { newApi, press, settleReads, textOf } from "../_support";
import { adminMe } from "../admin-fixtures";
import { hcyfl, LID, leagueApi, leagueWorld } from "../fake-api/leagues-fixtures";
import { aliceMe } from "../fixtures";
import { LUIS, officeWorld } from "../office-support";
import { createFakeDevice, renderApp } from "../render";
import { ORG1, ORG2, SEASONS, SID } from "../seasons-support";

jest.unmock("expo-router");
jest.unmock("expo-router/js-tabs");

type Mod = Record<string, unknown>;
const context = () => {
  const plain = (id: string) => () => <View testID={id} />;
  return getMockContext({
    "(tabs)/_layout": require("@/app/(tabs)/_layout") as Mod,
    "(tabs)/home/index": require("@/app/(tabs)/home/index") as Mod,
    "(tabs)/home/_layout": require("@/app/(tabs)/home/_layout") as Mod,
    "(tabs)/schedule/index": plain("schedule"),
    "(tabs)/chat/index": plain("chat"),
    "(tabs)/kids/index": plain("kids"),
    "(tabs)/teams/index": plain("teams"),
    "(tabs)/admin/_layout": require("@/app/(tabs)/admin/_layout") as Mod,
    "(tabs)/admin/index": require("@/app/(tabs)/admin/index") as Mod,
    "(tabs)/admin/[orgId]/index": require("@/app/(tabs)/admin/[orgId]/index") as Mod,
    "(tabs)/admin/[orgId]/staff/index": require("@/app/(tabs)/admin/[orgId]/staff/index") as Mod,
    "(tabs)/admin/[orgId]/staff/[adultId]":
      require("@/app/(tabs)/admin/[orgId]/staff/[adultId]") as Mod,
    "(tabs)/admin/[orgId]/seasons/[seasonId]/teams":
      require("@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/teams") as Mod,
    "(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/index": plain("sign-ups"),
    "(tabs)/admin/league/[leagueId]/index":
      require("@/app/(tabs)/admin/league/[leagueId]/index") as Mod,
  });
};

const world = () => officeWorld({ me: adminMe(2) });
async function open(url: string, api = newApi(world() as never)) {
  process.env.EXPO_ROUTER_IMPORT_MODE = "sync";
  const device = createFakeDevice();
  device.secureStore.set(
    `${ADULT_KEYS.adminPushPromptAnswered}.00000000-0000-4000-8000-0000000000a1`,
    "true",
  );
  const r = await renderApp(<ExpoRoot context={context()} location={url} />, { api, device });
  await settleReads(r);
  return { r, api };
}
type R = Awaited<ReturnType<typeof open>>["r"];
const lit = (r: R): string[] =>
  r.view
    .queryAllByTestId(/^tab-/)
    .filter((n) => n.props.accessibilityState?.selected === true)
    .map((n) => String(n.props.testID));
/** The bar pops to the root on the next frame. */
const tap = async (r: R, id: string) => {
  await press(r, id);
  await act(async () => new Promise((done) => setTimeout(done, 40)));
  await settleReads(r);
};
const back = async (r: R) => {
  await act(async () => router.back());
  await settleReads(r);
};

describe("[A1] in and out", () => {
  it("Home's Admin button opens Season with the admin tabs; ✕ brings Home and the family's tabs back", async () => {
    const { r } = await open("/home");
    expect(r.queryByTestId("tab-admin")).toBeNull();
    await tap(r, "home-admin");
    expect(r.queryByTestId("admin-season")).not.toBeNull();
    expect(lit(r)).toEqual(["tab-admin-season"]);
    expect(r.queryByTestId("tab-home")).toBeNull();
    await tap(r, "admin-leave");
    expect(lit(r)).toEqual(["tab-home"]);
    expect(r.queryByTestId("tab-admin-season")).toBeNull();
  });
  it("an adult with no admin role has no way in", async () => {
    const { r } = await open("/home", newApi({ me: aliceMe }));
    expect(r.queryByTestId("home-title")).not.toBeNull();
    expect(r.queryByTestId("home-admin")).toBeNull();
  });
});

describe("[A1] the bar", () => {
  it("a tab always opens its first page, from a deeper page of its own or of another tab; Season is under them all", async () => {
    const { r } = await open("/admin");
    await tap(r, "tab-admin-people");
    expect(lit(r)).toEqual(["tab-admin-people"]);
    expect(r.queryByTestId("staff-heading")).not.toBeNull();
    expect(r.queryByTestId("admin-leave")).not.toBeNull();
    await act(async () => router.push(`/admin/${ORG1}/staff/${LUIS}` as Href));
    await settleReads(r);
    expect(lit(r)).toEqual(["tab-admin-people"]);
    await tap(r, "tab-admin-people");
    expect(router.canDismiss()).toBe(true);
    expect(r.queryByTestId("staff-heading")).not.toBeNull();
    await tap(r, "tab-admin-teams");
    expect(lit(r)).toEqual(["tab-admin-teams"]);
    expect(r.queryByTestId("staff-heading")).toBeNull();
    await tap(r, "tab-admin-season");
    expect(lit(r)).toEqual(["tab-admin-season"]);
    expect(r.queryByTestId("admin-season")).not.toBeNull();
    expect(router.canDismiss()).toBe(false);
  });
  it("[A6] Teams says how much there is to sort out", async () => {
    const { r } = await open("/admin");
    expect(String(r.byTestId("tab-admin-teams").props.accessibilityLabel)).toMatch(
      /\d to sort out/,
    );
  });
  it("a row of To sort out about people opens the People tab itself, by team", async () => {
    const { r } = await open("/admin");
    await tap(r, "admin-sort-uncoached");
    expect(lit(r)).toEqual(["tab-admin-people"]);
    expect(r.view.queryAllByTestId("staff-team-row").length).toBeGreaterThan(0);
  });
});

describe("[A5] one season for the four tabs", () => {
  it("chosen on Teams, it changes that page, and Season and People follow", async () => {
    const { r } = await open("/admin");
    await tap(r, "tab-admin-teams");
    await tap(r, "admin-season-button");
    await tap(r, `admin-season-option-${SID.coltsFall27}`);
    expect(lit(r)).toEqual(["tab-admin-teams"]);
    expect(textOf(r.byTestId("admin-teams"))).toContain("Colts Navy");
    await tap(r, "tab-admin-season");
    expect(textOf(r.byTestId("admin-season-heading"))).toBe("Colts Fall 2027");
  });
  it("the season changes while a tab's page is under another one (New season): Back and the tab both show the new one", async () => {
    const { r } = await open("/admin");
    await tap(r, "tab-admin-teams");
    await act(async () => router.push(`/admin/${ORG1}` as Href));
    await act(async () => chooseSeason(ORG2, SID.coltsFall27));
    await settleReads(r);
    await back(r);
    expect(lit(r)).toEqual(["tab-admin-teams"]);
    expect(textOf(r.byTestId("admin-teams"))).toContain("Colts Navy");
    expect(textOf(r.byTestId("admin-season-button"))).toContain("Colts Fall 2027");
  });
  it("the open season is archived by someone else: the page moves with the season button", async () => {
    const w = world();
    const { r, api } = await open("/admin", newApi(w as never));
    await tap(r, "tab-admin-teams");
    const admin = w.admin as unknown as { seasons: Record<string, { id: string }[]> };
    const at = SEASONS.fall26().archived;
    const left = admin.seasons[ORG1]?.map((s) =>
      s.id === SID.fall27 ? { ...s, archived: at } : s,
    );
    api.seed({ admin: { ...w.admin, seasons: { ...admin.seasons, [ORG1]: left } } as never });
    await act(async () => void (await r.queryClient.invalidateQueries({ queryKey: ["admin"] })));
    await settleReads(r);
    const shown = textOf(r.byTestId("admin-season-button"));
    expect(shown).not.toContain("Fall 2027");
    expect(lit(r)).toEqual(["tab-admin-teams"]);
    expect(r.queryByTestId("banner-retry")).toBeNull();
  });
  it("a club where the adult can't read this tab: its Season screen", async () => {
    const w = world();
    const orgs = (w.admin as unknown as { orgs: { id: string; permissions: string[] }[] }).orgs;
    for (const o of orgs) if (o.id === ORG2) o.permissions = ["season_setup.read"];
    const { r } = await open("/admin", newApi(w as never));
    await tap(r, "tab-admin-people");
    expect(lit(r)).toEqual(["tab-admin-people"]);
    await tap(r, "admin-season-button");
    await tap(r, `admin-season-option-${SID.coltsFall27}`);
    expect(lit(r)).toEqual(["tab-admin-season"]);
    expect(r.queryByTestId("tab-admin-people")).toBeNull();
    expect(textOf(r.byTestId("admin-season-heading"))).toBe("Colts Fall 2027");
  });
});

describe("[A8] links, notices and lost access", () => {
  it("a link to a page deep in admin mode has Season under it", async () => {
    const { r } = await open(`/admin/${ORG1}`);
    expect(r.queryByTestId("org-name-heading")).not.toBeNull();
    await back(r);
    expect(r.queryByTestId("admin-season")).not.toBeNull();
  });
  it("a link to another season's teams makes that the season of every tab", async () => {
    const { r } = await open(`/admin/${ORG2}/seasons/${SID.coltsFall27}/teams`);
    expect(lit(r)).toEqual(["tab-admin-teams"]);
    await tap(r, "tab-admin-season");
    expect(textOf(r.byTestId("admin-season-heading"))).toBe("Colts Fall 2027");
  });
  it("the Staff page opened from the club's page is an ordinary page: no admin ✕, and Back returns there", async () => {
    const { r } = await open(`/admin/${ORG1}`);
    await act(async () => router.push(`/admin/${ORG1}/staff` as Href));
    await settleReads(r);
    expect(r.queryByTestId("staff-heading")).not.toBeNull();
    expect(r.queryByTestId("staff-season-choice")).not.toBeNull();
    await back(r);
    expect(r.queryByTestId("org-name-heading")).not.toBeNull();
  });
  it("the last admin role goes while in admin mode: Home, with the family's tabs", async () => {
    const { r, api } = await open("/admin");
    api.seed({ me: aliceMe as MeResponse });
    await act(async () => void (await r.queryClient.invalidateQueries({ queryKey: ["me"] })));
    await settleReads(r);
    expect(lit(r)).toEqual(["tab-home"]);
  });
});

describe("[A9] a league admin who is also a club admin", () => {
  it("the club and the league are both there; a page opened from either goes Back to Season", async () => {
    const me = { ...adminMe(2), admin: { orgCount: 2, leagueCount: 1, receivesUpdates: true } };
    const api = leagueApi({ ...world(), me } as never, { entries: [hcyfl()] });
    const { r } = await open("/admin", api as never);
    expect(r.queryByTestId("admin-club")).not.toBeNull();
    // the league is listed with the clubs' seasons, under the season button
    await tap(r, "admin-season-button");
    await tap(r, `admin-league-option-${LID.hcyfl}`);
    expect(r.queryByTestId("league-name-heading")).not.toBeNull();
    await back(r);
    expect(r.queryByTestId("league-name-heading")).toBeNull();
    expect(r.queryByTestId("admin-season-sheet")).toBeNull();
    expect(r.queryByTestId("admin-season")).not.toBeNull();
    await tap(r, "admin-link-seasons");
    expect(r.queryByTestId("org-name-heading")).not.toBeNull();
    await back(r);
    expect(r.queryByTestId("org-name-heading")).toBeNull();
    expect(r.queryByTestId("admin-season")).not.toBeNull();
  });
});

describe("[A9] a league-only admin", () => {
  it("the league page at once, the family's tabs, and the way out", async () => {
    const api = leagueApi(leagueWorld([], 1), { entries: [hcyfl()] });
    const { r } = await open("/admin", api as never);
    expect(r.queryByTestId("league-name-heading")).not.toBeNull();
    expect(r.queryByTestId("tab-home")).not.toBeNull();
    expect(r.queryByTestId("tab-admin-season")).toBeNull();
    await tap(r, "admin-leave");
    expect(lit(r)).toEqual(["tab-home"]);
  });
});
