import { describe, expect, it } from "vitest";
import { normalizePhone } from "../src/phone.js";

describe("normalizePhone [FR-006] [FR-015]", () => {
  it.each([
    ["(415) 555-2671", "+14155552671"],
    ["415-555-2671", "+14155552671"],
    ["415.555.2671", "+14155552671"],
    ["+1 415 555 2671", "+14155552671"],
    ["  4155552671 ", "+14155552671"],
    ["+44 20 7946 0958", "+442079460958"],
  ])("normalises %s", (input, e164) => {
    expect(normalizePhone(input)).toEqual({ ok: true, e164 });
  });
  it("uses the region for national numbers", () => {
    expect(normalizePhone("020 7946 0958", "GB")).toEqual({ ok: true, e164: "+442079460958" });
  });
  it.each(["", "abc", "555", "123", "+1 123", "000-000-0000", "+999 1234567"])(
    "rejects %s",
    (input) => {
      expect(normalizePhone(input).ok).toBe(false);
    },
  );
});
