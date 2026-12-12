/**
 * 015 T005 [US3] [FR-011] Navigation contract, row "Activity over Home", column "Loaded fresh from a link/notice": a notice link opens the
 * notice with Activity under it and Home under that, so Back goes notice -> Activity -> Home. Run in the REAL router over the real Home
 * and Activity route files (the router double records calls and builds no stack). Also: the Home root is what a launch lands on, with the
 * Activity pages moved under it (`/(tabs)/home/activity/...`, research R1).
 */
import { describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent } from "@testing-library/react-native";
import { freezeToday } from "../_support";
import { aliceMe, ID, notice } from "../fixtures";
import { renderApp } from "../render";
import { FAM, famApi } from "../schedules-support";

jest.unmock("expo-router");
freezeToday(FAM.today);

type Mod = Record<string, unknown>;
const context = () => {
  const { getMockContext } = require("expo-router/testing-library");
  return getMockContext({
    "(tabs)/home/_layout": require("@/app/(tabs)/home/_layout") as Mod,
    "(tabs)/home/index": require("@/app/(tabs)/home/index") as Mod,
    "(tabs)/home/activity/_layout": require("@/app/(tabs)/home/activity/_layout") as Mod,
    "(tabs)/home/activity/index": require("@/app/(tabs)/home/activity/index") as Mod,
    "(tabs)/home/activity/[noticeId]": require("@/app/(tabs)/home/activity/[noticeId]") as Mod,
    "(tabs)/home/account/_layout": require("@/app/(tabs)/home/account/_layout") as Mod,
    "(tabs)/home/account/index": require("@/app/(tabs)/home/account/index") as Mod,
  });
};
const back = async () => {
  const { router } = require("expo-router");
  await act(async () => router.back());
};

describe("[Navigation contract] a notice opened from a link or push", () => {
  it("opens with Activity under it and Home under that: Back -> Activity -> Home", async () => {
    process.env.EXPO_ROUTER_IMPORT_MODE = "sync";
    const { ExpoRoot } = require("expo-router");
    const api = famApi();
    api.seed({
      me: aliceMe,
      notices: [notice({ kind: "guardian_removed", target: { type: "none" } })],
    });
    const r = await renderApp(
      <ExpoRoot context={context()} location={`/home/activity/${ID.notice1}`} />,
      { api },
    );
    expect(r.queryByTestId("notice-sentence")).not.toBeNull();
    await back();
    expect(r.queryByTestId("activity-title")).not.toBeNull();
    await back();
    expect(r.queryByTestId("home-title")).not.toBeNull();
  });

  it("a push opened while Home is on screen keeps Activity under the notice (withAnchor): Back -> Activity -> Home", async () => {
    process.env.EXPO_ROUTER_IMPORT_MODE = "sync";
    const { ExpoRoot, router } = require("expo-router");
    const api = famApi();
    api.seed({
      me: aliceMe,
      notices: [notice({ kind: "guardian_removed", target: { type: "none" } })],
    });
    const r = await renderApp(<ExpoRoot context={context()} location="/home" />, { api });
    expect(r.queryByTestId("home-title")).not.toBeNull();
    await act(async () =>
      router.push(
        { pathname: "/home/activity/[noticeId]", params: { noticeId: ID.notice1 } },
        { withAnchor: true },
      ),
    );
    await r.settle();
    expect(r.queryByTestId("notice-sentence")).not.toBeNull();
    await back();
    expect(r.queryByTestId("activity-title")).not.toBeNull();
    await back();
    expect(r.queryByTestId("home-title")).not.toBeNull();
  });
});

describe("[Navigation contract] the first page of Activity and Account has a Back to Home", () => {
  it.each([
    ["Activity", "/home/activity", "activity-title"],
    ["Account", "/home/account", "account-name"],
  ])("%s opened over Home shows Back, and Back returns to Home", async (_name, path, marker) => {
    process.env.EXPO_ROUTER_IMPORT_MODE = "sync";
    const { ExpoRoot, router } = require("expo-router");
    const api = famApi();
    api.seed({ me: aliceMe, notices: [] });
    const r = await renderApp(<ExpoRoot context={context()} location="/home" />, { api });
    expect(r.queryByTestId("home-title")).not.toBeNull();
    await act(async () => router.push(path));
    await r.settle();
    expect(r.queryByTestId(marker)).not.toBeNull();
    const backButton = r.queryByTestId("back-to-home");
    expect(backButton).not.toBeNull();
    await act(async () => fireEvent.press(backButton as NonNullable<typeof backButton>));
    await r.settle();
    expect(r.queryByTestId("home-title")).not.toBeNull();
    expect(r.queryByTestId(marker)).toBeNull();
  });
});
