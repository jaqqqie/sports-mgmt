/**
 * T038/T044 [US1] LockGate + LockScreen around the pure reducer (plan "Biometric lock").
 * FR-003, FR-004, US1-3, US1-4, navigation contract row "Biometric lock", spike S2.
 * Import: `import { LockGate } from "@/lock/LockGate"` (named export, `children` prop).
 * The enabled flag is read from secure storage key `biometricEnabled` ("true").
 */
import { describe, expect, it, jest } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import { getAuth } from "@/auth/supabase";
import { LockGate } from "@/lock/LockGate";
import { Text } from "@/ui";
import type { FakeDevice } from "../_helpers";
import { biometricKey, itIsAccessible } from "../_support";
import { createFakeDevice, renderApp } from "../render";

const FIVE_MIN = 300_000;

async function mount(opts: { enabled?: boolean; queue?: FakeDevice["biometrics"]["queue"] } = {}) {
  const dev: FakeDevice = createFakeDevice();
  if (opts.enabled !== false) dev.secureStore.set(biometricKey(), "true");
  dev.biometrics.queue.push(...(opts.queue ?? []));
  const r = await renderApp(
    <LockGate>
      <Text variant="body" testID="secret">
        Sam Rivera
      </Text>
    </LockGate>,
    { device: dev },
  );
  return { r, dev };
}

const cancel = { success: false, error: "user_cancel" } as const;

describe("[FR-003] [US1-3] cold start with biometric unlock on", () => {
  it("shows the lock screen, starts the prompt at once and focuses Unlock", async () => {
    const { r, dev } = await mount({ queue: [cancel] });
    expect(r.queryByTestId("lock-screen")).not.toBeNull();
    expect(dev.biometrics.prompts.length).toBeGreaterThanOrEqual(1);
    expect(dev.biometrics.prompts[0]?.promptMessage).toMatch(/unlock/i);
    expect(dev.biometrics.prompts[0]?.disableDeviceFallback).toBe(true);
    expect(r.focus.testID()).toBe("lock-unlock");
  });

  it("hides the data from the accessibility tree while locked (no data before biometrics)", async () => {
    const { r } = await mount({ queue: [cancel] });
    const content = r.view.getByTestId("lock-content", { includeHiddenElements: true });
    const hidden =
      content.props.accessibilityElementsHidden === true ||
      content.props.importantForAccessibility === "no-hide-descendants";
    expect(hidden).toBe(true);
  });

  it("a successful prompt unlocks and shows the data", async () => {
    const { r } = await mount(); // empty queue: the first authenticateAsync succeeds
    expect(r.queryByTestId("lock-screen")).toBeNull();
    const content = r.view.getByTestId("lock-content", { includeHiddenElements: true });
    expect(content.props.accessibilityElementsHidden).not.toBe(true);
    expect(content.props.importantForAccessibility).not.toBe("no-hide-descendants");
  });

  it("with biometric unlock off, nothing locks", async () => {
    const { r } = await mount({ enabled: false });
    expect(r.queryByTestId("lock-screen")).toBeNull();
  });
});

describe("[FR-003] background interval (AppState 'background' only; spike S2)", () => {
  it("returning after 299,999 ms in the background does not lock; after 300,001 ms it does", async () => {
    for (const [ms, locks] of [
      [FIVE_MIN - 1, false],
      [FIVE_MIN + 1, true],
    ] as const) {
      const { r, dev } = await mount({ queue: [] });
      dev.biometrics.queue.push(cancel); // the re-lock prompt stays on screen
      dev.appState.emit("background");
      dev.clock.advance(ms);
      dev.appState.emit("active");
      await r.settle();
      expect(r.queryByTestId("lock-screen") !== null).toBe(locks);
    }
  });

  it("'inactive' (Face ID sheet, Control Center) never locks, however long it lasts", async () => {
    const { r, dev } = await mount();
    dev.appState.emit("inactive");
    dev.clock.advance(60 * 60_000);
    dev.appState.emit("active");
    await r.settle();
    expect(r.queryByTestId("lock-screen")).toBeNull();
  });

  it("the privacy cover shows while inactive or backgrounded and is gone when active (app switcher)", async () => {
    const { r, dev } = await mount();
    expect(r.queryByTestId("privacy-cover")).toBeNull();
    dev.appState.emit("inactive");
    await r.settle();
    expect(r.queryByTestId("privacy-cover")).not.toBeNull();
    dev.appState.emit("active");
    await r.settle();
    expect(r.queryByTestId("privacy-cover")).toBeNull();
  });

  it("with unlock off there is no privacy cover", async () => {
    const { r, dev } = await mount({ enabled: false });
    dev.appState.emit("inactive");
    await r.settle();
    expect(r.queryByTestId("privacy-cover")).toBeNull();
  });
});

describe("[FR-004] [US1-4] failures and fallback", () => {
  it("three failed or cancelled prompts offer 'Sign in with email instead'; data stays hidden", async () => {
    const { r, dev } = await mount({ queue: [cancel, cancel, cancel] });
    const user = userEvent.setup();
    expect(r.queryByTestId("lock-use-email")).toBeNull(); // 1 failure (the automatic prompt)
    await user.press(r.byTestId("lock-unlock")); // 2nd
    await r.settle();
    expect(r.queryByTestId("lock-use-email")).toBeNull();
    await user.press(r.byTestId("lock-unlock")); // 3rd
    await r.settle();
    expect(r.queryByTestId("lock-use-email")).not.toBeNull();
    expect(dev.biometrics.prompts.length).toBe(3);
    expect(
      r.view.getByTestId("lock-content", { includeHiddenElements: true }).props
        .accessibilityElementsHidden,
    ).toBe(true);
  });

  it.each(["not_enrolled", "not_available", "passcode_not_set", "lockout"])(
    "unavailable code %s offers the email fallback at once",
    async (error) => {
      const { r } = await mount({ queue: [{ success: false, error }] });
      expect(r.queryByTestId("lock-use-email")).not.toBeNull();
    },
  );

  it("'Sign in with email instead' signs out on this phone, clears the cache and opens sign-in", async () => {
    const { r } = await mount({ queue: [{ success: false, error: "lockout" }] });
    r.queryClient.setQueryData(["children"], [{ id: "c1" }]);
    await userEvent.setup().press(r.byTestId("lock-use-email"));
    await r.settle();
    expect(r.auth.signOuts).toEqual(["local"]);
    expect(r.queryClient.getQueryCache().getAll().length).toBe(0);
    expect(r.router.lastHref()).toMatch(/sign-in/);
  });

  it("048: the lock stays up while that sign-out waits for the network", async () => {
    const { r } = await mount({ queue: [{ success: false, error: "lockout" }] });
    let finish!: () => void;
    const waiting = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const auth = getAuth();
    const through = auth.signOut.bind(auth);
    jest.spyOn(auth, "signOut").mockImplementationOnce(async (options) => {
      await waiting;
      return through(options);
    });
    await userEvent.setup().press(r.byTestId("lock-use-email"));
    await r.settle();
    expect(r.queryByTestId("lock-screen")).not.toBeNull();
    finish();
    await r.settle();
    expect(r.queryByTestId("lock-screen")).toBeNull();
    expect(r.auth.signOuts).toEqual(["local"]);
  });
});

itIsAccessible("[FR-030]", "lock screen", async (v) => {
  const dev = createFakeDevice();
  dev.secureStore.set(biometricKey(), "true");
  dev.biometrics.queue.push(cancel);
  return renderApp(
    <LockGate>
      <Text variant="body">Sam Rivera</Text>
    </LockGate>,
    { ...v, device: dev },
  );
});
