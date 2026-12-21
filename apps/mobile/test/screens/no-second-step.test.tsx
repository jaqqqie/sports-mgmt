/**
 * 026-no-second-sign-in, T3.
 *
 * An admin who has only signed in with the email code sees the admin page at once (no setup, check or "confirm it's you" screen). The
 * one-time admin-updates prompt stays: shown once to people who receive admin updates, never to a registrar. A coach who is also an
 * admin sees the org sections on the Manage root without any check. The fake API is seeded without any second-step state.
 */
import { describe, expect, it } from "@jest/globals";
import { waitFor } from "@testing-library/react-native";
import { Text } from "react-native";
import Manage from "@/app/(tabs)/admin/index";
import { ADULT_KEYS } from "@/auth/secure-storage";
import { AdminGate } from "@/features/admin/AdminGate";
import { newApi, press } from "../_support";
import { AID, adminMe, adminWorld, chargers, colts } from "../admin-fixtures";
import { createFakeDevice, renderApp } from "../render";
import { COACH_DETAIL015, COACH_TEAMS015, coachMe015, ID, testIdsIn } from "../schedules-support";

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

describe("the Manage root for a coach who is also an admin", () => {
  it("shows the org sections at once, not the 'Organizations and leagues' row", async () => {
    const orgs = [chargers(), colts()];
    const w = adminWorld(orgs);
    const api = newApi({
      ...w,
      me: coachMe015(w.me as never, orgs.length),
      coach: { teams: COACH_TEAMS015, details: { [ID.navy]: COACH_DETAIL015 } },
    } as never);
    const r = await renderApp(<Manage />, { api });
    await waitFor(() => expect(r.queryByTestId(`manage-org-${AID.org1}`)).not.toBeNull());
    expect(r.queryByTestId("manage-my-teams")).not.toBeNull();
    expect(r.queryByTestId("manage-admin-row")).toBeNull();
    expect(mfaIds(r)).toEqual([]);
    expect(api.callsTo("GET", /^\/v1\/mfa/)).toEqual([]);
  });
});
