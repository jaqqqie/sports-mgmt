/**
 * T086 [US1] + T083: what the lock hides, and what counts as use.
 * FR-031 contract rows "Biometric lock" and "Confirm acceptance / Notice detail from a push notice", Edge "No
 * connection", FR-005 / plan "Session lifetime" (opening the app to the lock screen does not extend the 30 days).
 * The real destination screens sit inside the real LockGate, as in the root layout.
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import NoticeDetail from "@/app/(tabs)/home/activity/[noticeId]";
import AcceptInvite from "@/app/invite/accept";
import { LockGate } from "@/lock/LockGate";
import type { FakeDevice } from "../_helpers";
import { biometricKey, newApi } from "../_support";
import { aliceMe, ID, INVITE_TOKEN, notice } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";

const cancel = { success: false, error: "user_cancel" } as const;

function lockedDevice(lock = true): FakeDevice {
  const dev = createFakeDevice();
  if (lock) {
    dev.secureStore.set(biometricKey(), "true");
    dev.biometrics.queue.push(cancel); // the automatic prompt on cold start fails; the user unlocks by hand
  }
  return dev;
}

async function unlock(r: Awaited<ReturnType<typeof renderApp>>) {
  await userEvent.setup().press(r.byTestId("lock-unlock")); // queue empty: the prompt succeeds (AUTH_OK)
  await r.settle();
}

describe("[FR-031] a pending destination stays hidden behind the lock until AUTH_OK", () => {
  it("push notice: nothing of the notice shows while locked; the notice shows after unlocking", async () => {
    const n = notice({ params: { actorName: "Bob Rivera", childFirstName: "Sam" } });
    const r = await renderApp(
      <LockGate>
        <NoticeDetail />
      </LockGate>,
      {
        api: newApi({ me: aliceMe, notices: [n] }),
        params: { noticeId: n.id, from: "push" },
        device: lockedDevice(),
      },
    );
    expect(r.queryByTestId("lock-screen")).not.toBeNull();
    expect(r.queryByTestId("notice-sentence")).toBeNull();
    await unlock(r);
    expect(r.queryByTestId("lock-screen")).toBeNull();
    expect(r.queryByTestId("notice-sentence")).not.toBeNull();
  });

  it("invite link: nothing of the invitation shows while locked; the accept screen shows after unlocking", async () => {
    const r = await renderApp(
      <LockGate>
        <AcceptInvite />
      </LockGate>,
      {
        api: newApi({
          me: { ...aliceMe, email: "carla.mendes@example.test" },
          lookups: {
            [INVITE_TOKEN]: {
              state: "valid",
              inviteId: ID.invite1,
              inviterFirstName: "Alice",
              childFirstName: "Sam",
              relationship: "grandparent",
            },
          },
        }),
        params: { t: INVITE_TOKEN },
        device: lockedDevice(),
      },
    );
    expect(r.queryByTestId("lock-screen")).not.toBeNull();
    expect(r.queryByTestId("accept-sentence")).toBeNull();
    expect(r.queryByTestId("accept-submit")).toBeNull();
    await unlock(r);
    expect(r.queryByTestId("accept-sentence")).not.toBeNull();
  });
});

describe("[Edge: No connection] offline while locked", () => {
  it("the lock screen is all that shows: no banner, no personal data; the banner appears only after unlocking", async () => {
    const n = notice();
    const api = newApi({ me: aliceMe, notices: [n] });
    api.setOffline(true);
    const r = await renderApp(
      <LockGate>
        <NoticeDetail />
      </LockGate>,
      { api, params: { noticeId: n.id, from: "push" }, device: lockedDevice() },
    );
    expect(r.queryByTestId("lock-screen")).not.toBeNull();
    expect(r.queryByTestId("banner")).toBeNull();
    expect(r.queryByTestId("notice-sentence")).toBeNull();
    await unlock(r);
    expect(r.queryByTestId("banner")).not.toBeNull();
  });
});

describe("[FR-005] [T083] lastActiveAt is stamped only by real use", () => {
  const child = <LockGate>{null}</LockGate>;

  it("opening the app to the lock screen does not stamp; unlocking does", async () => {
    const dev = lockedDevice();
    dev.secureStore.set("lastActiveAt", "1");
    const r = await renderApp(child, { device: dev });
    expect(r.queryByTestId("lock-screen")).not.toBeNull();
    expect(dev.secureStore.get("lastActiveAt")).toBe("1");
    dev.appState.emit("inactive");
    dev.appState.emit("active");
    await r.settle();
    expect(dev.secureStore.get("lastActiveAt")).toBe("1"); // still locked
    await unlock(r);
    expect(dev.secureStore.get("lastActiveAt")).not.toBe("1");
  });

  it("with the lock off, opening the app stamps", async () => {
    const dev = lockedDevice(false);
    dev.secureStore.set("lastActiveAt", "1");
    await renderApp(child, { device: dev });
    expect(dev.secureStore.get("lastActiveAt")).not.toBe("1");
  });

  it("returning after a long background that re-locks does not stamp", async () => {
    const dev = createFakeDevice();
    dev.secureStore.set(biometricKey(), "true");
    const r = await renderApp(child, { device: dev }); // unlocked by the first prompt
    dev.secureStore.set("lastActiveAt", "1");
    dev.biometrics.queue.push(cancel);
    dev.appState.emit("background");
    dev.clock.advance(300_001);
    dev.appState.emit("active");
    await r.settle();
    expect(r.queryByTestId("lock-screen")).not.toBeNull();
    expect(dev.secureStore.get("lastActiveAt")).toBe("1");
  });
});
