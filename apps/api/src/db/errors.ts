import { type ApiErrorCode, isSmCode, SM_MAPPING } from "@sm/contracts";

export interface MappedError {
  status: number;
  error: {
    code: ApiErrorCode;
    message: string;
    fields?: Record<string, string>;
    teamCount?: number;
  };
}

/** Developer text per public code. Fixed strings: never the database message (FR-029, FR-028). */
export const ERROR_MESSAGES: Record<ApiErrorCode, string> = {
  bad_request: "The request body is not valid JSON.",
  unauthenticated: "Sign in again.",
  not_managing: "Only the managing guardian can do this.",
  not_found: "Not found.",
  profile_required: "Create your profile first.",
  guardian_limit: "A child can have at most 8 guardians and open invites.",
  must_hand_off_first: "Hand off the managing role first.",
  last_guardian: "A child needs at least one guardian.",
  cannot_accept_own_invite: "You cannot accept your own invite.",
  not_eligible_target: "That guardian cannot be chosen for this action.",
  profile_exists: "A profile already exists.",
  invite_invalid: "This invite is no longer valid.",
  validation_failed: "Some fields are not valid.",
  invalid_dob: "The date of birth is not valid.",
  rate_limited: "Too many requests. Try again later.",
  mfa_required: "Confirm it's you with your second sign-in step first.",
  not_admin: "Only an organization admin can do this.",
  admin_limit: "An organization can have at most 10 admins and open invites.",
  last_admin: "An organization needs at least one admin.",
  mfa_already_enrolled: "A second sign-in step is already set up.",
  mfa_invalid: "That didn't work. Try again.",
  mfa_locked: "Too many tries. Wait a few minutes.",
  edit_conflict: "Someone else changed this first.",
  gone: "This was deleted or removed by another admin.",
  name_taken: "That name is already used.",
  division_limit: "A season can have at most 30 divisions.",
  season_archived: "Restore this season before changing it.",
  season_not_empty: "Remove this season's divisions before deleting it.",
  team_limit: "A division can have at most 20 teams.",
  division_not_empty: "Move or delete this division's teams before removing it.",
  team_archived: "Restore this team before changing it.",
  internal: "Something went wrong.",
};

export function problem(
  code: ApiErrorCode,
  status: number,
  fields?: Record<string, string>,
): MappedError {
  return {
    status,
    error: { code, message: ERROR_MESSAGES[code], ...(fields ? { fields } : {}) },
  };
}

/**
 * SQLSTATE `SMxxx` -> HTTP (data-model §6). Anything that is not a mapped SM code is a 500 `internal`;
 * the database message is never echoed because it can hold personal data.
 */
export function mapDbError(err: { code?: string; detail?: string; message?: string }): MappedError {
  const code = err.code;
  if (!isSmCode(code)) return problem("internal", 500);
  const m = SM_MAPPING[code];
  if (m.code === null) return problem("internal", 500); // SM011 is a 200, never an error response
  if (code === "SM006") {
    const issue = err.detail === "future" || err.detail === "too_old" ? err.detail : "invalid";
    return problem("invalid_dob", m.status, { dateOfBirth: issue });
  }
  // A move whose target division is gone: the same 410, with the field the app marks.
  if (code === "SM023" && err.detail === "divisionId") {
    return problem("gone", m.status, { divisionId: "gone" });
  }
  if (code === "SM029") {
    const base = problem("division_not_empty", m.status);
    const n = err.detail !== undefined && /^[0-9]+$/.test(err.detail) ? Number(err.detail) : 0;
    return n >= 1 ? { ...base, error: { ...base.error, teamCount: n } } : base;
  }
  if (code === "SM024") return problem("name_taken", m.status, { name: "taken" });
  return problem(m.code, m.status);
}
