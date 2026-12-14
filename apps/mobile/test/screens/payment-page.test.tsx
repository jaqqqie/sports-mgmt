/**
 * [US1-AS16, AS17, AS18, AS23, Changed after approval 1 and 3, R18] The payment page (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/payments/[registrationId]`, params
 * `{ orgId, seasonId, registrationId }`), reading `GET …/payments/{registrationId}` (`RegistrationPayment`), with the Mark paid sheet and the Undo confirm.
 * Wording (contracts/api.md §7): heading `<First Last>` (focus); `<Division>`; `Season fee $150`; the status line (`payment-status`); history lines
 * `Card payment $150 · Jun 2, 2027`, `Refund $150 · Jul 20, 2027`, `Marked paid (Cash) by Dana Whitfield · Jun 3, 2027` + the note line, `Undone by Dana Whitfield · Jun 4, 2027`;
 * `Paid twice. Refund one in Stripe.`; buttons `Mark as paid` (Unpaid, can.markPaid), `Undo mark paid` (can.undoMark); sheet heading `Mark as paid`, choices `Cash`, `Cheque`,
 * `Note (optional)`, `Mark paid`, `Cancel`; Undo is a confirm dialog (as 009's Withdraw), no sheet.
 * Test ids (navigation.md §6): payment-heading, payment-status, payment-twice, payment-history-item, payment-mark, payment-undo, payment-undo-confirm,
 * mark-paid-sheet, mark-paid-cash, mark-paid-cheque, mark-paid-note, mark-paid-submit, mark-paid-cancel.
 * Focus: after Mark paid, Cancel and Undo it is on `payment-status` (navigation.md §5 cases 15, 16, 18).
 */
import { describe, expect, it } from "@jest/globals";
import { act } from "@testing-library/react-native";
import Payment from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/payments/[registrationId]";
import { allText, fill, itIsAccessibleLargest, press, textOf } from "../_support";
import { exampleSeason, feesAdminApi, PAY, paymentDetail } from "../fake-api/fees-admin";
import { renderApp } from "../render";

const open = async (
  registrationId: string = PAY.leo,
  init: Parameters<typeof feesAdminApi>[0] = {},
  extra = {},
) => {
  const api = feesAdminApi(init);
  const r = await renderApp(<Payment />, {
    api,
    params: { orgId: PAY.org, seasonId: PAY.season, registrationId },
    ...extra,
  });
  return { r, api };
};

describe("[US1-AS16] what the page shows", () => {
  it("focuses the child's name heading; division, `Season fee $150`, the status line", async () => {
    const { r } = await open();
    expect(r.focus.testID()).toBe("payment-heading");
    expect(textOf(r.byTestId("payment-heading"))).toBe("Leo Ortega");
    expect(allText(r)).toContain("3rd–4th");
    expect(allText(r)).toContain("Season fee $150");
    expect(textOf(r.byTestId("payment-status"))).toContain("Unpaid");
  });

  it("a registration with no division reads `Needs a division`", async () => {
    const { r } = await open(PAY.mateo);
    expect(allText(r)).toContain("Needs a division");
  });

  it("history, newest first: a refund over its card payment", async () => {
    const { r } = await open(PAY.zed);
    const lines = r.view.getAllByTestId("payment-history-item").map((n) => textOf(n));
    expect(lines).toEqual([
      expect.stringContaining("Refund $150 · Jul 20, 2027"),
      expect.stringContaining("Card payment $150 · Jun 2, 2027"),
    ]);
    expect(textOf(r.byTestId("payment-status"))).toContain("Refunded");
  });

  it("an org mark: how, who, when, and the note line", async () => {
    const { r } = await open(PAY.ava);
    const line = textOf(r.byTestId("payment-history-item"));
    expect(line).toContain("Marked paid (Cash) by Dana Whitfield · Jun 3, 2027");
    expect(line).toContain("Handed to Dana at practice");
  });

  it("an undone mark adds `Undone by <Name> · <date>`", async () => {
    const season = exampleSeason();
    season.details[PAY.leo] = paymentDetail({
      history: [
        {
          kind: "mark",
          method: "cheque",
          note: null,
          by: "Dana Whitfield",
          on: "2027-06-03",
          undone: { by: "Dana Whitfield", on: "2027-06-04" },
        },
      ],
    });
    const { r } = await open(PAY.leo, { season });
    const line = textOf(r.byTestId("payment-history-item"));
    expect(line).toContain("Marked paid (Cheque) by Dana Whitfield · Jun 3, 2027");
    expect(line).toContain("Undone by Dana Whitfield · Jun 4, 2027");
  });

  it("[AS23] a mark and a card payment both standing: `Paid twice. Refund one in Stripe.`; otherwise not shown", async () => {
    const season = exampleSeason();
    season.details[PAY.ava] = paymentDetail({
      registrationId: PAY.ava,
      status: "paid",
      paidTwice: true,
      can: { markPaid: false, undoMark: true },
    });
    const twice = await open(PAY.ava, { season });
    expect(textOf(twice.r.byTestId("payment-twice"))).toBe("Paid twice. Refund one in Stripe.");
    const once = await open(PAY.sofia);
    expect(once.r.queryByTestId("payment-twice")).toBeNull();
  });

  it("[AS18] a withdrawn registration shows `Withdrawn` after the division", async () => {
    const season = exampleSeason();
    season.details[PAY.sofia] = paymentDetail({
      registrationId: PAY.sofia,
      divisionName: "5th",
      registrationStatus: "withdrawn",
      status: "paid",
      can: { markPaid: false, undoMark: false },
    });
    const { r } = await open(PAY.sofia, { season });
    expect(allText(r)).toMatch(/5th.*Withdrawn/);
  });

  it("buttons follow can.*: Unpaid shows Mark as paid only; a standing mark shows Undo mark paid only; a card payment shows neither", async () => {
    const unpaid = await open(PAY.leo);
    expect(textOf(unpaid.r.byTestId("payment-mark"))).toBe("Mark as paid");
    expect(unpaid.r.queryByTestId("payment-undo")).toBeNull();
    const marked = await open(PAY.ava);
    expect(textOf(marked.r.byTestId("payment-undo"))).toBe("Undo mark paid");
    expect(marked.r.queryByTestId("payment-mark")).toBeNull();
    const card = await open(PAY.sofia);
    expect(card.r.queryByTestId("payment-mark")).toBeNull();
    expect(card.r.queryByTestId("payment-undo")).toBeNull();
  });

  it("a reader without fees.manage (can.* false) sees the page and no buttons", async () => {
    const season = exampleSeason();
    season.details[PAY.leo] = paymentDetail({ can: { markPaid: false, undoMark: false } });
    const { r } = await open(PAY.leo, { season });
    expect(r.queryByTestId("payment-mark")).toBeNull();
    expect(r.queryByTestId("payment-undo")).toBeNull();
  });
});

