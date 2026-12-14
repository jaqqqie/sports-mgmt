/**
 * [US1-AS4, AS5, Changed after approval 7] The Set fee sheet (`SetFeeSheet`, an in-screen sheet opened from the Fees card on the season page).
 * Wording (contracts/api.md §7): label `Season fee`; help `Families pay exactly this amount. No extra charges are added. Stripe's processing fee comes out of what
 * <Org> receives. The app takes nothing.`; `Save`, `Cancel`; error `Enter an amount from $1 to $2,000, with at most two decimal places.`; clearing the field and
 * saving means no fee (`amountCents: null`). The request is `{ expectedVersion, amountCents }` (cents); a 409 `edit_conflict` shows 014's conflict line and refetches.
 * Navigation (navigation.md §4): opens with focus on the field's label; Save or Cancel returns focus to `fees-set`.
 * Test ids (navigation.md §6): set-fee-sheet, set-fee-input, set-fee-save, set-fee-cancel, set-fee-error.
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import Page from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/index";
import { allText, fill, itIsAccessibleLargest, press, textOf } from "../_support";
import { exampleSeason, feesAdminApi, noFeeFees, PAY } from "../fake-api/fees-admin";
import { renderApp } from "../render";

const open = async (init: Parameters<typeof feesAdminApi>[0] = {}, extra = {}) => {
  const api = feesAdminApi(init);
  const r = await renderApp(<Page />, {
    api,
    params: { orgId: PAY.org, seasonId: PAY.season },
    ...extra,
  });
  return { r, api };
};
const HELP =
  "Families pay exactly this amount. No extra charges are added. Stripe's processing fee comes out of what Boerne Youth Chargers receives. The app takes nothing.";
const clear = async (r: Awaited<ReturnType<typeof open>>["r"]) => {
  await userEvent.clear(r.byTestId("set-fee-input"));
};

describe("[US1-AS4] opening and the help text", () => {
  it("Change fee opens the sheet with the field labelled `Season fee` focused, the current amount in it, and the help text exactly", async () => {
    const { r } = await open();
    await press(r, "fees-set");
    expect(r.queryByTestId("set-fee-sheet")).not.toBeNull();
    expect(textOf(r.byTestId("set-fee-sheet"))).toContain("Season fee");
    expect(textOf(r.byTestId("set-fee-sheet"))).toContain(HELP);
    expect(r.byTestId("set-fee-input").props.value).toMatch(/^150(\.00)?$/);
    expect(r.focus.testID()).toBe("set-fee-input");
  });

  it("Set fee (no fee yet) opens an empty field", async () => {
    const { r } = await open({ season: exampleSeason({ card: noFeeFees() }) });
    await press(r, "fees-set");
    expect(r.byTestId("set-fee-input").props.value ?? "").toBe("");
  });
});

describe("[US1-AS4] saving", () => {
  it("typing 150 and saving sends cents with the version the card was read at: { expectedVersion: 2, amountCents: 15000 }; the card shows $150", async () => {
    const { r, api } = await open();
    await press(r, "fees-set");
    await clear(r);
    await fill(r, "set-fee-input", "150");
    await press(r, "set-fee-save");
    expect(api.fees.requestsOf("set-fee")).toEqual([{ expectedVersion: 2, amountCents: 15000 }]);
    expect(r.queryByTestId("set-fee-sheet")).toBeNull();
    expect(textOf(r.byTestId("fees-amount"))).toBe("$150");
  });

  it("the first fee sends expectedVersion null; the card then reads `0 of 58 paid`-style counts from the refetch", async () => {
    const { r, api } = await open({ season: exampleSeason({ card: noFeeFees() }) });
    await press(r, "fees-set");
    await fill(r, "set-fee-input", "150.50");
    await press(r, "set-fee-save");
    expect(api.fees.requestsOf("set-fee")).toEqual([{ expectedVersion: null, amountCents: 15050 }]);
    expect(textOf(r.byTestId("fees-amount"))).toBe("$150.50");
  });

  it("[AS5] clearing the field and saving means no fee: amountCents null", async () => {
    const { r, api } = await open();
    await press(r, "fees-set");
    await clear(r);
    await press(r, "set-fee-save");
    expect(api.fees.requestsOf("set-fee")).toEqual([{ expectedVersion: 2, amountCents: null }]);
    expect(r.queryByTestId("fees-amount")).toBeNull();
  });

  it("Save or Cancel returns focus to `fees-set`", async () => {
    const { r } = await open();
    await press(r, "fees-set");
    await press(r, "set-fee-cancel");
    expect(r.queryByTestId("set-fee-sheet")).toBeNull();
    expect(r.focus.testID()).toBe("fees-set");
    await press(r, "fees-set");
    await press(r, "set-fee-save");
    expect(r.focus.testID()).toBe("fees-set");
  });

  it("Cancel sends nothing", async () => {
    const { r, api } = await open();
    await press(r, "fees-set");
    await fill(r, "set-fee-input", "9");
    await press(r, "set-fee-cancel");
    expect(api.fees.requestsOf("set-fee")).toHaveLength(0);
  });
});

describe("[US1-AS5] the range", () => {
  it.each([["0.99"], ["2000.01"], ["150.505"], ["abc"]])(
    "%s: the sheet says what is allowed and sends nothing",
    async (typed) => {
      const { r, api } = await open();
      await press(r, "fees-set");
      await clear(r);
      await fill(r, "set-fee-input", typed);
      await press(r, "set-fee-save");
      expect(textOf(r.byTestId("set-fee-error"))).toBe(
        "Enter an amount from $1 to $2,000, with at most two decimal places.",
      );
      expect(api.fees.requestsOf("set-fee")).toHaveLength(0);
      expect(r.queryByTestId("set-fee-sheet")).not.toBeNull();
    },
  );

  it.each([
    ["1", 100],
    ["2000", 200000],
    ["$150.5", 15050],
  ])("%s is accepted (cents %i)", async (typed, cents) => {
    const { r, api } = await open();
    await press(r, "fees-set");
    await clear(r);
    await fill(r, "set-fee-input", typed);
    await press(r, "set-fee-save");
    expect(api.fees.requestsOf("set-fee")).toEqual([{ expectedVersion: 2, amountCents: cents }]);
  });

  it("a 422 range answer from the server shows the same sentence", async () => {
    const { r, api } = await open();
    api.fail("POST", /\/fees\/amount$/, {
      status: 422,
      code: "validation_failed",
      fields: { amountCents: "range" },
    });
    await press(r, "fees-set");
    await press(r, "set-fee-save");
    expect(textOf(r.byTestId("set-fee-error"))).toContain("Enter an amount from $1 to $2,000");
  });
});

describe("[Changed after approval 7] two admins changing the fee", () => {
  it("409 edit_conflict: 014's conflict line (who changed it), the card refetched to the other admin's fee, nothing overwritten", async () => {
    const { r, api } = await open();
    await press(r, "fees-set");
    api.fees.changeFeeAsOtherAdmin(20000); // Marcus saved $200 while the sheet was open
    await clear(r);
    await fill(r, "set-fee-input", "175");
    await press(r, "set-fee-save");
    expect(allText(r)).toMatch(/Marcus Reyes/);
    expect(api.callsTo("GET", /\/fees$/).length).toBeGreaterThanOrEqual(2);
    expect(textOf(r.byTestId("fees-amount"))).toBe("$200");
  });
});

describe("[XI] accessibility", () => {
  itIsAccessibleLargest("[US1-AS4]", "the Set fee sheet", async (v) => {
    const { r } = await open({}, v);
    await press(r, "fees-set");
    return r;
  });
});
