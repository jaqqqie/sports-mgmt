/**
 * [US1-AS1..AS6, AS19, AS21, Changed after approval 8 and 9, L10, M11] The Fees card on the season page
 * (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/index`, params `{ orgId, seasonId }`), reading `GET …/fees` (`SeasonFees`), shown to holders of `fees.read`
 * (`OrgDetail.permissions`); its buttons follow `can.*`.
 * Wording (contracts/api.md §7): heading `Fees`; not connected `To take card payments, connect <Org> to Stripe. Stripe pays families' money straight to your bank. Stripe will ask you to sign in, or to create a Stripe account for <Org>.` +
 * `Connect Stripe` (with `Set fee` also offered: AS-1, AS-6); needs details `Stripe needs more details` + `Finish Stripe setup`; connected `Connected`; with a fee `$150`,
 * `41 of 58 paid`, `Who has paid`, `Change fee` (`Set fee` without one); server off (`can.connect` false and not connected) `Card payments aren't set up on this server.`.
 * Stripe closing or rejecting the account arrives as `stripe: "not_connected"`: the first-time card again (M11).
 * Test ids (navigation.md §6): fees-card, fees-heading, fees-connect, fees-finish-setup, fees-connected, fees-amount, fees-count, fees-who-paid, fees-set, fees-server-off.
 * The Set fee sheet is `set-fee.test.tsx`; the in-app browser is `fees-onboarding.test.tsx`.
 */
import { describe, expect, it } from "@jest/globals";
import { act, within } from "@testing-library/react-native";
import Page from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/index";
import { allText, itIsAccessibleLargest, press, textOf } from "../_support";
import { ADMIN_PERMISSIONS } from "../admin-fixtures";
import {
  exampleSeason,
  FEE_PERMISSIONS,
  feesAdminApi,
  noFeeFees,
  PAY,
  seasonFees,
} from "../fake-api/fees-admin";
import { renderApp } from "../render";

const open = (init: Parameters<typeof feesAdminApi>[0] = {}, extra = {}) => {
  const api = feesAdminApi(init);
  return renderApp(<Page />, {
    api,
    params: { orgId: PAY.org, seasonId: PAY.season },
    ...extra,
  }).then((r) => ({ r, api }));
};
const withCard = (card: Record<string, unknown>) => ({
  season: exampleSeason({ card }),
});
const FIRST_TIME =
  "To take card payments, connect Boerne Youth Chargers to Stripe. Stripe pays families' money straight to your bank. Stripe will ask you to sign in, or to create a Stripe account for Boerne Youth Chargers.";

describe("[US1-AS1, L10] first time: Stripe never connected", () => {
  it("shows the Fees card with the Connect Stripe sentence, `Connect Stripe`, and also `Set fee`", async () => {
    const { r } = await open(withCard(noFeeFees()));
    expect(textOf(r.byTestId("fees-heading"))).toBe("Fees");
    expect(textOf(r.byTestId("fees-card"))).toContain(FIRST_TIME);
    expect(textOf(r.byTestId("fees-connect"))).toBe("Connect Stripe");
    expect(textOf(r.byTestId("fees-set"))).toBe("Set fee");
    expect(r.queryByTestId("fees-who-paid")).toBeNull(); // nothing to list yet
    expect(r.queryByTestId("fees-amount")).toBeNull();
  });

  it("[M11] a closed or rejected Stripe account arrives as not_connected: the first-time card again", async () => {
    const { r } = await open(
      withCard(
        seasonFees({
          stripe: "not_connected",
          can: { connect: true, setFee: true, seePayments: true },
        }),
      ),
    );
    expect(textOf(r.byTestId("fees-card"))).toContain(FIRST_TIME);
    expect(r.queryByTestId("fees-connect")).not.toBeNull();
    expect(r.queryByTestId("fees-connected")).toBeNull();
  });
});

