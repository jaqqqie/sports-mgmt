/**
 * [FR-012, Changed after approval 6, research R13] The six fee sentences in the org Activity list (`@/app/(tabs)/admin/[orgId]/activity`) and in the org page's latest five
 * (`@/app/(tabs)/admin/[orgId]/index`, `OrgDetail.activity`). Items carry `fee: { childName, amountCents, fromAmountCents, method }` (contracts/api.md §2) and `season: { name }`.
 *  fee.amount_changed  `Dana Whitfield set the Fall 2027 fee to $150` · `… changed the Fall 2027 fee from $150 to $175` · `… removed the Fall 2027 fee`
 *  fee.stripe_connected `Dana Whitfield connected Boerne Youth Chargers to Stripe`
 *  fee.marked_paid     `Dana Whitfield marked Leo Ortega's Fall 2027 fee paid (cash)` / `(cheque)`
 *  fee.mark_undone     `Dana Whitfield undid the paid mark on Leo Ortega's Fall 2027 fee`
 *  fee.card_paid       (actor system, no actor shown) `Card payment of $150 for Leo Ortega's Fall 2027 fee`
 *  fee.card_refunded   `Refund of $50 on Leo Ortega's Fall 2027 fee`
 * The API lists these to `fees.read` holders only and never on the child's Activity (the app renders what it is sent).
 */
import { describe, expect, it } from "@jest/globals";
import Activity from "@/app/(tabs)/admin/[orgId]/activity";
import OrgPage from "@/app/(tabs)/admin/[orgId]/index";
import { allText, newApi } from "../_support";
import { AID, adminWorld, chargers, orgActivityItem } from "../admin-fixtures";
import { renderApp } from "../render";

const DANA = { kind: "adult", name: "Dana Whitfield", isMe: false } as const;
const season = { name: "Fall 2027" };
const fee = (over: Record<string, unknown> = {}) => ({
  childName: null,
  amountCents: null,
  fromAmountCents: null,
  method: null,
  ...over,
});
const LEO = "Leo Ortega";
const CASES: [string, Record<string, unknown>, string][] = [
  [
    "fee.amount_changed",
    { fee: fee({ amountCents: 15000 }) },
    "Dana Whitfield set the Fall 2027 fee to $150",
  ],
  [
    "fee.amount_changed",
    { fee: fee({ amountCents: 17500, fromAmountCents: 15000 }) },
    "Dana Whitfield changed the Fall 2027 fee from $150 to $175",
  ],
  [
    "fee.amount_changed",
    { fee: fee({ amountCents: null, fromAmountCents: 15000 }) },
    "Dana Whitfield removed the Fall 2027 fee",
  ],
  [
    "fee.stripe_connected",
    { season: null, fee: fee() },
    "Dana Whitfield connected Boerne Youth Chargers to Stripe",
  ],
  [
    "fee.marked_paid",
    { fee: fee({ childName: LEO, amountCents: 15000, method: "cash" }) },
    "Dana Whitfield marked Leo Ortega's Fall 2027 fee paid (cash)",
  ],
  [
    "fee.marked_paid",
    { fee: fee({ childName: LEO, amountCents: 15000, method: "cheque" }) },
    "Dana Whitfield marked Leo Ortega's Fall 2027 fee paid (cheque)",
  ],
  [
    "fee.mark_undone",
    { fee: fee({ childName: LEO, method: "cash" }) },
    "Dana Whitfield undid the paid mark on Leo Ortega's Fall 2027 fee",
  ],
  [
    "fee.card_paid",
    { actor: { kind: "system" }, fee: fee({ childName: LEO, amountCents: 15000 }) },
    "Card payment of $150 for Leo Ortega's Fall 2027 fee",
  ],
  [
    "fee.card_refunded",
    { actor: { kind: "system" }, fee: fee({ childName: LEO, amountCents: 5000 }) },
    "Refund of $50 on Leo Ortega's Fall 2027 fee",
  ],
];
const item = (n: number, action: string, over: Record<string, unknown>) =>
  orgActivityItem({
    id: String(6000 + n),
    at: `2027-06-${String(10 + n).padStart(2, "0")}T12:00:00.000Z`,
    actor: DANA,
    action: action as never,
    subject: null,
    season,
    ...over,
  } as never);

describe("[FR-012] the org Activity list", () => {
  it.each(CASES.map(([a, o, t], i) => [i, a, t, o] as const))(
    "%i: %s -> %s",
    async (i, action, sentence, over) => {
      const api = newApi(
        adminWorld([chargers()], { activity: { [AID.org1]: [item(i, action, over)] } }),
      );
      const r = await renderApp(<Activity />, { api, params: { orgId: AID.org1 } });
      expect(allText(r)).toContain(sentence);
      expect(allText(r)).not.toMatch(/made a change|undefined|null/);
    },
  );

  it("the system actor's lines are shown without a person's name in front", async () => {
    const [action, over] = CASES[7] as (typeof CASES)[number]; // [action, extra fields, sentence]
    const api = newApi(
      adminWorld([chargers()], { activity: { [AID.org1]: [item(7, action, over)] } }),
    );
    const r = await renderApp(<Activity />, { api, params: { orgId: AID.org1 } });
    const line =
      r.view
        .getAllByTestId("org-activity-item")
        .map((n) => String(n.props.accessibilityLabel ?? ""))[0] ?? "";
    expect(allText(r)).not.toMatch(/system|Stripe made|Dana Whitfield card/i);
    expect(line).not.toMatch(/system/i);
  });

  it("amounts keep cents when not whole: `Refund of $50.25 on …`", async () => {
    const api = newApi(
      adminWorld([chargers()], {
        activity: {
          [AID.org1]: [
            item(1, "fee.card_refunded", {
              actor: { kind: "system" },
              fee: fee({ childName: LEO, amountCents: 5025 }),
            }),
          ],
        },
      }),
    );
    const r = await renderApp(<Activity />, { api, params: { orgId: AID.org1 } });
    expect(allText(r)).toContain("Refund of $50.25 on Leo Ortega's Fall 2027 fee");
  });
});

describe("[FR-012] the org page's latest five", () => {
  it("the same sentences show in the Activity card (a fee line among the latest five)", async () => {
    const api = newApi(
      adminWorld([
        chargers({
          activity: CASES.slice(0, 5).map(([a, o], i) => item(i, a, o)),
        }),
      ]),
    );
    const r = await renderApp(<OrgPage />, { api, params: { orgId: AID.org1 } });
    const text = allText(r);
    for (const [, , sentence] of CASES.slice(0, 5)) expect(text).toContain(sentence);
  });
});
