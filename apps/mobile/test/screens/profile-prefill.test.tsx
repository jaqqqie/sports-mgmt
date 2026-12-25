/**
 * 055: what was typed on create account is already filled in on profile setup, can still be edited, is saved only by profile
 * setup, and is forgotten afterwards. Someone who signed in with another address, or from the sign-in screen, starts empty.
 */
import { beforeEach, describe, expect, it } from "@jest/globals";
import CreateAccount from "@/app/(auth)/create-account";
import SignIn from "@/app/(auth)/sign-in";
import Profile from "@/app/(onboarding)/profile";
import { signOut } from "@/auth/session";
import { clearAccountDraft } from "@/onboarding/accountDraft";
import { fill, newApi, press } from "../_support";
import { newUserMe, PHONE_E164, PHONE_TYPED } from "../fixtures";
import { renderApp } from "../render";

/** The address the fake sign-in is signed in with. */
const EMAIL = "alice.rivera@example.test";
const fresh = () => newApi({ me: newUserMe });
const shown = (r: Awaited<ReturnType<typeof renderApp>>, id: string) => r.byTestId(id).props.value;

/** Fills in create account and asks for the code, as a signed-out person does. */
async function createAccount(email = EMAIL) {
  const api = newApi({}, { signedIn: false });
  const r = await renderApp(<CreateAccount />, { api });
  const typed = {
    "create-account-first-name": "Sarah",
    "create-account-last-name": "Carter",
    "create-account-email": email,
    "create-account-phone": PHONE_TYPED,
    "create-account-password": "Sideline1!",
  };
  for (const [id, value] of Object.entries(typed)) await fill(r, id, value);
  await press(r, "create-account-terms");
  await press(r, "create-account-submit");
  expect(api.callsTo("POST", "/v1/me/profile")).toEqual([]);
}

describe("[055] profile setup starts from create account", () => {
  beforeEach(() => clearAccountDraft());

  it("shows the typed name and phone, lets them be changed, and saves through the usual request", async () => {
    await createAccount();
    const api = fresh();
    const r = await renderApp(<Profile />, { api });
    expect(shown(r, "profile-first-name")).toBe("Sarah");
    expect(shown(r, "profile-last-name")).toBe("Carter");
    expect(shown(r, "profile-phone")).toBe(PHONE_TYPED);
    // A2: the 18+ answer is still asked, nothing chosen for them.
    await press(r, "profile-submit");
    expect(api.callsTo("POST", "/v1/me/profile")).toEqual([]);
    expect(r.queryByTestId("profile-age-error")).not.toBeNull();

    // `fill` types after what is there, as a person adding to the prefilled name would.
    await fill(r, "profile-first-name", "-Jane");
    await press(r, "profile-age-adult");
    await press(r, "profile-submit");
    expect(api.callsTo("POST", "/v1/me/profile")[0]?.body).toMatchObject({
      firstName: "Sarah-Jane",
      lastName: "Carter",
      phone: PHONE_E164,
    });

    // A5: forgotten once saved.
    const again = await renderApp(<Profile />, { api: fresh() });
    expect(shown(again, "profile-first-name")).toBe("");
  });

  it("starts empty for someone signed in with another address (a link opened for a different account)", async () => {
    await createAccount("someone.else@example.test");
    const r = await renderApp(<Profile />, { api: fresh() });
    expect(shown(r, "profile-first-name")).toBe("");
    expect(shown(r, "profile-phone")).toBe("");
  });

  it("starts empty after a code was asked for from the sign-in screen, even for the same address", async () => {
    await createAccount();
    const signIn = await renderApp(<SignIn />, { api: newApi({}, { signedIn: false }) });
    await fill(signIn, "sign-in-email", EMAIL);
    await press(signIn, "sign-in-submit");
    const r = await renderApp(<Profile />, { api: fresh() });
    expect(shown(r, "profile-first-name")).toBe("");
  });

  it("is forgotten on sign out", async () => {
    await createAccount();
    await signOut("local");
    const r = await renderApp(<Profile />, { api: fresh() });
    expect(shown(r, "profile-first-name")).toBe("");
  });

  it("is forgotten after 'I am under 18'", async () => {
    await createAccount();
    const r = await renderApp(<Profile />, { api: fresh() });
    await press(r, "profile-age-minor");
    await press(r, "profile-submit");
    const again = await renderApp(<Profile />, { api: fresh() });
    expect(shown(again, "profile-first-name")).toBe("");
  });
});