describe("[US1-AS2] the Stripe state", () => {
  it("needs details: `Stripe needs more details` and `Finish Stripe setup`, no first-time sentence", async () => {
    const { r } = await open(
      withCard(
        seasonFees({
          stripe: "needs_details",
          can: { connect: true, setFee: true, seePayments: true },
        }),
      ),
    );
    expect(textOf(r.byTestId("fees-card"))).toContain("Stripe needs more details");
    expect(textOf(r.byTestId("fees-finish-setup"))).toBe("Finish Stripe setup");
    expect(r.queryByTestId("fees-connect")).toBeNull();
    expect(textOf(r.byTestId("fees-card"))).not.toContain(FIRST_TIME);
  });

  it("[AS3] connected (one connection per org, so any season shows it): `Connected` and no Connect or Finish button", async () => {
    const { r } = await open();
    expect(textOf(r.byTestId("fees-connected"))).toBe("Connected");
    expect(r.queryByTestId("fees-connect")).toBeNull();
    expect(r.queryByTestId("fees-finish-setup")).toBeNull();
  });
});

describe("[US1-AS4, AS6] the fee", () => {
  it("with a fee: `$150`, `41 of 58 paid`, `Who has paid` and `Change fee`", async () => {
    const { r } = await open();
    expect(textOf(r.byTestId("fees-amount"))).toBe("$150");
    expect(textOf(r.byTestId("fees-count"))).toBe("41 of 58 paid");
    expect(textOf(r.byTestId("fees-who-paid"))).toBe("Who has paid");
    expect(textOf(r.byTestId("fees-set"))).toBe("Change fee");
  });

  it("[AS4] right after the first fee is set: `0 of 58 paid` (the paid count of the season's active registrations)", async () => {
    const { r } = await open(
      withCard(seasonFees({ counts: { paid: 0, active: 58 }, hasPayments: false })),
    );
    expect(textOf(r.byTestId("fees-count"))).toBe("0 of 58 paid");
  });

  it("[AS6] a fee with Stripe not connected still shows: the amount, the count, Who has paid, and Connect Stripe", async () => {
    const { r } = await open(
      withCard(
        seasonFees({
          stripe: "not_connected",
          can: { connect: true, setFee: true, seePayments: true },
        }),
      ),
    );
    expect(textOf(r.byTestId("fees-amount"))).toBe("$150");
    expect(r.queryByTestId("fees-connect")).not.toBeNull();
    expect(r.queryByTestId("fees-who-paid")).not.toBeNull();
  });

  it("money shows `$150.50` when not whole", async () => {
    const { r } = await open(
      withCard(
        seasonFees({
          fee: {
            amountCents: 15050,
            version: 3,
            updatedAt: "2027-06-01T15:00:00.000Z",
            updatedBy: null,
          },
        }),
      ),
    );
    expect(textOf(r.byTestId("fees-amount"))).toBe("$150.50");
  });

  it("Who has paid opens the Payments page", async () => {
    const { r } = await open();
    await press(r, "fees-who-paid");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${PAY.org}/seasons/${PAY.season}/payments`);
  });
});

describe("[Changed after approval 8] the server takes no card payments", () => {
  it("not connected and can.connect false: `Card payments aren't set up on this server.`, no Connect button; the fee still works", async () => {
    const { r } = await open({
      serverOn: false,
      season: exampleSeason({
        card: noFeeFees({ can: { connect: false, setFee: true, seePayments: false } }),
      }),
    });
    expect(textOf(r.byTestId("fees-server-off"))).toBe(
      "Card payments aren't set up on this server.",
    );
    expect(r.queryByTestId("fees-connect")).toBeNull();
    expect(r.queryByTestId("fees-set")).not.toBeNull();
  });

  it("connected: the sentence is not shown", async () => {
    const { r } = await open();
    expect(r.queryByTestId("fees-server-off")).toBeNull();
  });
});

