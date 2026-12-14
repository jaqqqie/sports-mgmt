/**
 * [US1-AS11, AS12, AS13, AS14, FR-010, FR-016, H2] The fee on the child page's Teams & seasons rows (`@/app/(tabs)/kids/[childId]/index`, params `{ childId }`),
 * reading `GET /v1/children/{childId}/registrations` where each item carries `fee: ChildRegistrationFee | null`.
 * Labels (FR-010): `Paid` tone neutral, `Unpaid` tone warning, `Refunded` tone info, beside today's `Registered` (positive); each is spoken with its text.
 * Lines (contracts/api.md §7): unpaid `Season fee $150, not paid yet.` + button `Pay $150` (only when `can.pay`), else `Season fee $150. Pay <Org> directly.`;
 * paid by card `Paid $150 on Jun 2, 2027`; paid to the org `Paid to <Org> on Jun 3, 2027` (never the admin's name or the note); partial refund `Refunded $50 of $150`;
 * refunded `<Org> refunded $150 on Jul 20, 2027`, no Pay button. H2: two $150 card payments still read `Paid $150 on <first date>`.
 * Test ids (navigation.md §6): child-season-fee-<registrationId> (the status label and its line), child-season-pay-<registrationId>.
 */
import { describe, expect, it } from "@jest/globals";
import { themeFor } from "@sm/theme";
import { within } from "@testing-library/react-native";
import type { TestInstance } from "test-renderer";
import ChildProfile from "@/app/(tabs)/kids/[childId]/index";
import { allText, itIsAccessibleLargest, press, styleOf, textOf } from "../_support";
import {
  childReg,
  FEE,
  feesGuardianApi,
  paidByCard,
  paidToOrg,
  unpaidFee,
} from "../fake-api/fees-guardian";
import { aliceMe, c1AsAlice, ID } from "../fixtures";
import { renderApp } from "../render";

const ORG = "Boerne Youth Chargers";
const leo = () => c1AsAlice({ firstName: "Leo", preferredName: null });
const open = (items: Record<string, unknown>[], extra = {}, params = {}) => {
  const api = feesGuardianApi(
    { me: aliceMe, children: [leo()], activity: { [ID.c1]: [] } },
    { items: { [ID.c1]: items } },
  );
  return renderApp(<ChildProfile />, { api, params: { childId: ID.c1, ...params }, ...extra }).then(
    (r) => ({ r, api }),
  );
};
/** The status label (beside Registered) and the line below it. */
type R = {
  byTestId(id: string): TestInstance;
  view: { getByTestId(id: string, o?: { includeHiddenElements: boolean }): unknown };
};
/** The status label is hidden from screen readers (the line below speaks it), so it is looked up with hidden elements included. */
const statusNode = (r: R, id: string = FEE.regLeo) =>
  r.view.getByTestId(`child-season-feestatus-${id}`, {
    includeHiddenElements: true,
  }) as TestInstance;
const fee = (r: R) =>
  `${textOf(statusNode(r))} ${textOf(r.byTestId(`child-season-fee-${FEE.regLeo}`))}`;

/** The tint behind the word `text` inside the fee element (the status label's own view). */
function tintOf(node: TestInstance, text: string): unknown {
  let el: TestInstance | null = within(node as never).getByText(text, {
    includeHiddenElements: true,
  }) as unknown as TestInstance;
  while (el) {
    const bg = styleOf(el).backgroundColor;
    if (bg) return bg;
    el = el.parent;
  }
  return undefined;
}

describe("[US1-AS11, FR-010] Unpaid", () => {
  it("`Registered` and `Unpaid` (warning), `Season fee $150, not paid yet.` and `Pay $150` when can.pay", async () => {
    const { r } = await open([childReg()]);
    expect(textOf(r.byTestId("child-season-row"))).toContain("Registered");
    expect(fee(r)).toContain("Unpaid");
    expect(fee(r)).toContain("Season fee $150, not paid yet.");
    expect(textOf(r.byTestId(`child-season-pay-${FEE.regLeo}`))).toBe("Pay $150");
    const t = themeFor("light").color;
    expect(tintOf(statusNode(r), "Unpaid")).toBe(t.statusWarning);
  });

  it("[FR-010, P4] the status label is in the same row as `Registered`; the line and Pay are below it; the line is spoken with the status", async () => {
    const { r } = await open([childReg()]);
    const status = statusNode(r);
    const registered = within(r.byTestId("child-season-row") as never).getByText("Registered");
    expect(status.parent).toBe((registered as unknown as TestInstance).parent?.parent);
    const line = r.byTestId(`child-season-fee-${FEE.regLeo}`);
    expect(line.props.accessibilityLabel).toBe("Unpaid. Season fee $150, not paid yet.");
    expect(line.props.accessible).toBe(true);
    expect(textOf(line)).not.toContain("Unpaid");
  });

  it("Pay $150 opens the pay step for this registration: pay?registrationId=<id>&from=child", async () => {
    const { r } = await open([childReg()]);
    await press(r, `child-season-pay-${FEE.regLeo}`);
    const href = r.router.lastHref() ?? "";
    expect(href.split("?")[0]).toBe(`/(tabs)/kids/${ID.c1}/pay`);
    const q = new URLSearchParams(href.split("?")[1]);
    expect(q.get("registrationId")).toBe(FEE.regLeo);
    expect(q.get("from")).toBe("child");
  });

  it("when the guardian can't pay by card (can.pay false): `Season fee $150. Pay <Org> directly.` and no Pay button", async () => {
    const { r } = await open([childReg({ fee: unpaidFee({ can: { pay: false } }) })]);
    expect(fee(r)).toContain("Unpaid");
    expect(fee(r)).toContain(`Season fee $150. Pay ${ORG} directly.`);
    expect(r.queryByTestId(`child-season-pay-${FEE.regLeo}`)).toBeNull();
  });

  it("[AS14] a registration made before the fee was set shows Unpaid and Pay $150 too (any row, any guardian: Sam sees what Priya sees)", async () => {
    const { r } = await open([
      childReg({ id: FEE.regSofia, registeredAt: "2027-05-01T10:00:00.000Z" }),
    ]);
    expect(textOf(statusNode(r, FEE.regSofia))).toContain("Unpaid");
    expect(r.queryByTestId(`child-season-pay-${FEE.regSofia}`)).not.toBeNull();
  });

  it("no fee (`fee: null`): no status label, no line, no Pay: the row is today's", async () => {
    const { r } = await open([childReg({ fee: null })]);
    expect(r.queryByTestId(`child-season-fee-${FEE.regLeo}`)).toBeNull();
    expect(allText(r)).not.toMatch(/Unpaid|Season fee/);
  });
});

