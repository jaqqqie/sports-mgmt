/**
 * 058: the tick on create account is saved by profile setup, once, for the address it was made for, and only then
 * does profile setup move on. Without the tick nothing is sent and nobody is held up.
 */
import { beforeEach, describe, expect, it } from "@jest/globals";
import CreateAccount from "@/app/(auth)/create-account";
import SignIn from "@/app/(auth)/sign-in";
import Profile from "@/app/(onboarding)/profile";
import { signOut } from "@/auth/session";
import { fill, newApi, press } from "../_support";
import { createFakeAuth } from "../fake-api/auth";
import { harness } from "../fake-api/harness";
import { newUserMe, PHONE_TYPED } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";

/** The address the fake sign-in is signed in with. */
const EMAIL = "alice.rivera@example.test";
const PATH = "/v1/me/terms-acceptance";
const VERSION = "account.terms.placeholder.v1";

async function createAccount(email = EMAIL, options: { fail?: boolean } = {}) {
  const api = newApi({}, { signedIn: false });
  if (options.fail) api.auth.failNextSend("rate_limited");
  const r = await renderApp(<CreateAccount />, { api });
  const typed = {
    "create-account-first-name": "Sarah",
    "create-account-last-name": "Carter",
    "create-account-email": email,
    "create-account-phone": PHONE_TYPED,
  };
  for (const [id, value] of Object.entries(typed)) await fill(r, id, value);
  await press(r, "create-account-terms");
  await press(r, "create-account-submit");
  // Nothing can be saved before there is a profile.
  expect(api.callsTo("POST", PATH)).toEqual([]);
}

const fresh = () => newApi({ me: newUserMe });

/** Profile setup, filled in by hand when create account didn't, up to the Continue button. */
async function openProfile(api = fresh()) {
  const r = await renderApp(<Profile />, { api });
  const typed = {
    "profile-first-name": "Sarah",
    "profile-last-name": "Carter",
    "profile-phone": PHONE_TYPED,
  };
  for (const [id, value] of Object.entries(typed)) {
    if (!r.byTestId(id).props.value) await fill(r, id, value);
  }
  await press(r, "profile-age-adult");
  return r;
}

async function saveProfile(api = fresh()) {
  const r = await openProfile(api);
  await press(r, "profile-submit");
  return r;
}

const sent = (r: Awaited<ReturnType<typeof renderApp>>) => r.api.callsTo("POST", PATH);
const movedOn = (r: Awaited<ReturnType<typeof renderApp>>) =>
  r.router.calls.some((c) => c.method === "replace");

/** The control for the "sends nothing" cases: a tick for this address, right after, is still sent. */
async function expectATickStillCounts() {
  await createAccount();
  expect(sent(await saveProfile())).toHaveLength(1);
}

beforeEach(async () => {
  harness.auth = createFakeAuth();
  harness.device = createFakeDevice();
  await signOut("local");
});

describe("[058] A1 profile setup saves the acceptance", () => {
  it("sends the version once, after the profile, and moves on", async () => {
    await createAccount();
    const r = await saveProfile();
    expect(sent(r).map((c) => c.body)).toEqual([{ version: VERSION }]);
    const paths = r.api.calls.filter((c) => c.method === "POST").map((c) => c.path);
    expect(paths.indexOf("/v1/me/profile")).toBeLessThan(paths.indexOf(PATH));
    expect(movedOn(r)).toBe(true);
    // Saved, so forgotten: it is not sent a second time.
    expect(sent(await saveProfile())).toEqual([]);
  });

  it("sends it for the same address typed with other capitals", async () => {
    await createAccount("Alice.Rivera@example.test");
    expect(sent(await saveProfile())).toHaveLength(1);
  });
});