describe("[US1-AS19, AS21] who sees the card, and what it offers", () => {
  it("[AS19] without `fees.read` in OrgDetail.permissions: no Fees card, no fee read is made", async () => {
    const { r, api } = await open({ permissions: ADMIN_PERMISSIONS });
    expect(r.queryByTestId("fees-card")).toBeNull();
    expect(allText(r)).not.toMatch(/Connect Stripe|Who has paid|Season fee/);
    expect(api.callsTo("GET", /\/fees$/)).toHaveLength(0);
  });

  it("`fees.read` only: the card shows, and each button follows can.* (no Set fee, no Connect Stripe)", async () => {
    const { r } = await open({
      permissions: [...ADMIN_PERMISSIONS, "fees.read"],
      season: exampleSeason({
        card: seasonFees({
          stripe: "not_connected",
          can: { connect: false, setFee: false, seePayments: true },
        }),
      }),
    });
    expect(r.queryByTestId("fees-card")).not.toBeNull();
    expect(r.queryByTestId("fees-set")).toBeNull();
    expect(r.queryByTestId("fees-connect")).toBeNull();
    expect(r.queryByTestId("fees-who-paid")).not.toBeNull();
  });

  it("an archived season (can.setFee false): the fee and count show, no Set fee / Change fee", async () => {
    const { r } = await open(
      withCard(seasonFees({ can: { connect: false, setFee: false, seePayments: true } })),
    );
    expect(r.queryByTestId("fees-amount")).not.toBeNull();
    expect(r.queryByTestId("fees-set")).toBeNull();
  });

  it("[AS21] a 403 mfa_required on the fees read: the MFA status is invalidated so the gate reappears (as other admin pages)", async () => {
    const api = feesAdminApi();
    api.fail("GET", /\/fees$/, { status: 403, code: "mfa_required" }, Number.POSITIVE_INFINITY);
    const r = await renderApp(<Page />, { api, params: { orgId: PAY.org, seasonId: PAY.season } });
    await r.settle();
    expect(r.queryClient.getQueryState(["mfa"])?.isInvalidated ?? true).toBe(true);
  });
});

describe("[R18, 014] its own read", () => {
  it("while `seasonFees` loads, the card shows one `Loading` placeholder inside it and the rest of the page is as today", async () => {
    const api = feesAdminApi();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const inner = api.handle.bind(api);
    api.handle = async (input, init) => {
      if (/\/fees$/.test(new URL(String(input)).pathname)) await gate;
      return inner(input, init);
    };
    const r = await renderApp(<Page />, { api, params: { orgId: PAY.org, seasonId: PAY.season } });
    const card = r.byTestId("fees-card");
    expect(within(card).queryAllByLabelText("Loading")).toHaveLength(1);
    expect(r.queryByTestId("season-name-heading")).not.toBeNull();
    expect(r.queryByTestId("fees-connect")).toBeNull();
    await act(async () => {
      release();
    });
    await r.settle();
    expect(within(r.byTestId("fees-card")).queryAllByLabelText("Loading")).toHaveLength(0);
    expect(r.queryByTestId("fees-amount")).not.toBeNull();
  });

  it("a failed read shows the card's own error box with Try again; the season page around it still works; Try again loads the card", async () => {
    const api = feesAdminApi();
    api.fail("GET", /\/fees$/, "network", 2); // the query retries once
    const r = await renderApp(<Page />, { api, params: { orgId: PAY.org, seasonId: PAY.season } });
    expect(within(r.byTestId("fees-card")).queryAllByTestId("banner-retry")).toHaveLength(1);
    expect(r.queryByTestId("season-name-heading")).not.toBeNull();
    await press(r, "banner-retry");
    expect(r.queryByTestId("fees-amount")).not.toBeNull();
  });
});

describe("[XI] accessibility", () => {
  itIsAccessibleLargest("[US1-AS1]", "the season page with the Fees card", (v) =>
    open({ permissions: FEE_PERMISSIONS }, v).then(({ r }) => r),
  );
});
