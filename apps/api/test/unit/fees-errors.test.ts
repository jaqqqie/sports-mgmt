/**
 * [013 contracts/api.md §2 "Changes to existing files", FR-009, FR-012, AS-23] The five new public codes: SM054..SM057 map to 409
 * (`fee_already_paid`, `fee_not_owed`, `card_payments_unavailable`, `fee_already_marked`), `payment_provider_failed` is a 502, and each carries the
 * fixed developer text from contracts §2 (never the database message). Run by explicit path (see `vitest.config.ts`):
 * the codes are not in `SM_CODES` yet, so `mapDbError` answers `internal` 500 and the first assertion fails.
 */
import {
  API_ERROR_CODES,
  ApiErrorSchema,
  HTTP_STATUS_BY_ERROR_CODE,
  SM_CODES,
  SM_MAPPING,
} from "@sm/contracts";
import { describe, expect, it } from "vitest";
import { ERROR_MESSAGES, mapDbError, problem } from "../../src/db/errors.js";

const CASES = [
  ["SM054", "fee_already_paid", "This fee is already paid."],
  ["SM055", "fee_not_owed", "This season has no fee to pay."],
  [
    "SM056",
    "card_payments_unavailable",
    "Card payments aren't available for this organization right now.",
  ],
  ["SM057", "fee_already_marked", "This fee is already marked paid."],
] as const;

describe("[contracts §2] SM054..SM057", () => {
  it.each(CASES)("%s is a 409 %s with the fixed message", (sm, code, message) => {
    const out = mapDbError({ code: sm, detail: "secret detail 4242 4242 4242 4242" });
    expect(out).toEqual({ status: 409, error: { code, message } });
    expect(ApiErrorSchema.safeParse({ error: out.error }).success).toBe(true);
    expect(JSON.stringify(out)).not.toContain("secret detail");
  });

  it.each(CASES)("%s is in SM_CODES and its mapping says 409 %s", (sm, code) => {
    expect(SM_CODES).toContain(sm);
    expect(SM_MAPPING[sm]).toMatchObject({ code, status: 409 });
  });
});

describe("[contracts §2] payment_provider_failed", () => {
  it("is a public code answered with 502 and its fixed message", () => {
    expect(API_ERROR_CODES).toContain("payment_provider_failed");
    expect(HTTP_STATUS_BY_ERROR_CODE.payment_provider_failed).toBe(502);
    expect(ERROR_MESSAGES.payment_provider_failed).toBe(
      "The payment service didn't answer. Try again.",
    );
    const out = problem("payment_provider_failed", 502);
    expect(out).toEqual({
      status: 502,
      error: {
        code: "payment_provider_failed",
        message: "The payment service didn't answer. Try again.",
      },
    });
    expect(ApiErrorSchema.safeParse({ error: out.error }).success).toBe(true);
  });

  it("the four 409 codes are 409 in the status table", () => {
    for (const [, code] of CASES) expect(HTTP_STATUS_BY_ERROR_CODE[code]).toBe(409);
  });
});

describe("[contracts §2] a fee amount outside the range (SM009 amountCents) is a 422 validation_failed", () => {
  it("fields.amountCents is 'range'", () => {
    const out = mapDbError({ code: "SM009", detail: "amountCents" });
    expect(out.status).toBe(422);
    expect(out.error.code).toBe("validation_failed");
    expect(out.error.fields).toEqual({ amountCents: "range" });
  });
});
