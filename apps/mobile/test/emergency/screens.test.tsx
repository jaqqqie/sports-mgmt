/**
 * 048 A1, A2, A4, A5, A6: the two pages and the way in from a team.
 */
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { act, screen, userEvent, waitFor } from "@testing-library/react-native";
import { Linking } from "react-native";
import TeamPage from "@/app/(tabs)/teams/[teamId]/index";
import PlayerPage from "@/app/emergency/[registrationId]";
import ListPage from "@/app/emergency/index";
import { refreshEmergency } from "@/emergency/refresh";
import { clearEmergency, saveEmergency } from "@/emergency/store";
import { allText, newApi } from "../_support";
import type { FakeApiImpl } from "../fake-api";
import type { FakeAuthImpl } from "../fake-api/auth";
import { asImpl, createFakeDevice } from "../fake-api/device";
import type { EmergencyTeam } from "../fake-api/emergency";
import { harness } from "../fake-api/harness";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";
import { coachTeamDetail } from "../staff-support";
import { ADULT, DAY, id, player, TEAM_A, TEAMS, team } from "./_support";

const OPENINGS_FILE = `openings-${ADULT}.json`;
afterEach(() => {
  jest.restoreAllMocks();
});

interface Open {
  /** What the server answers. */
  server?: EmergencyTeam[];
  /** What the phone already holds, and when it was saved. */
  saved?: EmergencyTeam[];
  savedAt?: number;
  offline?: boolean;
  screenLock?: boolean;
  params?: Record<string, string>;
}

async function open(page: React.ReactElement, o: Open = {}) {
  const api = newApi({ emergency: { teams: o.server ?? TEAMS() } });
  const device = asImpl(createFakeDevice());
  device.screenLock = o.screenLock ?? true;
  harness.device = device;
  harness.auth = api.auth as FakeAuthImpl;
  if (o.saved) await saveEmergency(ADULT, o.saved, o.savedAt);
  if (o.offline) api.setOffline(true);
  const r = await renderApp(page, { api, device, params: o.params ?? {} });
  return { r, api, device };
}
const openPlayer = (n: number, o: Open = {}) =>
  open(<PlayerPage />, { ...o, params: { registrationId: id(n) } });

const STATES = [
  "emergency-health-note",
  "emergency-health-nothing",
  "emergency-health-not-given",
  "emergency-not-shared",
];
const states = (r: { queryByTestId(t: string): unknown }) =>
  STATES.filter((t) => r.queryByTestId(t) !== null);

describe("the list", () => {
  it("lists the players of every team, and opens one", async () => {
    const { r } = await open(<ListPage />);
    await waitFor(() => expect(r.queryByTestId("emergency-list")).not.toBeNull());
    for (const n of [1, 2, 3]) expect(allText(r)).toContain(`Qzfirst${n}`);
    expect(r.queryByTestId("emergency-updated")).not.toBeNull();
    const [first] = r.view.getAllByTestId("emergency-player-row");
    await userEvent.press(first as never);
    expect(r.router.lastHref()).toMatch(/^\/emergency\/0f000000-/);
  });

  it("shows one team when asked for one", async () => {
    const { r } = await open(<ListPage />, { params: { teamId: TEAM_A } });
    await waitFor(() => expect(allText(r)).toContain("Qzfirst1"));
    expect(allText(r)).not.toContain("Qzfirst3");
  });

  it("works from the saved copy with no signal", async () => {
    const { r } = await open(<ListPage />, { saved: TEAMS(), offline: true });
    await waitFor(() => expect(allText(r)).toContain("Qzfirst1"));
    expect(r.queryByTestId("emergency-updated")).not.toBeNull();
  });

  it("drops a player the server no longer sends", async () => {
    const { r } = await open(<ListPage />, {
      saved: TEAMS(),
      savedAt: Date.now() - DAY,
      server: [team(TEAM_A, [player(1)])],
    });
    await waitFor(() => expect(allText(r)).not.toContain("Qzfirst2"));
    expect(allText(r)).toContain("Qzfirst1");
  });

  it("keeps showing the saved copy when the refresh fails", async () => {
    const api = newApi({ emergency: { teams: [] } });
    api.fail("POST", "/v1/emergency/details", { status: 500, code: "internal" }, Infinity);
    const device = asImpl(createFakeDevice());
    harness.device = device;
    harness.auth = api.auth as FakeAuthImpl;
    await saveEmergency(ADULT, TEAMS(), Date.now() - DAY);
    const r = await renderApp(<ListPage />, { api, device });
    await waitFor(() => expect(allText(r)).toContain("Qzfirst1"));
  });

  it("after 7 days without an update shows no details and says to connect", async () => {
    const { r } = await open(<ListPage />, {
      saved: TEAMS(),
      savedAt: Date.now() - 8 * DAY,
      offline: true,
    });
    await waitFor(() => expect(r.queryByTestId("emergency-expired")).not.toBeNull());
    expect(allText(r)).not.toContain("Qzfirst1");
  });
});

