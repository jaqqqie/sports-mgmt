/**
 * [US1-AS7, P19] The Season fee card on the sign-up (link) page (`@/app/(tabs)/kids/sign-up/index`, params `{ c: <code> }`).
 * Wording (contracts/api.md §7): heading `Season fee`; amount `$150` (`$150.50` when not whole); `Per child, paid to <Org> in the app.` when card payments are
 * available, `Per child, paid to <Org> directly.` when not; it takes the place of today's line `Fees are paid to <Org> outside the app.` (`signup-fees`), which
 * shows unchanged when the link has no fee. The link page's open state carries `fee: { amountCents, cardPayments } | null` (`LinkFee`).
 * Test ids (navigation.md §6): signup-fee-card, signup-fee-amount, signup-fee-line.
 */
import { describe, expect, it } from "@jest/globals";
import SignUp from "@/app/(tabs)/kids/sign-up/index";
import { allText, itIsAccessibleLargest, textOf } from "../_support";
import {
  CODE,
  leoChild,
  ORG_NAME,
  openLinkPage,
  registrationApi,
  regSeasonWorld,
} from "../fake-api/registrations";
import { renderApp } from "../render";

const page = (fee: Record<string, unknown> | null, extra = {}) =>
  renderApp(<SignUp />, {
    api: registrationApi(regSeasonWorld(), {
      link: openLinkPage({ children: [leoChild()], fee }),
    }),
    params: { c: CODE },
    ...extra,
  });

describe("[US1-AS7] a season with a fee", () => {
  it("shows the Season fee card: `$150` and `Per child, paid to <Org> in the app.` when card payments are available", async () => {
    const r = await page({ amountCents: 15000, cardPayments: true });
    expect(r.queryByTestId("signup-fee-card")).not.toBeNull();
    expect(textOf(r.byTestId("signup-fee-card"))).toContain("Season fee");
    expect(textOf(r.byTestId("signup-fee-amount"))).toBe("$150");
    expect(textOf(r.byTestId("signup-fee-line"))).toBe(
      `Per child, paid to ${ORG_NAME} in the app.`,
    );
  });

  it("`Per child, paid to <Org> directly.` when card payments aren't available", async () => {
    const r = await page({ amountCents: 15000, cardPayments: false });
    expect(textOf(r.byTestId("signup-fee-amount"))).toBe("$150");
    expect(textOf(r.byTestId("signup-fee-line"))).toBe(`Per child, paid to ${ORG_NAME} directly.`);
  });

  it("takes the place of today's `Fees are paid to <Org> outside the app.` line", async () => {
    const r = await page({ amountCents: 15000, cardPayments: true });
    expect(r.queryByTestId("signup-fees")).toBeNull();
    expect(allText(r)).not.toContain("outside the app");
  });

  it("money shows `$150.50` when not whole, and `$1,250` with a thousands separator", async () => {
    expect(
      textOf(
        (await page({ amountCents: 15050, cardPayments: true })).byTestId("signup-fee-amount"),
      ),
    ).toBe("$150.50");
    expect(
      textOf(
        (await page({ amountCents: 125000, cardPayments: true })).byTestId("signup-fee-amount"),
      ),
    ).toBe("$1,250");
  });

  it("the card is part of the page: the season heading keeps the first focus", async () => {
    const r = await page({ amountCents: 15000, cardPayments: true });
    expect(r.focus.testID()).toBe("signup-season-heading");
  });
});

describe("[US1-AS7, P19] a season with no fee", () => {
  it("today's line shows unchanged and no fee card", async () => {
    const r = await page(null);
    expect(textOf(r.byTestId("signup-fees"))).toBe(`Fees are paid to ${ORG_NAME} outside the app.`);
    expect(r.queryByTestId("signup-fee-card")).toBeNull();
  });
});

describe("[XI] accessibility", () => {
  itIsAccessibleLargest("[US1-AS7]", "the sign-up page with a fee", (v) =>
    renderApp(<SignUp />, {
      api: registrationApi(regSeasonWorld(), {
        link: openLinkPage({
          children: [leoChild()],
          fee: { amountCents: 15000, cardPayments: true },
        }),
      }),
      params: { c: CODE },
      ...v,
    }),
  );
});
