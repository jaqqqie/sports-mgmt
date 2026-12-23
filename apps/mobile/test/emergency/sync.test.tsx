/** 048 "Interfaces", when things run: what `<EmergencySync />` and a step down do, and that offline does none of it. */
import { describe, expect, it } from "@jest/globals";
import { userEvent, waitFor } from "@testing-library/react-native";
import TeamPage from "@/app/(tabs)/teams/[teamId]/index";
import { recordOpening } from "@/emergency/openings";
import { readEmergency, saveEmergency } from "@/emergency/store";
import { EmergencySync } from "@/emergency/sync";
import type { RenderedApp } from "../_helpers";
import { newApi, press } from "../_support";
import type { FakeAuthImpl } from "../fake-api/auth";
import { asImpl, createFakeDevice } from "../fake-api/device";
import { harness } from "../fake-api/harness";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";
import { coachTeamDetail } from "../staff-support";
import { ADULT, id, MINUTE, player, storeSignIn, TEAM_A, TEAMS, team } from "./_support";

const DETAILS = "/v1/emergency/details";
const OPENINGS = "/v1/emergency/openings";
const coach = { ...aliceMe, teams: { count: 1, memberOrgCount: 1 } };
const fetched = (r: RenderedApp) => r.api.callsTo("POST", DETAILS).length;
const names = async () => {
  const read = await readEmergency(ADULT);
  return read.status === "ready"
    ? read.teams.flatMap((t) => t.players.map((p) => p.firstName))
    : read.status;
};

async function prepare(me: object, before?: () => Promise<void>) {
  const api = newApi({ me: me as typeof aliceMe, emergency: { teams: TEAMS() } });
  const device = asImpl(createFakeDevice());
  harness.device = device;
  harness.auth = api.auth as FakeAuthImpl;
  await before?.();
  return { api, device };
}

const returnToApp = async (r: RenderedApp) => {
  r.device.appState.emit("background");
  r.device.appState.emit("active");
  await r.settle();
};

describe("EmergencySync", () => {
  it("at launch fetches a coach's details and sends what was waiting", async () => {
    const { api, device } = await prepare(coach, () => recordOpening(ADULT, id(1)));
    const r = await renderApp(<EmergencySync />, { api, device });
    await waitFor(async () => expect(await names()).toHaveLength(3));
    expect(fetched(r)).toBe(1);
    expect(r.api.callsTo("POST", OPENINGS)).toHaveLength(1);
  });

  it("on return to the app fetches again, but not a copy just saved", async () => {
    const { api, device } = await prepare(coach);
    const r = await renderApp(<EmergencySync />, { api, device });
    await waitFor(async () => expect(await names()).toHaveLength(3));
    await returnToApp(r);
    expect(fetched(r)).toBe(1);
    r.device.clock.advance(2 * MINUTE);
    r.api.seed({ emergency: { teams: [team(TEAM_A, [player(2)])] } });
    await returnToApp(r);
    await waitFor(async () => expect(await names()).toEqual(["Qzfirst2"]));
  });

  it("clears the copy of someone with no team left, without asking for details", async () => {
    const { api, device } = await prepare(
      { ...aliceMe, teams: { count: 0, memberOrgCount: 0 } },
      async () => void (await saveEmergency(ADULT, TEAMS())),
    );
    const r = await renderApp(<EmergencySync />, { api, device });
    await waitFor(async () => expect(await names()).toBe("none"));
    expect(fetched(r)).toBe(0);
  });

  it("does nothing while offline", async () => {
    const { api, device } = await prepare(coach, async () => {
      await saveEmergency(ADULT, TEAMS(), Date.now() - 60 * MINUTE);
      await recordOpening(ADULT, id(1));
    });
    storeSignIn(device);
    const auth = api.auth as FakeAuthImpl;
    auth.renewal = "no_connection";
    auth.renewalDelayMs = 0;
    api.setOffline(true);
    const r = await renderApp(<EmergencySync />, { api, device });
    await returnToApp(r);
    expect(r.api.callsTo("POST", DETAILS)).toHaveLength(0);
    expect(r.api.callsTo("POST", OPENINGS)).toHaveLength(0);
    expect(await names()).toHaveLength(3);
  });
});

describe("stepping down from a team", () => {
  it("asks for the details again at once", async () => {
    const detail = coachTeamDetail();
    const api = newApi({
      me: coach,
      coach: { teams: { orgs: [] }, details: { [detail.team.id]: detail } },
      emergency: { teams: [] },
    });
    const device = asImpl(createFakeDevice());
    harness.device = device;
    harness.auth = api.auth as FakeAuthImpl;
    await saveEmergency(ADULT, TEAMS());
    const r = await renderApp(<TeamPage />, { api, device, params: { teamId: detail.team.id } });
    await press(r, "coach-team-step-down");
    await userEvent.press(r.byTestId("coach-team-step-down-confirm"));
    await waitFor(async () => expect(await names()).toBe("none"));
  });
});
