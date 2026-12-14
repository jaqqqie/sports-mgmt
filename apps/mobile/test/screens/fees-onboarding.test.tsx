/**
 * [US1-AS2, navigation.md §4 "In-app browser" row, research R7] Stripe's hosted onboarding from the Fees card.
 * `Connect Stripe` / `Finish Stripe setup` ask `POST …/stripe/connect { seasonId }` for a link, then open it with
 * `openAuthSessionAsync(url, "sportsmgmt://stripe-return", { preferEphemeralSession: true })` (`expo-web-browser`, mocked: `test/mocks/expo-web-browser.ts`).
 *  - `r=done` (the return page's 302 reached the session): `POST …/stripe/sync`, refetch the fees read, focus on `fees-connected` once connected (else on the button that opened it);
 *  - `r=refresh` (the link had expired): ONE automatic reopen with a fresh link (a second connect request), never a third;
 *  - cancel / dismiss (the admin pressed Done or swiped it away): sync and refetch, focus on `fees-connect` / `fees-finish-setup`.
 * The season page stays (no navigation). `openOnboarding(url)` is `features/fees/openOnboarding.ts`: `{ result: "done" | "refresh" | "closed" }`.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import Page from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/index";
import { openOnboarding } from "@/features/fees/openOnboarding";
import { press } from "../_support";
import { exampleSeason, feesAdminApi, PAY, seasonFees } from "../fake-api/fees-admin";
import { browser } from "../mocks/expo-web-browser";
import { renderApp } from "../render";

jest.mock("expo-web-browser", () => require("../mocks/expo-web-browser"), { virtual: true });

const RETURN = (result: "done" | "refresh") =>
  `sportsmgmt://stripe-return?o=${PAY.org}&s=${PAY.season}&r=${result}`;
const URL1 = "https://connect.stripe.test/setup/e/acct_fake_1/abc";
const card = (stripe: "not_connected" | "needs_details") =>
  exampleSeason({
    card: seasonFees({ stripe, can: { connect: true, setFee: true, seePayments: true } }),
  });
const open = async (
  stripe: "not_connected" | "needs_details" = "not_connected",
  syncTo: string | null = null,
) => {
  const api = feesAdminApi({ season: card(stripe) });
  api.fees.state.syncTo = syncTo;
  const r = await renderApp(<Page />, {
    api,
    params: { orgId: PAY.org, seasonId: PAY.season },
  });
  return { r, api };
};

beforeEach(() => browser.reset());

describe("[openOnboarding] the in-app browser call", () => {
  it("opens the link as an auth session returning to sportsmgmt://stripe-return, with an ephemeral session", async () => {
    browser.next("cancel");
    await openOnboarding(URL1);
    expect(browser.opened).toEqual([
      {
        url: URL1,
        redirectUrl: "sportsmgmt://stripe-return",
        options: { preferEphemeralSession: true },
      },
    ]);
  });

  it.each([
    ["success", RETURN("done"), "done"],
    ["success", RETURN("refresh"), "refresh"],
    ["cancel", "", "closed"],
    ["dismiss", "", "closed"],
  ] as const)("%s %s -> %s", async (type, url, result) => {
    browser.next(type, url);
    expect(await openOnboarding(URL1)).toEqual({ result });
  });
});

describe("[US1-AS2] Connect Stripe", () => {
  it("asks for the link for this season, opens it, and a finished onboarding syncs, refetches and focuses `Connected`", async () => {
    const { r, api } = await open("not_connected", "connected");
    browser.next("success", RETURN("done"));
    await press(r, "fees-connect");
    await r.settle();
    expect(api.fees.requestsOf("connect")).toEqual([{ seasonId: PAY.season }]);
    expect(browser.opened).toHaveLength(1);
    expect(browser.opened[0]).toMatchObject({
      url: URL1,
      redirectUrl: "sportsmgmt://stripe-return",
      options: { preferEphemeralSession: true },
    });
    expect(api.fees.requestsOf("sync")).toHaveLength(1);
    expect(api.callsTo("GET", /\/fees$/).length).toBeGreaterThanOrEqual(2);
    expect(r.queryByTestId("fees-connected")).not.toBeNull();
    expect(r.queryByTestId("fees-connect")).toBeNull();
    expect(r.focus.testID()).toBe("fees-connected");
    // The router mock records no setParams (its method union has none), so no navigation at all.
    expect(r.router.calls).toEqual([]);
  });

  it("`r=done` but Stripe still wants details: the card says `Stripe needs more details`, focus on Finish Stripe setup", async () => {
    const { r } = await open("not_connected", "needs_details");
    browser.next("success", RETURN("done"));
    await press(r, "fees-connect");
    await r.settle();
    expect(r.queryByTestId("fees-finish-setup")).not.toBeNull();
    expect(r.focus.testID()).toBe("fees-finish-setup");
  });

  it.each(["cancel", "dismiss"] as const)(
    "%s (left before starting): sync and refetch, the first-time card again, focus on Connect Stripe",
    async (type) => {
      const { r, api } = await open("not_connected");
      browser.next(type);
      await press(r, "fees-connect");
      await r.settle();
      expect(api.fees.requestsOf("sync")).toHaveLength(1);
      expect(api.callsTo("GET", /\/fees$/).length).toBeGreaterThanOrEqual(2);
      expect(r.queryByTestId("fees-connect")).not.toBeNull();
      expect(r.focus.testID()).toBe("fees-connect");
    },
  );
});

describe("[US1-AS2] Finish Stripe setup", () => {
  it("uses the same route and session; a dismissed browser returns focus to Finish Stripe setup", async () => {
    const { r, api } = await open("needs_details");
    browser.next("dismiss");
    await press(r, "fees-finish-setup");
    await r.settle();
    expect(api.fees.requestsOf("connect")).toEqual([{ seasonId: PAY.season }]);
    expect(browser.opened).toHaveLength(1);
    expect(r.focus.testID()).toBe("fees-finish-setup");
  });
});

describe("[R7] r=refresh: the link expired", () => {
  it("reopens ONCE with a fresh link (a second connect request), then follows that session's result", async () => {
    const { r, api } = await open("not_connected", "connected");
    browser.next("success", RETURN("refresh"));
    browser.next("success", RETURN("done"));
    await press(r, "fees-connect");
    await r.settle();
    expect(api.fees.requestsOf("connect")).toHaveLength(2);
    expect(browser.opened).toHaveLength(2);
    expect(r.focus.testID()).toBe("fees-connected");
  });

  it("a second `refresh` does not reopen a third time: the card is refetched and focus returns to the button", async () => {
    const { r, api } = await open("not_connected");
    browser.next("success", RETURN("refresh"));
    browser.next("success", RETURN("refresh"));
    await press(r, "fees-connect");
    await r.settle();
    expect(browser.opened).toHaveLength(2);
    expect(api.fees.requestsOf("connect")).toHaveLength(2);
    expect(r.focus.testID()).toBe("fees-connect");
  });
});

describe("refusals while opening", () => {
  it("409 card_payments_unavailable (the server went off): no browser opens, the season page is as it was", async () => {
    const { r, api } = await open("not_connected");
    api.fees.state.serverOn = false;
    await press(r, "fees-connect");
    expect(browser.opened).toHaveLength(0);
    expect(r.queryByTestId("fees-card")).not.toBeNull();
  });

  it("502 payment_provider_failed: no browser opens; nothing is recorded as connected", async () => {
    const { r, api } = await open("not_connected");
    api.fail("POST", /\/stripe\/connect$/, { status: 502, code: "payment_provider_failed" });
    await press(r, "fees-connect");
    expect(browser.opened).toHaveLength(0);
    expect(r.queryByTestId("fees-connected")).toBeNull();
  });
});
