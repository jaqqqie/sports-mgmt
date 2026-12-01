/**
 * T039 [US1] Enter code screen: `@/app/(auth)/code`, params `{ email }`.
 * US1-1, FR-001, FR-002 (wrong/expired code, 429), FR-031 (row "Enter code").
 * The screen verifies when the user presses `code-submit` (no auto-submit), so an autofilled code can be reviewed.
 */
import { describe, expect, it } from "@jest/globals";
import Code from "@/app/(auth)/code";
import { fill, itIsAccessible, newApi, press } from "../_support";
import { aliceMe, newUserMe } from "../fixtures";
import { renderApp } from "../render";

const EMAIL = "alice.rivera@example.test";
const open = (api = newApi({}, { signedIn: false }), extra = {}) =>
  renderApp(<Code />, { api, params: { email: EMAIL }, ...extra });

describe("[FR-031] Enter code: initial focus and autofill", () => {
  it("focuses the first (only) code field with the keyboard up", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("code-input");
    expect(r.focus.keyboardRaised()).toBe(true);
  });

  it("offers one-time-code autofill, a numeric keypad and 6 digits", async () => {
    const r = await open();
    const input = r.byTestId("code-input");
    expect(input.props.textContentType).toBe("oneTimeCode");
    expect(input.props.keyboardType).toBe("number-pad");
    expect(input.props.maxLength).toBe(6);
  });

  it("shows which address the code was sent to", async () => {
    const r = await open();
    expect(JSON.stringify(r.view.toJSON())).toContain(EMAIL);
  });
});

describe("[US1-1] entering the code", () => {
  it("verifies the typed code for that email; a user with no profile goes on to profile setup", async () => {
    const api = newApi({ me: newUserMe }, { signedIn: false });
    const r = await open(api);
    await fill(r, "code-input", "123456");
    await press(r, "code-submit");
    expect(api.auth.verifications).toEqual([{ email: EMAIL, token: "123456" }]);
    expect(r.router.lastHref()).toMatch(/profile/);
  });

  it("a returning user with a profile goes to Kids", async () => {
    const api = newApi({ me: aliceMe }, { signedIn: false });
    const r = await open(api);
    await fill(r, "code-input", "123456");
    await press(r, "code-submit");
    expect(r.router.lastHref()).toMatch(/kids|^\/$/);
  });

  it("fewer than 6 digits is refused without calling the service", async () => {
    const api = newApi({}, { signedIn: false });
    const r = await open(api);
    await fill(r, "code-input", "12345");
    await press(r, "code-submit");
    expect(api.auth.verifications).toEqual([]);
    expect(r.queryByTestId("code-error")).not.toBeNull();
  });
});

describe("[FR-002] code errors", () => {
  it("a wrong code shows an error, keeps the user on the screen and navigates nowhere", async () => {
    const api = newApi({}, { signedIn: false });
    api.auth.failNextVerify("invalid");
    const r = await open(api);
    await fill(r, "code-input", "000000");
    await press(r, "code-submit");
    expect(r.queryByTestId("code-error")).not.toBeNull();
    expect(JSON.stringify(r.view.toJSON())).toMatch(/incorrect|wrong|didn.t match|not right/i);
    expect(r.router.lastHref()).toBeNull();
  });

  it("an expired code says so and offers a new one", async () => {
    const api = newApi({}, { signedIn: false });
    api.auth.failNextVerify("expired");
    const r = await open(api);
    await fill(r, "code-input", "123456");
    await press(r, "code-submit");
    expect(JSON.stringify(r.view.toJSON())).toMatch(/expired/i);
    expect(r.queryByTestId("code-resend")).not.toBeNull();
  });

  it("a rate-limited verify (429) says too many tries and to wait", async () => {
    const api = newApi({}, { signedIn: false });
    api.auth.failNextVerify("rate_limited");
    const r = await open(api);
    await fill(r, "code-input", "123456");
    await press(r, "code-submit");
    expect(JSON.stringify(r.view.toJSON())).toMatch(/too many|wait|try again later/i);
    expect(r.router.lastHref()).toBeNull();
  });

  it("the error is announced to screen readers", async () => {
    const api = newApi({}, { signedIn: false });
    api.auth.failNextVerify("invalid");
    const r = await open(api);
    await fill(r, "code-input", "000000");
    await press(r, "code-submit");
    const err = r.byTestId("code-error");
    const live =
      err.props.accessibilityRole === "alert" ||
      err.props.role === "alert" ||
      err.props.accessibilityLiveRegion !== undefined ||
      r.announcements.length > 0;
    expect(live).toBe(true);
  });
});

itIsAccessible("[FR-030]", "code", (v) => open(newApi({}, { signedIn: false }), v));