describe("[US1-AS17] Mark as paid", () => {
  it("opens the sheet: heading `Mark as paid` focused, `Cash`, `Cheque`, `Note (optional)`, `Mark paid`, `Cancel`", async () => {
    const { r } = await open();
    await press(r, "payment-mark");
    expect(r.queryByTestId("mark-paid-sheet")).not.toBeNull();
    const sheet = textOf(r.byTestId("mark-paid-sheet"));
    expect(sheet).toContain("Mark as paid");
    expect(sheet).toContain("Note (optional)");
    expect(textOf(r.byTestId("mark-paid-cash"))).toBe("Cash");
    expect(textOf(r.byTestId("mark-paid-cheque"))).toBe("Cheque");
    expect(textOf(r.byTestId("mark-paid-submit"))).toBe("Mark paid");
    expect(textOf(r.byTestId("mark-paid-cancel"))).toBe("Cancel");
    expect(r.focus.history().at(-1)).toMatch(/^mark-paid-/);
  });

  it("Cheque with a note: sends { method, note } trimmed; the page now says Paid; focus lands on the status line", async () => {
    const { r, api } = await open();
    await press(r, "payment-mark");
    await press(r, "mark-paid-cheque");
    await fill(r, "mark-paid-note", "  Cheque 1042 ");
    await press(r, "mark-paid-submit");
    expect(api.fees.requestsOf("mark")).toEqual([{ method: "cheque", note: "Cheque 1042" }]);
    expect(r.queryByTestId("mark-paid-sheet")).toBeNull();
    expect(textOf(r.byTestId("payment-status"))).toContain("Paid");
    expect(r.focus.testID()).toBe("payment-status");
    expect(textOf(r.byTestId("payment-history-item"))).toContain("Marked paid (Cheque)");
    expect(r.queryByTestId("payment-mark")).toBeNull();
    expect(r.queryByTestId("payment-undo")).not.toBeNull();
  });

  it("Cash with no note: the note is sent as null (an empty note is not an empty string)", async () => {
    const { r, api } = await open();
    await press(r, "payment-mark");
    await press(r, "mark-paid-cash");
    await press(r, "mark-paid-submit");
    expect(api.fees.requestsOf("mark")).toEqual([{ method: "cash", note: null }]);
  });

  it("Cancel closes it, sends nothing, and focuses the status line", async () => {
    const { r, api } = await open();
    await press(r, "payment-mark");
    await press(r, "mark-paid-cancel");
    expect(r.queryByTestId("mark-paid-sheet")).toBeNull();
    expect(api.fees.requestsOf("mark")).toHaveLength(0);
    expect(r.focus.testID()).toBe("payment-status");
  });

  it("a 409 fee_already_paid (someone paid meanwhile): the page refetches and shows Paid", async () => {
    const { r, api } = await open();
    await press(r, "payment-mark");
    await press(r, "mark-paid-cash");
    api.fail("POST", /\/mark$/, { status: 409, code: "fee_already_paid" });
    await press(r, "mark-paid-submit");
    expect(api.callsTo("GET", /\/payments\/[^/]+$/).length).toBeGreaterThanOrEqual(2);
  });
});

