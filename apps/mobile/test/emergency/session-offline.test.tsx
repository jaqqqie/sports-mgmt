/**
 * 048 "Plan, start-up and weak signal": a stored sign-in that can't be renewed for lack of connection is not an ended session.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { act, render, screen, userEvent, waitFor } from "@testing-library/react-native";
import { Text } from "react-native";
import { isNetworkError, request } from "@/api/client";
import Index from "@/app/index";
import { SECURE_KEYS } from "@/auth/secure-storage";
import { currentAdultId, SessionProvider, useSession } from "@/auth/session";
import { EMERGENCY_FILE, readEmergency, saveEmergency } from "@/emergency/store";
import { LockGate } from "@/lock/LockGate";
import { biometricKey, newApi } from "../_support";
import type { FakeAuthImpl } from "../fake-api/auth";
import { asImpl, createFakeDevice } from "../fake-api/device";
import { harness } from "../fake-api/harness";
import { renderApp } from "../render";
import { ADULT, freshPhone, storeSignIn, TEAMS } from "./_support";

const phone = freshPhone();

function Probe() {
  const session = useSession();
  const adult = "adultId" in session ? (session as { adultId: string }).adultId : "";
  return <Text testID="probe">{`${session.status} ${adult}`.trim()}</Text>;
}
const probe = () => screen.getByTestId("probe").props.children as string;
const mountProbe = () =>
  render(
    <SessionProvider>
      <Probe />
    </SessionProvider>,
  );
const advance = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
const kept = () => phone.device.disk.read(EMERGENCY_FILE) !== null;

/** A saved copy, a stored sign-in that expired, and no connection to renew it. */
async function coldAndOffline() {
  await saveEmergency(ADULT, TEAMS());
  storeSignIn(phone.device);
  phone.api.auth.renewal = "no_connection";
  phone.api.setOffline(true);
}

describe("offline cold start", () => {
  it("reaches 'offline' after 3 s, never 'signedOut', and clears nothing", async () => {
    await coldAndOffline();
    jest.useFakeTimers();
    try {
      await mountProbe();
      await advance(2000);
      expect(probe()).toBe("loading");
      await advance(1500);
      expect(probe()).toBe(`offline ${ADULT}`);
      await advance(40_000); // auth-js gives up and says "no session"
      expect(probe()).toBe(`offline ${ADULT}`);
      expect(phone.api.auth.signOuts).toEqual([]);
      expect(kept()).toBe(true);
    } finally {
      jest.useRealTimers();
    }
    expect((await readEmergency(ADULT)).status).toBe("ready");
  });

  it("signs in once the connection is back", async () => {
    await coldAndOffline();
    jest.useFakeTimers();
    try {
      await mountProbe();
      await advance(3500);
      expect(probe()).toBe(`offline ${ADULT}`);
      await act(async () => phone.api.auth.reconnect());
      await advance(10);
      expect(probe()).toBe("signedIn");
      expect(kept()).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it("currentAdultId answers from the stored sign-in", async () => {
    await coldAndOffline();
    phone.api.auth.renewalDelayMs = 0;
    expect(await currentAdultId()).toBe(ADULT);
  });

  it("with no stored sign-in there is nobody", async () => {
    phone.api.auth.renewal = "no_connection";
    phone.api.auth.renewalDelayMs = 0;
    phone.api.auth.signedIn = false;
    expect(await currentAdultId()).toBeNull();
    await mountProbe();
    await waitFor(() => expect(probe()).toBe("signedOut"), { timeout: 5000 });
  });
});

describe("a session that really ended", () => {
  it("at start: signed out, and the copy is cleared", async () => {
    await saveEmergency(ADULT, TEAMS());
    phone.api.auth.renewal = "ended";
    await mountProbe();
    await waitFor(() => expect(probe()).toBe("signedOut"));
    await waitFor(() => expect(kept()).toBe(false));
    expect(phone.device.secureStore.get(SECURE_KEYS.emergencyKey)).toBeNull();
  });

  it("while the app runs: signed out, and the copy is cleared", async () => {
    await saveEmergency(ADULT, TEAMS());
    await mountProbe();
    await waitFor(() => expect(probe()).toBe("signedIn"));
    await act(async () => phone.api.auth.endSession());
    await waitFor(() => expect(kept()).toBe(false));
    expect(probe()).toBe("signedOut");
  });
});

describe("weak signal", () => {
  const unauthenticated = () =>
    phone.api.fail(
      "POST",
      "/v1/emergency/details",
      { status: 401, code: "unauthenticated" },
      Number.POSITIVE_INFINITY,
    );

  it("a renewal that fails for lack of connection is a network error, not a sign-out", async () => {
    await saveEmergency(ADULT, TEAMS());
    storeSignIn(phone.device);
    phone.api.auth.renewal = "no_connection";
    phone.api.auth.renewalDelayMs = 0;
    unauthenticated();
    const error = await request("POST", "/v1/emergency/details").then(
      () => null,
      (e: unknown) => e,
    );
    expect(isNetworkError(error)).toBe(true);
    expect(phone.api.auth.signOuts).toEqual([]);
    expect(kept()).toBe(true);
  });

  it("a 401 that a renewal does not fix still signs out and clears", async () => {
    await saveEmergency(ADULT, TEAMS());
    unauthenticated();
    await expect(request("POST", "/v1/emergency/details")).rejects.toThrow();
    expect(phone.api.auth.signOuts).toEqual(["local"]);
    expect(kept()).toBe(false);
  });
});

/** The entry route behind the app's lock, opened with no signal. */
async function openOffline(options: { copy: boolean; lock: boolean }) {
  const api = newApi();
  const device = asImpl(createFakeDevice());
  harness.device = device;
  harness.auth = api.auth as FakeAuthImpl;
  if (options.copy) await saveEmergency(ADULT, TEAMS());
  if (options.lock) {
    device.secureStore.set(biometricKey(), "true");
    device.biometrics.queue.push({ success: false, error: "user_cancel" });
  }
  storeSignIn(device);
  api.auth.renewal = "no_connection";
  api.setOffline(true);
  const r = await renderApp(
    <LockGate>
      <Index />
    </LockGate>,
    { api, device },
  );
  await waitFor(
    () =>
      expect(
        screen.queryByTestId("offline-screen", { includeHiddenElements: true }),
      ).not.toBeNull(),
    { timeout: 6000 },
  );
  return { r, api, device };
}

describe("the offline page", () => {
  it("offers the emergency details to a coach with a saved copy, and Retry", async () => {
    const { r, api } = await openOffline({ copy: true, lock: false });
    expect(r.queryByTestId("offline-retry")).not.toBeNull();
    await userEvent.press(r.byTestId("offline-emergency"));
    expect(r.router.lastHref()).toMatch(/^\/emergency/);
    expect(api.auth.signOuts).toEqual([]);
  }, 20_000);

  it("has no way to emergency details without a saved copy", async () => {
    const { r } = await openOffline({ copy: false, lock: false });
    expect(r.queryByTestId("offline-emergency")).toBeNull();
  }, 20_000);

  it("is still behind the app's lock", async () => {
    const { r } = await openOffline({ copy: true, lock: true });
    expect(r.queryByTestId("lock-screen")).not.toBeNull();
  }, 20_000);
});
