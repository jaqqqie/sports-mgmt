/**
 * 026-no-second-sign-in, T3.
 *
 * An admin who has only signed in with the email code sees the admin page at once (no setup, check or "confirm it's you" screen). The
 * one-time admin-updates prompt stays: shown once to people who receive admin updates, never to a registrar. A coach who is also an
 * admin opens admin mode without any check. The fake API is seeded without any second-step state.
 */
import { describe, expect, it } from "@jest/globals";
import { waitFor } from "@testing-library/react-native";
import { Text } from "react-native";
import AdminIndex from "@/app/(tabs)/admin/index";
import { ADULT_KEYS } from "@/auth/secure-storage";
import { AdminGate } from "@/features/admin/AdminGate";
import { newApi, press } from "../_support";
import { adminMe, adminWorld, chargers } from "../admin-fixtures";
import { createFakeDevice, renderApp } from "../render";
import { coachMe015, testIdsIn } from "../schedules-support";

const ADULT = "00000000-0000-4000-8000-0000000000a1";
const answeredKey = `${ADULT_KEYS.adminPushPromptAnswered}.${ADULT}`;
const ORG = <Text testID="org-page">Chargers</Text>;

const mfaIds = (r: { view: { container: unknown } }) =>
  testIdsIn(r.view.container).filter((id) => /^(mfa|totp|passkey)-|-mfa-|confirm-its-you/.test(id));

const registrarMe = () => {
  const me = adminMe(1);
  return { ...me, admin: { ...me.admin, receivesUpdates: false } };
};

describe("an admin with only the email sign-in opens an admin page directly", () => {
  it("shows the page content, with no second-step screen and no second-step request", async () => {
    const device = createFakeDevice();
    device.secureStore.set(answeredKey, "true");
    const api = newApi({ me: adminMe(1) });
    const r = await renderApp(<AdminGate>{ORG}</AdminGate>, { api, device });
    await waitFor(() => expect(r.queryByTestId("org-page")).not.toBeNull());
    expect(mfaIds(r)).toEqual([]);
    expect(api.callsTo("GET", /^\/v1\/mfa/)).toEqual([]);
  });
});

describe("the admin-updates prompt", () => {
  it("appears before the first admin page for an admin who receives updates, and the answer is kept", async () => {
    const device = createFakeDevice();
    const api = newApi({ me: adminMe(1) });
    const r = await renderApp(<AdminGate>{ORG}</AdminGate>, { api, device });
    await waitFor(() => expect(r.queryByTestId("admin-push-heading")).not.toBeNull());
    expect(r.queryByTestId("org-page")).toBeNull();
    await press(r, "admin-push-later");
    expect(r.queryByTestId("org-page")).not.toBeNull();
    expect(r.queryByTestId("admin-push-heading")).toBeNull();
    expect(device.secureStore.get(answeredKey)).toBe("true");
  });

  it("is not asked again once answered", async () => {
    const device = createFakeDevice();
    device.secureStore.set(answeredKey, "true");
    const api = newApi({ me: adminMe(1) });
    const r = await renderApp(<AdminGate>{ORG}</AdminGate>, { api, device });
    await waitFor(() => expect(r.queryByTestId("org-page")).not.toBeNull());
    expect(r.queryByTestId("admin-push-heading")).toBeNull();
  });

  it("never appears for a registrar (an admin who receives no updates)", async () => {
    const device = createFakeDevice();
    const api = newApi({ me: registrarMe() });
    const r = await renderApp(<AdminGate>{ORG}</AdminGate>, { api, device });
    await waitFor(() => expect(r.queryByTestId("org-page")).not.toBeNull());
    expect(r.queryByTestId("admin-push-heading")).toBeNull();
    expect(mfaIds(r)).toEqual([]);
  });
});

describe("admin mode for a coach who is also an admin", () => {
  it("opens at once, with no second-step request", async () => {
    const w = adminWorld([chargers()]);
    const api = newApi({ ...w, me: coachMe015(w.me as never, 1) } as never);
    const r = await renderApp(<AdminIndex />, { api });
    await waitFor(() => expect(r.queryByTestId("admin-link-admins")).not.toBeNull());
    expect(mfaIds(r)).toEqual([]);
    expect(api.callsTo("GET", /^\/v1\/mfa/)).toEqual([]);
  });
});