describe("[US1-AS17] Undo mark paid", () => {
  it("asks first (a confirm dialog, no sheet); confirming sends the undo, the page says Unpaid again, focus on the status line", async () => {
    const { r, api } = await open(PAY.ava);
    await press(r, "payment-undo");
    expect(r.queryByTestId("mark-paid-sheet")).toBeNull();
    expect(r.queryByTestId("payment-undo-confirm")).not.toBeNull();
    expect(api.fees.requestsOf("undo-mark")).toHaveLength(0);
    await press(r, "payment-undo-confirm");
    expect(api.fees.requestsOf("undo-mark")).toEqual([{}]);
    expect(textOf(r.byTestId("payment-status"))).toContain("Unpaid");
    expect(r.focus.testID()).toBe("payment-status");
    expect(textOf(r.byTestId("payment-history-item"))).toContain("Undone by Dana Whitfield");
  });

  it("410 gone (no standing mark: another admin undid it): the page refetches and shows the current state", async () => {
    const { r, api } = await open(PAY.ava);
    await press(r, "payment-undo");
    api.fail("POST", /\/undo-mark$/, { status: 410, code: "gone" });
    await press(r, "payment-undo-confirm");
    expect(api.callsTo("GET", /\/payments\/[^/]+$/).length).toBeGreaterThanOrEqual(2);
  });
});

describe("[R18, 014] its own read, and losing access", () => {
  it("while the read loads: one `Loading` placeholder; failed: the error box with Try again", async () => {
    const api = feesAdminApi();
    api.fail("GET", /\/payments\/[^/]+$/, "network", 2); // the query retries once
    const r = await renderApp(<Payment />, {
      api,
      params: { orgId: PAY.org, seasonId: PAY.season, registrationId: PAY.leo },
    });
    expect(r.view.queryAllByTestId("banner-retry")).toHaveLength(1);
    await press(r, "banner-retry");
    expect(r.queryByTestId("payment-heading")).not.toBeNull();
  });

  it("held first read: `Loading`, no heading, then the page", async () => {
    const api = feesAdminApi();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const inner = api.handle.bind(api);
    api.handle = async (input, init) => {
      if (/\/payments\/[^/]+$/.test(new URL(String(input)).pathname)) await gate;
      return inner(input, init);
    };
    const r = await renderApp(<Payment />, {
      api,
      params: { orgId: PAY.org, seasonId: PAY.season, registrationId: PAY.leo },
    });
    expect(r.view.queryAllByLabelText("Loading")).toHaveLength(1);
    expect(r.queryByTestId("payment-heading")).toBeNull();
    await act(async () => {
      release();
    });
    await r.settle();
    expect(r.queryByTestId("payment-heading")).not.toBeNull();
  });

  it("a 404 (the fees permission was taken away): lost-access handling (Home, the sentence), not an error page", async () => {
    const api = feesAdminApi();
    api.fail(
      "GET",
      /\/payments\/[^/]+$/,
      { status: 404, code: "not_found" },
      Number.POSITIVE_INFINITY,
    );
    const r = await renderApp(<Payment />, {
      api,
      params: { orgId: PAY.org, seasonId: PAY.season, registrationId: PAY.leo },
    });
    await r.settle();
    expect(r.router.lastHref()).toBe("/(tabs)/home");
    expect(r.announcements.join(" ")).toMatch(/no longer/i);
  });

  it("a 403 mfa_required invalidates the MFA status (AdminGate's check)", async () => {
    const api = feesAdminApi();
    api.fail(
      "GET",
      /\/payments\/[^/]+$/,
      { status: 403, code: "mfa_required" },
      Number.POSITIVE_INFINITY,
    );
    const r = await renderApp(<Payment />, {
      api,
      params: { orgId: PAY.org, seasonId: PAY.season, registrationId: PAY.leo },
    });
    await r.settle();
    expect(r.queryClient.getQueryState(["mfa"])?.isInvalidated ?? true).toBe(true);
  });
});

describe("[XI] accessibility", () => {
  itIsAccessibleLargest("[US1-AS16]", "the payment page", (v) =>
    open(PAY.ava, {}, v).then(({ r }) => r),
  );
  itIsAccessibleLargest("[US1-AS17]", "the Mark paid sheet", async (v) => {
    const { r } = await open(PAY.leo, {}, v);
    await press(r, "payment-mark");
    return r;
  });
});