describe("a player: A4, a gap never reads as 'no allergies'", () => {
  it.each([
    ["a note", {}, "emergency-health-note"],
    ["nothing to tell", { health: { nothing: true, note: null } }, "emergency-health-nothing"],
    ["not given", { health: null }, "emergency-health-not-given"],
    [
      "not shared",
      { shared: false, health: null, contacts: [], guardians: [] },
      "emergency-not-shared",
    ],
  ])("%s", async (_what, over, expected) => {
    const { r } = await openPlayer(1, { server: [team(TEAM_A, [player(1, over)])] });
    await waitFor(() => expect(r.queryByTestId("emergency-player")).not.toBeNull());
    expect(states(r)).toEqual([expected]);
  });
});

describe("a player", () => {
  it("shows the note and a Call button for every number", async () => {
    const call = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    const { r } = await openPlayer(1);
    await waitFor(() => expect(r.queryByTestId("emergency-health-note")).not.toBeNull());
    expect(allText(r)).toContain("Qznote peanut allergy");
    for (const n of [0, 1]) await userEvent.press(r.byTestId(`emergency-call-${n}`));
    const dialled = call.mock.calls.map(([url]) => String(url).replace(/[^0-9a-z:]/gi, "")).sort();
    expect(dialled).toEqual(["tel:15125550177", "tel:15125550188"]);
  });

  it("works with no signal", async () => {
    const { r } = await openPlayer(1, { saved: TEAMS(), offline: true });
    await waitFor(() => expect(r.queryByTestId("emergency-health-note")).not.toBeNull());
  });

  it("saves the opening before the notes show", async () => {
    const api = newApi({ emergency: { teams: TEAMS() } }) as FakeApiImpl;
    api.fail("POST", "/v1/emergency/openings", "network", Infinity); // so it stays on the phone
    // the answer is held until the page is up, so the notes can only come after `screen` exists
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const answer = api.handle.bind(api);
    api.handle = async (input, init) => {
      const result = await answer(input, init);
      if (String(input).includes("/v1/emergency/details")) await gate;
      return result;
    };
    const device = asImpl(createFakeDevice());
    let noteAlreadyShown: boolean | null = null;
    device.disk.onWrite = (name) => {
      if (name.includes("openings") && noteAlreadyShown === null)
        noteAlreadyShown = screen.queryByTestId("emergency-health-note") !== null;
    };
    const r = await renderApp(<PlayerPage />, { api, device, params: { registrationId: id(1) } });
    release();
    await waitFor(() => expect(r.queryByTestId("emergency-health-note")).not.toBeNull());
    expect(noteAlreadyShown).toBe(false);
    const written = JSON.parse(
      Buffer.from(device.disk.read(OPENINGS_FILE) as Uint8Array).toString(),
    );
    expect(written.map((o: { registrationId: string }) => o.registrationId)).toEqual([id(1)]);
  });

  it("shows the notes even when the opening cannot be saved", async () => {
    const api = newApi({ emergency: { teams: TEAMS() } });
    const device = asImpl(createFakeDevice());
    device.disk.faults.write = /openings/;
    const r = await renderApp(<PlayerPage />, { api, device, params: { registrationId: id(1) } });
    await waitFor(() => expect(r.queryByTestId("emergency-health-note")).not.toBeNull());
  });

  it("keeps the notes out of the query cache and the console", async () => {
    const logs = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
      jest.spyOn(console, m),
    );
    const { r } = await openPlayer(1);
    await waitFor(() => expect(r.queryByTestId("emergency-health-note")).not.toBeNull());
    const cached = JSON.stringify([
      r.queryClient
        .getQueryCache()
        .getAll()
        .map((q) => q.state.data),
      r.queryClient
        .getMutationCache()
        .getAll()
        .map((m) => m.state.data),
    ]);
    expect(cached).not.toMatch(/Qznote|Qzaunt|Qzguardian|5125550/);
    expect(JSON.stringify(logs.map((l) => l.mock.calls))).not.toMatch(/Qznote|Qzaunt|5125550/);
  });

  it("on a phone with no screen lock shows them with signal and says why nothing is kept", async () => {
    const { r, device } = await openPlayer(1, { screenLock: false });
    await waitFor(() => expect(r.queryByTestId("emergency-health-note")).not.toBeNull());
    expect(r.queryByTestId("emergency-no-lock")).not.toBeNull();
    expect(device.disk.read("emergency.bin")).toBeNull();
  });

  it("on a phone with no screen lock and no signal says why, and shows no note", async () => {
    const { r } = await openPlayer(1, { screenLock: false, offline: true });
    await waitFor(() => expect(r.queryByTestId("emergency-no-lock")).not.toBeNull());
    expect(r.queryByTestId("emergency-health-note")).toBeNull();
  });
});

