import { describe, expect, it } from "vitest";
import {
  addDays,
  dobMessage,
  parseIsoDate,
  subtractYears,
  utcDateOf,
  validateDateOfBirth,
} from "../src/dob.js";

const today = "2026-11-29";
const ok = { ok: true };

describe("validateDateOfBirth [FR-010]", () => {
  it("accepts a typical child", () => {
    expect(validateDateOfBirth("2016-04-02", today)).toEqual(ok);
  });
  it("accepts today and tomorrow (time-zone tolerance), rejects the day after", () => {
    expect(validateDateOfBirth("2026-11-29", today)).toEqual(ok);
    expect(validateDateOfBirth("2026-11-30", today)).toEqual(ok);
    expect(validateDateOfBirth("2026-12-01", today)).toEqual({ ok: false, reason: "future" });
  });
  it("rejects far-future dates", () => {
    expect(validateDateOfBirth("2040-01-01", today)).toEqual({ ok: false, reason: "future" });
  });
  it("19th birthday today is too old; the day after it is accepted", () => {
    expect(validateDateOfBirth("2007-11-29", today)).toEqual({ ok: false, reason: "too_old" });
    expect(validateDateOfBirth("2007-11-30", today)).toEqual(ok);
    expect(validateDateOfBirth("2007-11-28", today)).toEqual({ ok: false, reason: "too_old" });
  });
  it("leap-day today: 19 years earlier clamps to Feb 28", () => {
    // 2028-02-29 minus 19 years = 2009-02-28
    expect(validateDateOfBirth("2009-02-28", "2028-02-29")).toEqual({
      ok: false,
      reason: "too_old",
    });
    expect(validateDateOfBirth("2009-03-01", "2028-02-29")).toEqual(ok);
  });
  it("leap-day birthday child", () => {
    expect(validateDateOfBirth("2016-02-29", today)).toEqual(ok);
    // Born 2008-02-29: turns 19 on 2027-02-28 (clamped), so today 2027-02-27 is still under 19
    expect(validateDateOfBirth("2008-02-29", "2027-02-27")).toEqual(ok);
    expect(validateDateOfBirth("2008-02-29", "2027-02-28")).toEqual(ok);
    expect(validateDateOfBirth("2008-02-29", "2027-03-01")).toEqual({
      ok: false,
      reason: "too_old",
    });
  });
  it("rejects malformed and impossible dates", () => {
    for (const d of [
      "",
      "abc",
      "2016-4-2",
      "2016-02-30",
      "2015-02-29",
      "2016-13-01",
      "0000-01-01",
    ]) {
      expect(validateDateOfBirth(d, today)).toEqual({ ok: false, reason: "format" });
    }
    expect(validateDateOfBirth("2016-04-02", "garbage")).toEqual({ ok: false, reason: "format" });
  });
  it("has a message for every issue", () => {
    for (const i of ["format", "future", "too_old"] as const) expect(dobMessage(i)).toBeTruthy();
  });
});

describe("date helpers [FR-010]", () => {
  it("utcDateOf uses UTC, not local time", () => {
    expect(utcDateOf(new Date("2026-11-29T23:59:59Z"))).toBe("2026-11-29");
    expect(utcDateOf(new Date("2026-11-30T00:00:00Z"))).toBe("2026-11-30");
  });
  it("addDays crosses month, year and leap boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
  });
  it("subtractYears clamps Feb 29", () => {
    expect(subtractYears("2028-02-29", 19)).toBe("2009-02-28");
    expect(subtractYears("2028-02-29", 4)).toBe("2024-02-29");
  });
  it("parseIsoDate", () => {
    expect(parseIsoDate("2024-02-29")).toEqual({ y: 2024, m: 2, d: 29 });
    expect(parseIsoDate("2023-02-29")).toBeNull();
  });
});
