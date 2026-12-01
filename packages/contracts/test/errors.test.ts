import { describe, expect, it } from "vitest";
import {
  API_ERROR_CODES,
  ApiErrorSchema,
  HTTP_STATUS_BY_ERROR_CODE,
  isSmCode,
  SM_CODES,
  SM_MAPPING,
} from "../src/errors.js";

describe("errors", () => {
  it("SM001..SM015 all mapped", () => {
    expect(SM_CODES).toHaveLength(15);
    for (const c of SM_CODES) expect(SM_MAPPING[c]).toBeDefined();
  });
  it("SM mapping statuses agree with public code statuses", () => {
    for (const c of SM_CODES) {
      const m = SM_MAPPING[c];
      if (m.code) expect(HTTP_STATUS_BY_ERROR_CODE[m.code]).toBe(m.status);
    }
  });
  it("contract statuses", () => {
    expect(HTTP_STATUS_BY_ERROR_CODE.not_managing).toBe(403);
    expect(HTTP_STATUS_BY_ERROR_CODE.invite_invalid).toBe(410);
    expect(HTTP_STATUS_BY_ERROR_CODE.rate_limited).toBe(429);
    expect(SM_MAPPING.SM011.status).toBe(200);
    expect(Object.keys(HTTP_STATUS_BY_ERROR_CODE).sort()).toEqual([...API_ERROR_CODES].sort());
  });
  it("isSmCode", () => {
    expect(isSmCode("SM007")).toBe(true);
    expect(isSmCode("SM016")).toBe(false);
    expect(isSmCode(7)).toBe(false);
  });
  it("error envelope round-trips", () => {
    const e = { error: { code: "invalid_dob", message: "x", fields: { dateOfBirth: "future" } } };
    expect(ApiErrorSchema.parse(e)).toEqual(e);
    expect(ApiErrorSchema.safeParse({ error: { code: "nope", message: "x" } }).success).toBe(false);
  });
});
