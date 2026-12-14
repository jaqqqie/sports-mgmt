import { describe, expect, it } from "vitest";
import { orgActivitySentence } from "../src/orgActivity.js";

// 013 (specs/013-registration-fees T008; research R13 sentences, contracts/api.md §5, FR-012, 'Changed after approval' 6).
// The `fee` snapshot is OrgActivityItem.fee {childName, amountCents, fromAmountCents, method}; the season name comes from `season`.

const ORG = { orgName: "Boerne Youth Chargers" };
const dana = { kind: "adult", name: "Dana Whitfield", isMe: false } as const;
const you = { kind: "adult", name: "Dana Whitfield", isMe: true } as const;
const system = { kind: "system" } as const;
const season = { name: "Fall 2027" };

type FeeSnapshot = {
  childName: string | null;
  amountCents: number | null;
  fromAmountCents: number | null;
  method: string | null;
};
const none: FeeSnapshot = {
  childName: null,
  amountCents: null,
  fromAmountCents: null,
  method: null,
};
const line = (
  actor: typeof dana | typeof you | typeof system,
  action: string,
  fee: Partial<FeeSnapshot>,
  withSeason = true,
) =>
  orgActivitySentence(
    { actor, action, ...(withSeason ? { season } : {}), fee: { ...none, ...fee } } as never,
    ORG,
  );

describe("org activity fee sentences [R13, FR-012]", () => {
  it("fee.amount_changed: set", () => {
    expect(line(dana, "fee.amount_changed", { amountCents: 15000 })).toBe(
      "Dana Whitfield set the Fall 2027 fee to $150",
    );
  });
  it("fee.amount_changed: changed, with cents", () => {
    expect(line(dana, "fee.amount_changed", { fromAmountCents: 15000, amountCents: 17550 })).toBe(
      "Dana Whitfield changed the Fall 2027 fee from $150 to $175.50",
    );
  });
  it("fee.amount_changed: removed", () => {
    expect(line(dana, "fee.amount_changed", { fromAmountCents: 15000, amountCents: null })).toBe(
      "Dana Whitfield removed the Fall 2027 fee",
    );
  });
  it("the actor is You when it is the reader", () => {
    expect(line(you, "fee.amount_changed", { amountCents: 15000 })).toBe(
      "You set the Fall 2027 fee to $150",
    );
  });
  it("fee.stripe_connected names the org from the context", () => {
    expect(line(dana, "fee.stripe_connected", {}, false)).toBe(
      "Dana Whitfield connected Boerne Youth Chargers to Stripe",
    );
  });
  it("fee.marked_paid: cash and cheque", () => {
    expect(line(dana, "fee.marked_paid", { childName: "Leo Ortega", method: "cash" })).toBe(
      "Dana Whitfield marked Leo Ortega's Fall 2027 fee paid (cash)",
    );
    expect(line(dana, "fee.marked_paid", { childName: "Leo Ortega", method: "cheque" })).toBe(
      "Dana Whitfield marked Leo Ortega's Fall 2027 fee paid (cheque)",
    );
  });
  it("fee.mark_undone", () => {
    expect(line(dana, "fee.mark_undone", { childName: "Leo Ortega" })).toBe(
      "Dana Whitfield undid the paid mark on Leo Ortega's Fall 2027 fee",
    );
  });
  it("fee.card_paid: system actor, shown without an actor", () => {
    expect(line(system, "fee.card_paid", { childName: "Leo Ortega", amountCents: 15000 })).toBe(
      "Card payment of $150 for Leo Ortega's Fall 2027 fee",
    );
  });
  it("fee.card_refunded: system actor, shown without an actor", () => {
    expect(line(system, "fee.card_refunded", { childName: "Leo Ortega", amountCents: 5000 })).toBe(
      "Refund of $50 on Leo Ortega's Fall 2027 fee",
    );
  });
  it("no sentence leaks the word 'made a change' for a fee action (a known action has its own text)", () => {
    for (const action of [
      "fee.amount_changed",
      "fee.stripe_connected",
      "fee.marked_paid",
      "fee.mark_undone",
      "fee.card_paid",
      "fee.card_refunded",
    ]) {
      expect(
        line(dana, action, { childName: "Leo Ortega", amountCents: 15000, method: "cash" }),
      ).not.toContain("made a change");
    }
  });
});
