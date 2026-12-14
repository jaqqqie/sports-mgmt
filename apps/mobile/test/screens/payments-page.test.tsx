/**
 * [US1-AS15, AS18, Changed after approval 1 and 2, R18, 014] The Payments page (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/payments/index`, params
 * `{ orgId, seasonId }`), reading `GET …/payments` (`SeasonPayments`; rows in the API's order: last name, first name).
 * Wording (contracts/api.md §7): heading `<Season> payments` (focus, scroll at top); summary `Paid` `41 · $6,150`, `Unpaid` `17 · $2,550 owed`, `Refunded` `1 · $150`, spoken
 * `Paid, 41, 6,150 dollars` and so on; filters `Unpaid` (selected first), `Paid`, `Refunded`; a row `<First Last>`, `<Division>` or `Needs a division` (then `Withdrawn` /
 * `Removed` for an ended registration), then `registered Jun 2` (unpaid), `Card · Jun 2` / `Cash · Jun 3` / `Cheque · Jun 3` (paid), `Refunded · Jul 20` (refunded);
 * an empty group `No one here.`.
 * Test ids (navigation.md §6): payments-heading, payments-summary, payments-filter-unpaid|paid|refunded, payments-row-<registrationId>, payments-empty.
 */
import { describe, expect, it } from "@jest/globals";
import { act } from "@testing-library/react-native";
import Payments from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/payments/index";
import { allText, itIsAccessibleLargest, press, textOf } from "../_support";
import { exampleSeason, feesAdminApi, PAY, payRow } from "../fake-api/fees-admin";
import { renderApp } from "../render";

const open = async (init: Parameters<typeof feesAdminApi>[0] = {}, extra = {}) => {
  const api = feesAdminApi(init);
  const r = await renderApp(<Payments />, {
    api,
    params: { orgId: PAY.org, seasonId: PAY.season },
    ...extra,
  });
  return { r, api };
};
const rowIds = (r: Awaited<ReturnType<typeof open>>["r"]) =>
  r.view
    .queryAllByTestId(/^payments-row-/)
    .map((n) => String(n.props.testID).replace("payments-row-", ""));
const selected = (r: Awaited<ReturnType<typeof open>>["r"], id: string) =>
  Boolean(
    r.byTestId(id).props.accessibilityState?.selected ?? r.byTestId(id).props["aria-selected"],
  );

describe("[US1-AS15] the page", () => {
  it("focuses the heading `Fall 2027 payments` and shows Unpaid selected first", async () => {
    const { r } = await open();
    expect(r.focus.testID()).toBe("payments-heading");
    expect(textOf(r.byTestId("payments-heading"))).toBe("Fall 2027 payments");
    expect(selected(r, "payments-filter-unpaid")).toBe(true);
    expect(selected(r, "payments-filter-paid")).toBe(false);
    expect(selected(r, "payments-filter-refunded")).toBe(false);
    expect(textOf(r.byTestId("payments-filter-unpaid"))).toBe("Unpaid");
  });

  it("the summary block: three counts and totals, each spoken as a phrase (`Paid, 41, 6,150 dollars`)", async () => {
    const { r } = await open();
    const s = textOf(r.byTestId("payments-summary"));
    expect(s).toContain("41 · $6,150");
    expect(s).toContain("17 · $2,550 owed");
    expect(s).toContain("1 · $150");
    const spoken = String(r.byTestId("payments-summary").props.accessibilityLabel ?? "");
    expect(spoken).toContain("Paid, 41, 6,150 dollars");
    expect(spoken).toContain("Unpaid, 17, 2,550 dollars owed");
    expect(spoken).toContain("Refunded, 1, 150 dollars");
  });

  it("Unpaid lists only unpaid rows, in the API's order: first and last name, division or `Needs a division`, `registered <date>`", async () => {
    const { r } = await open();
    expect(rowIds(r)).toEqual([PAY.leo, PAY.mateo]);
    const leo = textOf(r.byTestId(`payments-row-${PAY.leo}`));
    expect(leo).toContain("Leo Ortega");
    expect(leo).toContain("3rd–4th");
    expect(leo).toContain("registered Jun 2");
    const mateo = textOf(r.byTestId(`payments-row-${PAY.mateo}`));
    expect(mateo).toContain("Mateo Garza");
    expect(mateo).toContain("Needs a division");
    expect(mateo).toContain("registered Jun 4");
  });

  it("Paid lists how and when: `Card · Jun 2`, `Cash · Jun 3`, and `Cheque · Jun 3`", async () => {
    const season = exampleSeason();
    season.rows.push(
      payRow({
        registrationId: "a2000000-0000-4000-8000-0000000000c1",
        child: { firstName: "Ben", lastName: "Ito" },
        status: "paid",
        paidVia: "cheque",
        paidOn: "2027-06-03",
      }),
    );
    const { r } = await open({ season });
    await press(r, "payments-filter-paid");
    expect(selected(r, "payments-filter-paid")).toBe(true);
    expect(textOf(r.byTestId(`payments-row-${PAY.sofia}`))).toContain("Card · Jun 2");
    expect(textOf(r.byTestId(`payments-row-${PAY.ava}`))).toContain("Cash · Jun 3");
    expect(textOf(r.byTestId("payments-row-a2000000-0000-4000-8000-0000000000c1"))).toContain(
      "Cheque · Jun 3",
    );
    expect(r.queryByTestId(`payments-row-${PAY.leo}`)).toBeNull();
  });

  it("Refunded lists `Refunded · Jul 20` [Changed after approval 2]", async () => {
    const { r } = await open();
    await press(r, "payments-filter-refunded");
    expect(rowIds(r)).toEqual([PAY.zed]);
    expect(textOf(r.byTestId(`payments-row-${PAY.zed}`))).toContain("Refunded · Jul 20");
  });

  it("an empty group says `No one here.`", async () => {
    const season = exampleSeason();
    season.rows = season.rows.filter((x) => x.status !== "refunded");
    const { r } = await open({ season });
    await press(r, "payments-filter-refunded");
    expect(textOf(r.byTestId("payments-empty"))).toBe("No one here.");
    expect(rowIds(r)).toHaveLength(0);
  });
});