describe("an answer the phone could not save", () => {
  it("shows on a page although the disk is full, instead of the older copy", async () => {
    const api = newApi({ emergency: { teams: TEAMS() } });
    const device = asImpl(createFakeDevice());
    harness.device = device;
    harness.auth = api.auth as FakeAuthImpl;
    await saveEmergency(ADULT, [team(TEAM_A, [player(1, { health: null })])]);
    device.disk.faults.write = /emergency/;
    const r = await renderApp(<PlayerPage />, {
      api,
      device,
      params: { registrationId: id(1) },
    });
    await waitFor(() => expect(r.queryByTestId("emergency-health-note")).not.toBeNull());
  });

  it("with no screen lock, an open page follows a later answer, and a clear", async () => {
    const { r, api } = await openPlayer(1, { screenLock: false });
    await waitFor(() => expect(r.queryByTestId("emergency-health-note")).not.toBeNull());
    api.seed({ emergency: { teams: [team(TEAM_A, [player(1, { health: null }), player(2)])] } });
    await act(async () => void (await refreshEmergency(ADULT)));
    expect(r.queryByTestId("emergency-health-not-given")).not.toBeNull();
    api.seed({ emergency: { teams: [team(TEAM_A, [player(2)])] } });
    await act(async () => void (await refreshEmergency(ADULT)));
    expect(states(r)).toEqual([]);
    expect(allText(r)).not.toContain("Qzfirst1");
  });

  it("with no screen lock, a clear empties an open page", async () => {
    const { r } = await openPlayer(1, { screenLock: false });
    await waitFor(() => expect(r.queryByTestId("emergency-health-note")).not.toBeNull());
    await act(async () => clearEmergency());
    await r.settle();
    expect(allText(r)).not.toMatch(/Qznote|Qzaunt/);
  });

  it("with no screen lock, the page still shows the players when another request was answered first", async () => {
    const api = newApi({ emergency: { teams: TEAMS() } }) as FakeApiImpl;
    const device = asImpl(createFakeDevice());
    device.screenLock = false;
    harness.device = device;
    harness.auth = api.auth as FakeAuthImpl;
    // Holds the page's own request until a later one has been answered.
    const handle = api.handle;
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let first = true;
    api.handle = async (input, init) => {
      const answer = await handle(input, init);
      if (first && String(input).includes("/v1/emergency/details")) {
        first = false;
        await gate;
      }
      return answer;
    };
    const r = await renderApp(<PlayerPage />, { api, device, params: { registrationId: id(1) } });
    expect(first).toBe(false);
    await act(async () => void (await refreshEmergency(ADULT, { force: true })));
    release?.();
    await waitFor(() => expect(r.queryByTestId("emergency-health-note")).not.toBeNull());
  });
});

describe("the cover in the app switcher, with the app lock off", () => {
  it.each([
    ["the list", () => open(<ListPage />)],
    ["a player", () => openPlayer(1)],
  ])("%s is covered while the app is not active", async (_what, show) => {
    const { r, device } = await show();
    await waitFor(() => expect(allText(r)).toContain("Qzfirst1"));
    expect(r.queryByTestId("emergency-cover")).toBeNull();
    for (const state of ["inactive", "background"] as const) {
      device.appState.emit(state);
      await r.settle();
      expect(r.queryByTestId("emergency-cover")).not.toBeNull();
      device.appState.emit("active");
      await r.settle();
      expect(r.queryByTestId("emergency-cover")).toBeNull();
    }
  });
});

describe("the way in from a team", () => {
  it("'Emergency details' opens this team's list", async () => {
    const detail = coachTeamDetail({
      roster: { players: [{ firstName: "Noah", lastName: "Adams", grade: "3", ageOnAsOf: 8 }] },
    });
    const api = newApi({
      me: { ...aliceMe, teams: { count: 1, memberOrgCount: 1 } },
      coach: { teams: { orgs: [] }, details: { [detail.team.id]: detail } },
    });
    const r = await renderApp(<TeamPage />, { api, params: { teamId: detail.team.id } });
    expect(r.queryByTestId("coach-team-heading")).not.toBeNull();
    await userEvent.press(r.byTestId("coach-team-emergency"));
    expect(r.router.lastHref()).toContain("/emergency");
    expect(r.router.lastHref()).toContain(detail.team.id);
  });
});
