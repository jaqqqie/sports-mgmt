/**
 * [navigation.md §1, §2] `+native-intent` and the two 013 link kinds.
 *  - `sportsmgmt://stripe-redirect…` (`payment_redirect`) is handed to the Stripe SDK through `handlePaymentRedirect` (`@/features/fees/paymentSheet`) and is NOT a navigation:
 *    the current screen stays (the pay step must still be on top after a 3-D Secure challenge). [PENDING SPIKE]: what is returned to the router instead; the test pins only that
 *    `handlePaymentRedirect` got the URL and that no route of ours (not "/", not a kids or admin path) was chosen for it.
 *  - `sportsmgmt://stripe-return?o=<org>&s=<season>&r=done|refresh` (`stripe_return`) -> `/admin/<org>/seasons/<season>?focus=fees`; the https form is not a stripe link (falls to home).
 *  - today's kinds are unchanged.
 * `+native-intent` imports nothing from the Stripe SDK itself (the alias keeps the e2e build's fake in place, research R16).
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { redirectSystemPath } from "@/app/+native-intent";
import { sheet } from "../mocks/paymentSheet";

jest.mock("@/features/fees/paymentSheet", () => require("../mocks/paymentSheet"));
jest.mock("@/auth/supabase", () => ({
  getAuth: () => {
    throw new Error("auth must not be touched");
  },
}));

const HOST = "links.example.invalid";
const O = "0a000000-0000-4000-8000-000000000001";
const S = "5a111111-0000-4000-8000-000000000027";
const go = (path: string, initial = false) => redirectSystemPath({ path, initial });
const CODE = "AbCdEfGhIjKlMnOpQrStUv";

beforeEach(() => sheet.reset());

describe("[stripe_return] back from Stripe's hosted onboarding", () => {
  it.each(["done", "refresh"])("r=%s -> the season page at its Fees card", (r) => {
    expect(go(`sportsmgmt://stripe-return?o=${O}&s=${S}&r=${r}`, true)).toBe(
      `/admin/${O}/seasons/${S}?focus=fees`,
    );
  });

  it("r defaults to done; the parameters may sit in the fragment", () => {
    expect(go(`sportsmgmt://stripe-return?o=${O}&s=${S}`)).toBe(
      `/admin/${O}/seasons/${S}?focus=fees`,
    );
    expect(go(`sportsmgmt://stripe-return#o=${O}&s=${S}&r=done`)).toBe(
      `/admin/${O}/seasons/${S}?focus=fees`,
    );
  });

  it.each([
    ["a bad org id", `sportsmgmt://stripe-return?o=nope&s=${S}&r=done`],
    ["a bad season id", `sportsmgmt://stripe-return?o=${O}&s=nope&r=done`],
    ["a missing season", `sportsmgmt://stripe-return?o=${O}&r=done`],
    ["an unknown result", `sportsmgmt://stripe-return?o=${O}&s=${S}&r=maybe`],
  ])("%s -> home, never a half-built path", (_n, url) => {
    expect(go(url)).toBe("/");
  });

  it("the https form on our host is not a stripe link (it falls to home like any other path)", () => {
    expect(go(`https://${HOST}/stripe-return?o=${O}&s=${S}&r=done`)).toBe("/");
    expect(go(`https://${HOST}/stripe/return?o=${O}&s=${S}`)).toBe("/");
  });

  it("nothing but the two validated ids reaches the path", () => {
    expect(go(`sportsmgmt://stripe-return?o=${O}&s=${S}&r=done&x=https://evil.example`)).toBe(
      `/admin/${O}/seasons/${S}?focus=fees`,
    );
  });
});

describe("[payment_redirect] 3-D Secure's return to the app", () => {
  it("is handed to handlePaymentRedirect with the URL, and is not turned into a route of ours", async () => {
    const url = "sportsmgmt://stripe-redirect?payment_intent=pi_fake_1&redirect_status=succeeded";
    const out = go(url);
    await Promise.resolve();
    expect(sheet.redirects).toEqual([url]);
    expect(out).not.toBe("/");
    expect(String(out)).not.toMatch(/kids|admin|invite|sign-up|stripe-return/);
  });

  it("any query is accepted; a bare stripe-redirect too", () => {
    go("sportsmgmt://stripe-redirect");
    expect(sheet.redirects).toHaveLength(1);
  });
});

describe("today's kinds are unchanged", () => {
  it("registration, invite and home links still map as before, and none reaches the Stripe SDK", () => {
    expect(go(`sportsmgmt://r#c=${CODE}`, true)).toBe(`/kids/sign-up?c=${CODE}`);
    expect(go(`https://${HOST}/r#c=${CODE}`)).toBe(`/kids/sign-up?c=${CODE}`);
    expect(go("sportsmgmt://nothing-here")).toBe("/");
    expect(sheet.redirects).toHaveLength(0);
  });
});