describe("[US1-AS18] ended registrations", () => {
  it("a withdrawn or removed registration with a payment stays, with `Withdrawn` / `Removed` after the division", async () => {
    const season = exampleSeason();
    season.rows.push(
      payRow({
        registrationId: "a2000000-0000-4000-8000-0000000000d1",
        child: { firstName: "Cal", lastName: "Reed" },
        divisionName: "5th",
        registrationStatus: "withdrawn",
        status: "paid",
        paidVia: "card",
        paidOn: "2027-06-05",
      }),
      payRow({
        registrationId: "a2000000-0000-4000-8000-0000000000d2",
        child: { firstName: "Dee", lastName: "Reed" },
        divisionName: null,
        registrationStatus: "removed",
        status: "paid",
        paidVia: "cash",
        paidOn: "2027-06-06",
      }),
    );
    const { r } = await open({ season });
    await press(r, "payments-filter-paid");
    const w = textOf(r.byTestId("payments-row-a2000000-0000-4000-8000-0000000000d1"));
    expect(w).toMatch(/5th.*Withdrawn/);
    const rm = textOf(r.byTestId("payments-row-a2000000-0000-4000-8000-0000000000d2"));
    expect(rm).toMatch(/Needs a division.*Removed/);
    // an active row never carries either word
    expect(textOf(r.byTestId(`payments-row-${PAY.sofia}`))).not.toMatch(/Withdrawn|Removed/);
  });
});

describe("[US1-AS16] opening a payment, and coming back", () => {
  it("a row opens that registration's payment page", async () => {
    const { r } = await open();
    await press(r, `payments-row-${PAY.leo}`);
    expect(r.router.lastHref()).toBe(
      `/(tabs)/admin/${PAY.org}/seasons/${PAY.season}/payments/${PAY.leo}`,
    );
  });

  it("Back keeps the filter (state of the screen) and focuses the row that opened the payment", async () => {
    const { r } = await open();
    await press(r, "payments-filter-paid");
    await press(r, `payments-row-${PAY.sofia}`);
    await r.nav.refocus();
    expect(selected(r, "payments-filter-paid")).toBe(true);
    expect(r.focus.testID()).toBe(`payments-row-${PAY.sofia}`);
  });
});

describe("[R18, 014] its own read", () => {
  it("while `seasonPayments` loads: one `Loading` placeholder and no rows; then the rows", async () => {
    const api = feesAdminApi();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const inner = api.handle.bind(api);
    api.handle = async (input, init) => {
      if (/\/payments$/.test(new URL(String(input)).pathname)) await gate;
      return inner(input, init);
    };
    const r = await renderApp(<Payments />, {
      api,
      params: { orgId: PAY.org, seasonId: PAY.season },
    });
    expect(r.view.queryAllByLabelText("Loading")).toHaveLength(1);
    expect(r.view.queryAllByTestId(/^payments-row-/)).toHaveLength(0);
    expect(r.queryByTestId("payments-empty")).toBeNull();
    await act(async () => {
      release();
    });
    await r.settle();
    expect(r.view.queryAllByLabelText("Loading")).toHaveLength(0);
    expect(rowIds(r)).toHaveLength(2);
  });

  it("a failed read shows the error box with Try again, not `No one here.`; Try again loads it", async () => {
    const api = feesAdminApi();
    api.fail("GET", /\/payments$/, "network", 2); // the query retries once: two failed answers show the error
    const r = await renderApp(<Payments />, {
      api,
      params: { orgId: PAY.org, seasonId: PAY.season },
    });
    expect(r.view.queryAllByTestId("banner-retry")).toHaveLength(1);
    expect(r.queryByTestId("payments-empty")).toBeNull();
    await press(r, "banner-retry");
    expect(rowIds(r)).toHaveLength(2);
  });

  it("[AS19] a 404 (the fees permission was taken away): the admin stack's lost-access handling (Home, the sentence), not an error page", async () => {
    const api = feesAdminApi();
    api.fail("GET", /\/payments$/, { status: 404, code: "not_found" }, Number.POSITIVE_INFINITY);
    const r = await renderApp(<Payments />, {
      api,
      params: { orgId: PAY.org, seasonId: PAY.season },
    });
    await r.settle();
    expect(r.router.lastHref()).toBe("/(tabs)/home");
    expect(r.announcements.join(" ")).toMatch(/no longer/i);
  });

  it("a 403 mfa_required invalidates the MFA status so the check reappears", async () => {
    const api = feesAdminApi();
    api.fail("GET", /\/payments$/, { status: 403, code: "mfa_required" }, Number.POSITIVE_INFINITY);
    const r = await renderApp(<Payments />, {
      api,
      params: { orgId: PAY.org, seasonId: PAY.season },
    });
    await r.settle();
    expect(r.queryClient.getQueryState(["mfa"])?.isInvalidated ?? true).toBe(true);
    expect(allText(r)).not.toContain("Leo Ortega");
  });
});

describe("[XI] accessibility", () => {
  itIsAccessibleLargest("[US1-AS15]", "the Payments page", (v) => open({}, v).then(({ r }) => r));
});
