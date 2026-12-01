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
  it("SM001..SM021 all mapped", () => {
    expect(SM_CODES).toHaveLength(21);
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
  it("002 codes map to the contracts/api.md statuses", () => {
    expect(SM_MAPPING.SM016).toEqual({ name: "mfa_required", code: "mfa_required", status: 403 });
    expect(SM_MAPPING.SM017.code).toBe("admin_limit");
    expect(SM_MAPPING.SM018.code).toBe("last_admin");
    expect(SM_MAPPING.SM019).toMatchObject({ code: "not_admin", status: 403 });
    expect(SM_MAPPING.SM020).toMatchObject({ code: "mfa_already_enrolled", status: 409 });
    expect(SM_MAPPING.SM021).toMatchObject({ code: "internal", status: 500 });
    expect(HTTP_STATUS_BY_ERROR_CODE.mfa_invalid).toBe(422);
    expect(API_ERROR_CODES).not.toContain("recovery_code_invalid");
    expect(HTTP_STATUS_BY_ERROR_CODE.mfa_locked).toBe(429);
    expect(API_ERROR_CODES).toHaveLength(23);
  });
  it("isSmCode", () => {
    expect(isSmCode("SM007")).toBe(true);
    expect(isSmCode("SM016")).toBe(true);
    expect(isSmCode("SM021")).toBe(true);
    expect(isSmCode("SM022")).toBe(false);
    expect(isSmCode(7)).toBe(false);
  });
  it("error envelope round-trips", () => {
    const e = { error: { code: "invalid_dob", message: "x", fields: { dateOfBirth: "future" } } };
    expect(ApiErrorSchema.parse(e)).toEqual(e);
    expect(ApiErrorSchema.safeParse({ error: { code: "nope", message: "x" } }).success).toBe(false);
  });
});