describe("[058] A2 the acceptance cannot be saved", () => {
  it.each(["network", { status: 500, code: "internal" }] as const)(
    "stays on profile setup and succeeds on retry (%j)",
    async (failure) => {
      await createAccount();
      const api = fresh();
      api.fail("POST", PATH, failure);
      const r = await saveProfile(api);
      expect(sent(r)).toHaveLength(1);
      expect(movedOn(r)).toBe(false);
      // The offline banner has its own retry; any other failure shows the usual message.
      if (failure !== "network") expect(r.queryByTestId("profile-error")).not.toBeNull();

      await press(r, "profile-submit");
      // The second try finds the profile already made (the fake refuses a second one) and carries on.
      expect(sent(r)).toHaveLength(2);
      expect(movedOn(r)).toBe(true);
    },
  );
});

describe("[058] review: what a failed save must not cost", () => {
  it("sends a correction made before the retry as a change to the profile", async () => {
    await createAccount();
    const api = fresh();
    api.fail("POST", PATH, { status: 500, code: "internal" });
    const r = await saveProfile(api);
    await fill(r, "profile-first-name", "Sara");
    const corrected = r.byTestId("profile-first-name").props.value;
    expect(corrected).not.toBe("Sarah");
    await press(r, "profile-submit");
    expect(r.api.callsTo("POST", "/v1/me/profile")).toHaveLength(1);
    expect(r.api.callsTo("PATCH", "/v1/me").map((c) => c.body)).toEqual([
      expect.objectContaining({ firstName: corrected }),
    ]);
    expect(movedOn(r)).toBe(true);
  });

  it("does not trap a new person when the API refuses for good", async () => {
    await createAccount();
    const api = fresh();
    api.fail("POST", PATH, { status: 404, code: "not_found" });
    const r = await saveProfile(api);
    expect(sent(r)).toHaveLength(1);
    expect(movedOn(r)).toBe(true);
  });
});

describe("[058] A3 the tick belongs to one address and is forgotten", () => {
  it("sends nothing for a sign-in with another address", async () => {
    await createAccount("someone.else@example.test");
    const r = await saveProfile();
    expect(sent(r)).toEqual([]);
    expect(movedOn(r)).toBe(true);
    await expectATickStillCounts();
  });

  it("is taken back by unticking the box after the code was sent", async () => {
    const api = newApi({}, { signedIn: false });
    const r = await renderApp(<CreateAccount />, { api });
    await fill(r, "create-account-first-name", "Sarah");
    await fill(r, "create-account-last-name", "Carter");
    await fill(r, "create-account-email", EMAIL);
    await fill(r, "create-account-phone", PHONE_TYPED);
    await press(r, "create-account-terms");
    await press(r, "create-account-submit");
    await press(r, "create-account-terms");
    expect(sent(await saveProfile())).toEqual([]);
    await expectATickStillCounts();
  });

  it("keeps nothing when no code was sent", async () => {
    await createAccount(EMAIL, { fail: true });
    expect(sent(await saveProfile())).toEqual([]);
    await expectATickStillCounts();
  });

  it("is forgotten on sign-out", async () => {
    await createAccount();
    await signOut("local");
    expect(sent(await saveProfile())).toEqual([]);
    await expectATickStillCounts();
  });

  it("is forgotten when the session ends by itself", async () => {
    await createAccount();
    // A mounted, signed-in app hears the session end.
    const open = await renderApp(<Profile />, { api: fresh() });
    open.api.auth.endSession();
    await open.settle();
    expect(sent(await saveProfile())).toEqual([]);
    await expectATickStillCounts();
  });

  it("is forgotten when a code is asked for from the sign-in screen", async () => {
    await createAccount();
    const signIn = await renderApp(<SignIn />, { api: newApi({}, { signedIn: false }) });
    await fill(signIn, "sign-in-email", EMAIL);
    await press(signIn, "sign-in-submit");
    expect(sent(await saveProfile())).toEqual([]);
    await expectATickStillCounts();
  });
});

describe("[058] A7 no tick", () => {
  it("saves the profile, sends nothing and is not held up", async () => {
    const r = await saveProfile();
    expect(r.api.callsTo("POST", "/v1/me/profile")).toHaveLength(1);
    expect(sent(r)).toEqual([]);
    expect(movedOn(r)).toBe(true);
    await expectATickStillCounts();
  });
});
