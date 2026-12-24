/**
 * T039 [US1] Profile setup: `@/app/(onboarding)/profile`.
 * US1-1 (name and phone after sign-in), US1-7 + FR-006 (18+ confirmation; under 18 -> no profile,
 * sign-in account deleted at once), FR-031 (row "Profile setup": focus first name, no Back).
 * The 18+ question is a two-option radio group: `profile-age-adult` ("I confirm I am 18 or older")
 * and `profile-age-minor` ("I am under 18"). Neither is preselected.
 */
import { describe, expect, it } from "@jest/globals";
import Profile from "@/app/(onboarding)/profile";
import { fillAll, itIsAccessible, newApi, press } from "../_support";
import { newUserMe, PHONE_E164, PHONE_TYPED } from "../fixtures";
import { renderApp } from "../render";

const fresh = () => newApi({ me: newUserMe });
const typed = {
  "profile-first-name": "Alice",
  "profile-last-name": "Rivera",
  "profile-phone": PHONE_TYPED,
};

describe("[FR-031] Profile setup: focus and Back", () => {
  it("focuses the first name field with the keyboard up", async () => {
    const r = await renderApp(<Profile />, { api: fresh() });
    expect(r.focus.testID()).toBe("profile-first-name");
    expect(r.focus.keyboardRaised()).toBe(true);
  });

  it("has no Back: the user must finish or sign out", async () => {
    const r = await renderApp(<Profile />, { api: fresh() });
    await r.nav.requestBack();
    expect(r.nav.left).toBe(false);
    expect(r.queryByTestId("profile-sign-out")).not.toBeNull();
  });
});

describe("[US1-1] [FR-006] creating the profile", () => {
  it("sends the names, the phone as E.164 and the 18+ attestation, then asks the one question", async () => {
    const api = fresh();
    const r = await renderApp(<Profile />, { api });
    await fillAll(r, typed);
    await press(r, "profile-age-adult");
    await press(r, "profile-submit");
    expect(api.callsTo("POST", "/v1/me/profile")[0]?.body).toEqual({
      firstName: "Alice",
      lastName: "Rivera",
      phone: PHONE_E164,
      isAdult: true,
      ageAttestationVersion: "age18.v1",
    });
    expect(r.router.lastHref()).toMatch(/\(onboarding\)\/intent/);
  });

  it("the age confirmation starts unselected and is required: submit without it sends nothing", async () => {
    const api = fresh();
    const r = await renderApp(<Profile />, { api });
    expect(
      r.byTestId("profile-age-adult").props.accessibilityState?.checked ??
        r.byTestId("profile-age-adult").props["aria-checked"],
    ).toBeFalsy();
    await fillAll(r, typed);
    await press(r, "profile-submit");
    expect(api.callsTo("POST", "/v1/me/profile")).toEqual([]);
    expect(api.callsTo("POST", "/v1/me/age-declined")).toEqual([]);
    expect(r.queryByTestId("profile-age-error")).not.toBeNull();
  });

  it.each([
    ["empty first name", { ...typed, "profile-first-name": "" }, "profile-first-name-error"],
    ["empty last name", { ...typed, "profile-last-name": "" }, "profile-last-name-error"],
    [
      "a phone number that is not a phone number",
      { ...typed, "profile-phone": "555" },
      "profile-phone-error",
    ],
  ])("%s is refused with a field error and nothing is sent", async (_name, values, errorId) => {
    const api = fresh();
    const r = await renderApp(<Profile />, { api });
    await fillAll(r, Object.fromEntries(Object.entries(values).filter(([, v]) => v !== "")));
    await press(r, "profile-age-adult");
    await press(r, "profile-submit");
    expect(api.callsTo("POST", "/v1/me/profile")).toEqual([]);
    expect(r.queryByTestId(errorId)).not.toBeNull();
  });
});

describe("[US1-7] [FR-006] 18+ gate", () => {
  it("under 18: no profile is created, the sign-in account is deleted, the phone signs out", async () => {
    const api = fresh();
    const r = await renderApp(<Profile />, { api });
    await fillAll(r, typed);
    await press(r, "profile-age-minor");
    await press(r, "profile-submit");
    expect(api.callsTo("POST", "/v1/me/profile")).toEqual([]);
    expect(api.callsTo("POST", "/v1/me/age-declined").length).toBe(1);
    expect(api.auth.accountDeleted).toBe(true);
    expect(api.auth.signOuts).toContain("local");
    expect(r.router.lastHref()).toMatch(/under-18/);
  });

  it("under 18 works with nothing else filled in (they cannot be made to type a phone number first)", async () => {
    const api = fresh();
    const r = await renderApp(<Profile />, { api });
    await press(r, "profile-age-minor");
    await press(r, "profile-submit");
    expect(api.callsTo("POST", "/v1/me/age-declined").length).toBe(1);
  });

  it("if deleting the account fails the user is not told it worked and stays on the screen", async () => {
    const api = fresh();
    api.fail("POST", "/v1/me/age-declined", { status: 500, code: "internal" });
    const r = await renderApp(<Profile />, { api });
    await press(r, "profile-age-minor");
    await press(r, "profile-submit");
    expect(r.router.lastHref()).toBeNull();
    expect(r.queryByTestId("profile-error")).not.toBeNull();
  });
});

itIsAccessible("[FR-030]", "profile setup", (v) => renderApp(<Profile />, { ...v, api: fresh() }));