describe("[US1-AS12, AS13, FR-016] Paid and Refunded", () => {
  it("paid by card: `Paid` (neutral) and `Paid $150 on Jun 2, 2027`, no Pay button", async () => {
    const { r } = await open([childReg({ fee: paidByCard("2027-06-02") })]);
    expect(fee(r)).toContain("Paid");
    expect(fee(r)).toContain("Paid $150 on Jun 2, 2027");
    expect(r.queryByTestId(`child-season-pay-${FEE.regLeo}`)).toBeNull();
    expect(tintOf(statusNode(r), "Paid")).toBe(themeFor("light").color.statusNeutral);
  });

  it("[H2] two $150 card payments (the API sends the FIRST one's amount): still `Paid $150 on <first date>`, not $300", async () => {
    const { r } = await open([childReg({ fee: paidByCard("2027-06-02", 15000) })]);
    expect(fee(r)).toContain("Paid $150 on Jun 2, 2027");
    expect(fee(r)).not.toContain("$300");
  });

  it("paid to the org by a mark: `Paid to <Org> on Jun 3, 2027`, never the admin's name or the note", async () => {
    const { r } = await open([childReg({ fee: paidToOrg("2027-06-03") })]);
    expect(fee(r)).toContain(`Paid to ${ORG} on Jun 3, 2027`);
    expect(allText(r)).not.toMatch(/Dana|Whitfield|Cheque|cash|note/i);
    expect(r.queryByTestId(`child-season-pay-${FEE.regLeo}`)).toBeNull();
  });

  it("a partial refund of $50 on a Paid row: `Paid` and `Refunded $50 of $150`", async () => {
    const { r } = await open([
      childReg({
        fee: {
          ...paidByCard(),
          refunded: { amountCents: 5000, cardAmountCents: 15000, on: "2027-07-20" },
        },
      }),
    ]);
    expect(fee(r)).toContain("Paid");
    expect(fee(r)).toContain("Refunded $50 of $150");
  });

  it("fully refunded: `Refunded` (info) and `<Org> refunded $150 on Jul 20, 2027`, no Pay button", async () => {
    const { r } = await open([
      childReg({
        fee: unpaidFee({
          status: "refunded",
          can: { pay: false },
          refunded: { amountCents: 15000, cardAmountCents: 15000, on: "2027-07-20" },
        }),
      }),
    ]);
    expect(fee(r)).toContain("Refunded");
    expect(fee(r)).toContain(`${ORG} refunded $150 on Jul 20, 2027`);
    expect(r.queryByTestId(`child-season-pay-${FEE.regLeo}`)).toBeNull();
    expect(tintOf(statusNode(r), "Refunded")).toBe(themeFor("light").color.statusInfo);
  });

  it("`Registered` stays beside the fee label (positive), the fee never replaces it", async () => {
    const { r } = await open([childReg({ fee: paidByCard() })]);
    expect(tintOf(r.byTestId("child-season-row"), "Registered")).toBe(
      themeFor("light").color.statusPositive,
    );
  });
});

describe("[XI] status labels are spoken with their text", () => {
  it("the fee element reads its label and line (a screen reader hears `Unpaid` and the sentence, not a colour)", async () => {
    const { r } = await open([childReg()]);
    const node = r.byTestId(`child-season-fee-${FEE.regLeo}`);
    const spoken = String(node.props.accessibilityLabel ?? textOf(node));
    expect(spoken).toMatch(/Unpaid/);
    expect(spoken).toMatch(/Season fee \$150/);
  });

  itIsAccessibleLargest("[FR-010]", "the child page with an unpaid fee", (v) =>
    open([childReg()], v).then(({ r }) => r),
  );
});
