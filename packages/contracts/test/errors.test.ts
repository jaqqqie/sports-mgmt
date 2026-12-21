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
  it("SM001..SM059 all mapped", () => {
    expect(SM_CODES).toHaveLength(59);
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
    expect(API_ERROR_CODES).toHaveLength(60);
  });
  it("004 codes map to the contracts/api.md statuses", () => {
    expect(SM_MAPPING.SM022).toEqual({ name: "edit_conflict", code: "edit_conflict", status: 409 });
    expect(SM_MAPPING.SM023).toEqual({ name: "gone", code: "gone", status: 410 });
    expect(SM_MAPPING.SM024).toEqual({ name: "name_taken", code: "name_taken", status: 409 });
    expect(SM_MAPPING.SM025).toEqual({
      name: "division_limit",
      code: "division_limit",
      status: 409,
    });
    expect(SM_MAPPING.SM026).toEqual({
      name: "season_archived",
      code: "season_archived",
      status: 409,
    });
    expect(SM_MAPPING.SM027).toEqual({
      name: "season_not_empty",
      code: "season_not_empty",
      status: 409,
    });
    for (const c of [
      "edit_conflict",
      "name_taken",
      "division_limit",
      "season_archived",
      "season_not_empty",
    ]) {
      expect(HTTP_STATUS_BY_ERROR_CODE[c as keyof typeof HTTP_STATUS_BY_ERROR_CODE]).toBe(409);
    }
    expect(HTTP_STATUS_BY_ERROR_CODE.gone).toBe(410);
  });
  it("005 codes map to the contracts/api.md statuses", () => {
    expect(SM_MAPPING.SM028).toEqual({ name: "team_limit", code: "team_limit", status: 409 });
    expect(SM_MAPPING.SM029).toEqual({
      name: "division_not_empty",
      code: "division_not_empty",
      status: 409,
    });
    expect(SM_MAPPING.SM030).toEqual({ name: "team_archived", code: "team_archived", status: 409 });
    for (const c of ["team_limit", "division_not_empty", "team_archived"] as const) {
      expect(HTTP_STATUS_BY_ERROR_CODE[c]).toBe(409);
    }
  });
  it("006 codes map to the contracts/api.md statuses", () => {
    expect(SM_MAPPING.SM031).toEqual({
      name: "role_definition_invalid",
      code: "internal",
      status: 500,
    });
    expect(SM_MAPPING.SM038).toEqual({ name: "staff_invariant", code: "internal", status: 500 });
    const pairs = [
      ["SM032", "team_has_staff"],
      ["SM033", "staff_limit"],
      ["SM034", "team_staff_limit"],
      ["SM035", "position_taken"],
      ["SM036", "role_retired"],
      ["SM037", "already_on_team"],
    ] as const;
    for (const [sm, code] of pairs) {
      expect(SM_MAPPING[sm]).toEqual({ name: code, code, status: 409 });
      expect(HTTP_STATUS_BY_ERROR_CODE[code]).toBe(409);
    }
  });
  it("team_has_staff carries a staff count of at least 1", () => {
    const e = { error: { code: "team_has_staff", message: "x", staffCount: 2 } };
    expect(ApiErrorSchema.parse(e)).toEqual(e);
    expect(ApiErrorSchema.safeParse({ error: { ...e.error, staffCount: 0 } }).success).toBe(false);
  });
  it("division_not_empty carries a team count of at least 1", () => {
    const e = { error: { code: "division_not_empty", message: "x", teamCount: 3 } };
    expect(ApiErrorSchema.parse(e)).toEqual(e);
    expect(ApiErrorSchema.safeParse({ error: { ...e.error, teamCount: 0 } }).success).toBe(false);
  });
  it("025: SM058 and SM059 map to invite_wrong_address (403) and invite_no_email (410)", () => {
    expect(SM_MAPPING.SM058).toEqual({
      name: "invite_wrong_address",
      code: "invite_wrong_address",
      status: 403,
    });
    expect(SM_MAPPING.SM059).toEqual({
      name: "invite_no_email",
      code: "invite_no_email",
      status: 410,
    });
    expect(HTTP_STATUS_BY_ERROR_CODE.invite_wrong_address).toBe(403);
    expect(HTTP_STATUS_BY_ERROR_CODE.invite_no_email).toBe(410);
    expect(API_ERROR_CODES.slice(-2)).toEqual(["invite_wrong_address", "invite_no_email"]);
  });
  it("isSmCode", () => {
    expect(isSmCode("SM007")).toBe(true);
    expect(isSmCode("SM016")).toBe(true);
    expect(isSmCode("SM021")).toBe(true);
    expect(isSmCode("SM027")).toBe(true);
    expect(isSmCode("SM030")).toBe(true);
    expect(isSmCode("SM031")).toBe(true);
    expect(isSmCode("SM038")).toBe(true);
    expect(isSmCode("SM059")).toBe(true);
    expect(isSmCode("SM060")).toBe(false);
    expect(isSmCode(7)).toBe(false);
  });
  it("error envelope round-trips", () => {
    const e = { error: { code: "invalid_dob", message: "x", fields: { dateOfBirth: "future" } } };
    expect(ApiErrorSchema.parse(e)).toEqual(e);
    expect(ApiErrorSchema.safeParse({ error: { code: "nope", message: "x" } }).success).toBe(false);
  });
});
