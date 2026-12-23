/** 048: the crash a swap can leave behind, the ways in without signal, and the pages at large text. */
import { describe, expect, it } from "@jest/globals";
import { screen, waitFor } from "@testing-library/react-native";
import PlayerPage from "@/app/emergency/[registrationId]";
import ListPage from "@/app/emergency/index";
import Index from "@/app/index";
import { EMERGENCY_FILE, readEmergency, saveEmergency } from "@/emergency/store";
import { OfflinePage } from "@/features/emergency/OfflinePage";
import { newApi } from "../_support";
import { expectAccessible } from "../a11y";
import type { FakeAuthImpl } from "../fake-api/auth";
import { asImpl, createFakeDevice } from "../fake-api/device";
import { harness } from "../fake-api/harness";
import { renderApp } from "../render";
import { ADULT, DAY, freshPhone, id, TEAMS } from "./_support";

const phone = freshPhone();

describe("a swap cut off after the old file was removed", () => {
  it("reads the new copy from the temporary file", async () => {
    await saveEmergency(ADULT, TEAMS());
    const data = phone.device.disk.read(EMERGENCY_FILE) as Uint8Array;
    phone.device.disk.remove(EMERGENCY_FILE);
    phone.device.disk.put(`${EMERGENCY_FILE}.tmp`, data);
    expect((await readEmergency(ADULT)).status).toBe("ready");
  });
});

async function open(page: React.ReactElement, savedAt = Date.now(), fontScale = 1) {
  const api = newApi({ emergency: { teams: TEAMS() } });
  const device = asImpl(createFakeDevice());
  harness.device = device;
  harness.auth = api.auth as FakeAuthImpl;
  await saveEmergency(ADULT, TEAMS(), savedAt);
  return renderApp(page, { api, device, fontScale, params: { registrationId: id(1) } });
}

describe("without signal", () => {
  it("signed in with a saved copy, the entry route offers it instead of only an error", async () => {
    const api = newApi();
    api.setOffline(true);
    const device = asImpl(createFakeDevice());
    harness.device = device;
    harness.auth = api.auth as FakeAuthImpl;
    await saveEmergency(ADULT, TEAMS());
    await renderApp(<Index />, { api, device });
    await waitFor(() => expect(screen.queryByTestId("offline-emergency")).not.toBeNull());
  });

  it("the offline page says when the saved copy is too old", async () => {
    const r = await open(
      <OfflinePage adultId={ADULT} onRetry={async () => {}} />,
      Date.now() - 8 * DAY,
    );
    await waitFor(() => expect(r.queryByTestId("emergency-expired")).not.toBeNull());
    expect(r.queryByTestId("offline-emergency")).toBeNull();
  });
});

describe("accessible at large text", () => {
  it.each([
    ["the list", <ListPage key="list" />, "emergency-list"],
    ["a player", <PlayerPage key="player" />, "emergency-player"],
    [
      "the offline page",
      <OfflinePage key="offline" adultId={ADULT} onRetry={async () => {}} />,
      "offline-emergency",
    ],
  ])("%s", async (_what, page, shown) => {
    const r = await open(page, Date.now(), 2);
    await waitFor(() => expect(r.queryByTestId(shown)).not.toBeNull());
    await expectAccessible(r);
  });
});
