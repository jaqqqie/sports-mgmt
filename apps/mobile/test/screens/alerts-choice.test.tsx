/**
 * 057: what create account keeps of the alerts switch, for whom, and when it is forgotten.
 */
import { beforeEach, describe, expect, it } from "@jest/globals";
import CreateAccount from "@/app/(auth)/create-account";
import SignIn from "@/app/(auth)/sign-in";
import Notifications from "@/app/(onboarding)/notifications";
import { signOut } from "@/auth/session";
import { alertsChoiceFor, clearAlertsChoice, setAlertsChoice } from "@/onboarding/alertsChoice";
import { nextOnboardingRoute } from "@/onboarding/next";
import { Text } from "@/ui";
import { fill, newApi, onboardedKey, press } from "../_support";
import { aliceMe, PHONE_TYPED } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";

/** The address the fake sign-in is signed in with. */
const EMAIL = "alice.rivera@example.test";

async function createAccount(on: boolean, options: { fail?: boolean } = {}) {
  const api = newApi({}, { signedIn: false });
  if (options.fail) api.auth.failNextSend("rate_limited");
  const r = await renderApp(<CreateAccount />, { api });
  const typed = {
    "create-account-first-name": "Sarah",
    "create-account-last-name": "Carter",
    "create-account-email": EMAIL,
    "create-account-phone": PHONE_TYPED,
  };
  for (const [id, value] of Object.entries(typed)) await fill(r, id, value);
  if (on) await press(r, "create-account-alerts");
  await press(r, "create-account-terms");
  await press(r, "create-account-submit");
  return r;
}

/** Signed in as Alice on a phone without Face ID, so the next step is the question or past it. */
async function signedIn() {
  const device = createFakeDevice();
  device.biometrics.enrolled = false;
  const api = newApi({ me: aliceMe });
  await renderApp(<Text variant="body">x</Text>, { api, device });
  return { api, device };
}

beforeEach(() => clearAlertsChoice());

describe("[057] A1 the switch", () => {
  it("offers no SMS and starts off", async () => {
    const r = await renderApp(<CreateAccount />, { api: newApi({}, { signedIn: false }) });
    const row = r.byTestId("create-account-alerts");
    expect(row.props.accessibilityLabel).not.toMatch(/sms/i);
    expect(row.props.accessibilityState?.checked).toBe(false);
  });
});

describe("[057] T1 create account keeps the choice", () => {
  it.each([true, false])("switch on=%s, asking for no consent or push", async (on) => {
    const r = await createAccount(on);
    expect(alertsChoiceFor("Alice.Rivera@example.test")).toBe(on);
    expect(r.api.callsTo("POST", "/v1/consent")).toEqual([]);
    expect(r.api.callsTo("PUT", /push-registrations/)).toEqual([]);
    expect(r.device.push.permissionRequests).toBe(0);
  });

  it("keeps nothing when no code was sent", async () => {
    await createAccount(false, { fail: true });
    expect(alertsChoiceFor(EMAIL)).toBeNull();
  });
});

describe("[057] T3 switch on, or no choice: the question as today", () => {
  it("on", async () => {
    await createAccount(true);
    const { device } = await signedIn();
    expect(await nextOnboardingRoute()).toBe("/(onboarding)/notifications");
    expect(device.secureStore.get(onboardedKey())).toBeNull();
  });

  it("no choice", async () => {
    await signedIn();
    expect(alertsChoiceFor(EMAIL)).toBeNull();
    expect(await nextOnboardingRoute()).toBe("/(onboarding)/notifications");
  });
});

describe("[057] T4 a choice typed for another address", () => {
  it("is ignored", async () => {
    setAlertsChoice("someone.else@example.test", false);
    const { device } = await signedIn();
    expect(alertsChoiceFor(EMAIL)).toBeNull();
    expect(alertsChoiceFor(null)).toBeNull();
    expect(await nextOnboardingRoute()).toBe("/(onboarding)/notifications");
    expect(device.secureStore.get(onboardedKey())).toBeNull();
  });
});

describe("[057] T6 the choice is forgotten", () => {
  it("on sign-out", async () => {
    await createAccount(false);
    await signOut("local");
    expect(alertsChoiceFor(EMAIL)).toBeNull();
  });

  it("when the session ends by itself", async () => {
    setAlertsChoice(EMAIL, false);
    const { api } = await signedIn();
    api.auth.endSession();
    expect(alertsChoiceFor(EMAIL)).toBeNull();
  });

  it("when a code is asked for from the sign-in screen", async () => {
    await createAccount(false);
    const r = await renderApp(<SignIn />, { api: newApi({}, { signedIn: false }) });
    // Set again: mounting signed out forgets it too, and this is about the code request.
    setAlertsChoice(EMAIL, false);
    await fill(r, "sign-in-email", EMAIL);
    await press(r, "sign-in-submit");
    expect(alertsChoiceFor(EMAIL)).toBeNull();
  });

  it("once used to skip the question", async () => {
    await createAccount(false);
    await signedIn();
    await nextOnboardingRoute();
    expect(alertsChoiceFor(EMAIL)).toBeNull();
  });

  it("once the question is answered", async () => {
    await createAccount(true);
    const r = await renderApp(<Notifications />, { api: newApi({ me: aliceMe }) });
    await press(r, "notifications-skip");
    expect(alertsChoiceFor(EMAIL)).toBeNull();
  });
});

describe("[057] T7 an adult already set up on this phone", () => {
  it("is routed as today with the switch off", async () => {
    await createAccount(false);
    const { device } = await signedIn();
    device.secureStore.set(onboardedKey(), "true");
    // Signed out since, with no recorded yes: today's rule shows the question again.
    device.secureStore.set("pushPromptDue", "true");
    expect(alertsChoiceFor(EMAIL)).toBe(false);
    expect(await nextOnboardingRoute()).toBe("/(onboarding)/notifications");
  });
});
