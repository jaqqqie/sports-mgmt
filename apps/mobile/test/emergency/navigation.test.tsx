/** 048: the emergency routes sit outside the tabs, so Back is their own button: from each way in, it ends where the coach was. */
import { describe, expect, it } from "@jest/globals";
import { userEvent, waitFor } from "@testing-library/react-native";
import TeamPage from "@/app/(tabs)/teams/[teamId]/index";
import PlayerPage from "@/app/emergency/[registrationId]";
import ListPage from "@/app/emergency/index";
import { saveEmergency } from "@/emergency/store";
import { OfflinePage } from "@/features/emergency/OfflinePage";
import type { RenderedApp } from "../_helpers";
import { newApi } from "../_support";
import type { FakeAuthImpl } from "../fake-api/auth";
import { asImpl, createFakeDevice } from "../fake-api/device";
import { harness } from "../fake-api/harness";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";
import { applyNav, queryParams } from "../stack-sim";
import { coachTeamDetail } from "../staff-support";
import { ADULT, id, TEAMS } from "./_support";

const detail = coachTeamDetail();
const TEAM_HREF = `/teams/${detail.team.id}`;

async function show(page: React.ReactElement, params: Record<string, string> = {}) {
  const api = newApi({
    me: { ...aliceMe, teams: { count: 1, memberOrgCount: 1 } },
    coach: { teams: { orgs: [] }, details: { [detail.team.id]: detail } },
    emergency: { teams: TEAMS() },
  });
  const device = asImpl(createFakeDevice());
  harness.device = device;
  harness.auth = api.auth as FakeAuthImpl;
  await saveEmergency(ADULT, TEAMS());
  return renderApp(page, { api, device, params });
}

/** Press, and give the stack after the calls that press made. */
async function stackAfter(r: RenderedApp, testID: string, stack: string[]) {
  const before = r.router.calls.length;
  await waitFor(() => expect(r.view.queryAllByTestId(testID).length).toBeGreaterThan(0));
  await userEvent.press(r.view.getAllByTestId(testID)[0] as never);
  return applyNav(stack, r.router.calls.slice(before));
}

describe("Back from each way in", () => {
  it("team page -> list -> player, and Back twice to the team page", async () => {
    const team = await show(<TeamPage />, { teamId: detail.team.id });
    const toList = await stackAfter(team, "coach-team-emergency", [TEAM_HREF]);
    expect(toList).toHaveLength(2);
    // One screen at a time: the router spy records for the screen rendered last.
    const list = await show(<ListPage />);
    const toPlayer = await stackAfter(list, "emergency-player-row", toList);
    expect(toPlayer).toHaveLength(3);
    const player = await show(<PlayerPage />, { registrationId: id(1) });
    expect(await stackAfter(player, "emergency-back", toPlayer)).toEqual(toList);
    const back = await show(<ListPage />, queryParams(toList[1] as string));
    expect(await stackAfter(back, "emergency-back", toList)).toEqual([TEAM_HREF]);
  });

  it("offline page -> list, and Back to the offline page", async () => {
    const offline = await show(<OfflinePage adultId={ADULT} onRetry={async () => {}} />);
    const toList = await stackAfter(offline, "offline-emergency", ["/"]);
    expect(toList).toEqual(["/", "/emergency"]);
    const list = await show(<ListPage />);
    expect(await stackAfter(list, "emergency-back", toList)).toEqual(["/"]);
  });
});
