import { z } from "zod";
import { EditConflict } from "./api/seasons.js";

/** DB error codes raised by the database layer (data-model.md §6). */
export const SM_CODES = [
  "SM001",
  "SM002",
  "SM003",
  "SM004",
  "SM005",
  "SM006",
  "SM007",
  "SM008",
  "SM009",
  "SM010",
  "SM011",
  "SM012",
  "SM013",
  "SM014",
  "SM015",
  "SM016",
  "SM017",
  "SM018",
  "SM019",
  "SM020",
  "SM021",
  "SM022",
  "SM023",
  "SM024",
  "SM025",
  "SM026",
  "SM027",
  "SM028",
  "SM029",
  "SM030",
  "SM031",
  "SM032",
  "SM033",
  "SM034",
  "SM035",
  "SM036",
  "SM037",
  "SM038",
] as const;
export type SmCode = (typeof SM_CODES)[number];

/** Public API error codes (contracts/api.md, Errors table). */
export const API_ERROR_CODES = [
  "bad_request",
  "unauthenticated",
  "not_managing",
  "not_found",
  "profile_required",
  "guardian_limit",
  "must_hand_off_first",
  "last_guardian",
  "cannot_accept_own_invite",
  "not_eligible_target",
  "profile_exists",
  "invite_invalid",
  "validation_failed",
  "invalid_dob",
  "rate_limited",
  "internal",
  "mfa_required",
  "not_admin",
  "admin_limit",
  "last_admin",
  "mfa_already_enrolled",
  "mfa_invalid",
  "mfa_locked",
  "edit_conflict",
  "gone",
  "name_taken",
  "division_limit",
  "season_archived",
  "season_not_empty",
  "team_limit",
  "division_not_empty",
  "team_archived",
  "team_has_staff",
  "staff_limit",
  "team_staff_limit",
  "position_taken",
  "role_retired",
  "already_on_team",
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export const ApiErrorCodeSchema = z.enum(API_ERROR_CODES);

export const HTTP_STATUS_BY_ERROR_CODE: Record<ApiErrorCode, number> = {
  bad_request: 400,
  unauthenticated: 401,
  not_managing: 403,
  not_found: 404,
  profile_required: 409,
  guardian_limit: 409,
  must_hand_off_first: 409,
  last_guardian: 409,
  cannot_accept_own_invite: 409,
  not_eligible_target: 409,
  profile_exists: 409,
  invite_invalid: 410,
  validation_failed: 422,
  invalid_dob: 422,
  rate_limited: 429,
  internal: 500,
  mfa_required: 403,
  not_admin: 403,
  admin_limit: 409,
  last_admin: 409,
  mfa_already_enrolled: 409,
  mfa_invalid: 422,
  mfa_locked: 429,
  edit_conflict: 409,
  gone: 410,
  name_taken: 409,
  division_limit: 409,
  season_archived: 409,
  season_not_empty: 409,
  team_limit: 409,
  division_not_empty: 409,
  team_archived: 409,
  team_has_staff: 409,
  staff_limit: 409,
  team_staff_limit: 409,
  position_taken: 409,
  role_retired: 409,
  already_on_team: 409,
};

export type SmMapping = {
  name: string;
  /** Public code, or null when the SQLSTATE is not an error response (SM011). */
  code: ApiErrorCode | null;
  status: number;
};

/** data-model.md §6 table. SM011 is a 200 `{state:'already_guardian'}`, not an error. */
export const SM_MAPPING: Record<SmCode, SmMapping> = {
  SM001: { name: "not_found", code: "not_found", status: 404 },
  SM002: { name: "not_managing", code: "not_managing", status: 403 },
  SM003: { name: "guardian_limit", code: "guardian_limit", status: 409 },
  SM004: { name: "must_hand_off_first", code: "must_hand_off_first", status: 409 },
  SM005: { name: "last_guardian", code: "last_guardian", status: 409 },
  SM006: { name: "invalid_dob", code: "invalid_dob", status: 422 },
  SM007: { name: "invite_invalid", code: "invite_invalid", status: 410 },
  SM008: { name: "profile_required", code: "profile_required", status: 409 },
  SM009: { name: "validation_failed", code: "validation_failed", status: 422 },
  SM010: { name: "cannot_accept_own_invite", code: "cannot_accept_own_invite", status: 409 },
  SM011: { name: "already_guardian", code: null, status: 200 },
  SM012: { name: "child_guardian_invariant", code: "internal", status: 500 },
  SM013: { name: "unaudited_change", code: "internal", status: 500 },
  SM014: { name: "audit_append_only", code: "internal", status: 500 },
  SM015: { name: "not_eligible_target", code: "not_eligible_target", status: 409 },
  SM016: { name: "mfa_required", code: "mfa_required", status: 403 },
  SM017: { name: "admin_limit", code: "admin_limit", status: 409 },
  SM018: { name: "last_admin", code: "last_admin", status: 409 },
  SM019: { name: "not_admin", code: "not_admin", status: 403 },
  SM020: { name: "mfa_already_enrolled", code: "mfa_already_enrolled", status: 409 },
  SM021: { name: "org_admin_invariant", code: "internal", status: 500 },
  SM022: { name: "edit_conflict", code: "edit_conflict", status: 409 },
  SM023: { name: "gone", code: "gone", status: 410 },
  SM024: { name: "name_taken", code: "name_taken", status: 409 },
  SM025: { name: "division_limit", code: "division_limit", status: 409 },
  SM026: { name: "season_archived", code: "season_archived", status: 409 },
  SM027: { name: "season_not_empty", code: "season_not_empty", status: 409 },
  SM028: { name: "team_limit", code: "team_limit", status: 409 },
  SM029: { name: "division_not_empty", code: "division_not_empty", status: 409 },
  SM030: { name: "team_archived", code: "team_archived", status: 409 },
  SM031: { name: "role_definition_invalid", code: "internal", status: 500 },
  SM032: { name: "team_has_staff", code: "team_has_staff", status: 409 },
  SM033: { name: "staff_limit", code: "staff_limit", status: 409 },
  SM034: { name: "team_staff_limit", code: "team_staff_limit", status: 409 },
  SM035: { name: "position_taken", code: "position_taken", status: 409 },
  SM036: { name: "role_retired", code: "role_retired", status: 409 },
  SM037: { name: "already_on_team", code: "already_on_team", status: 409 },
  SM038: { name: "staff_invariant", code: "internal", status: 500 },
};

export function isSmCode(value: unknown): value is SmCode {
  return typeof value === "string" && (SM_CODES as readonly string[]).includes(value);
}

export const ApiErrorSchema = z.object({
  error: z.object({
    code: ApiErrorCodeSchema,
    message: z.string(),
    fields: z.record(z.string(), z.string()).optional(),
    /** 007: `current` is omitted on the two staff removals (no season to show); season and team edits still send it. */
    conflict: EditConflict.extend({ current: EditConflict.shape.current.optional() }).optional(),
    /** `division_not_empty`: how many teams (archived included) the division still holds. */
    teamCount: z.number().int().min(1).optional(),
    /** `team_has_staff`: how many people and open invites the team still has. */
    staffCount: z.number().int().min(1).optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;
