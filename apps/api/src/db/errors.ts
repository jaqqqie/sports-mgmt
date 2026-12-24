import { type ApiErrorCode, isSmCode, SeasonAnswers, SM_MAPPING } from "@sm/contracts";
import { SIGNUP_ITEMS, WAIVER_KINDS } from "@sm/domain";

export interface MappedError {
  status: number;
  error: {
    code: ApiErrorCode;
    message: string;
    fields?: Record<string, string>;
    teamCount?: number;
    staffCount?: number;
    registrationCount?: number;
    waitlistCount?: number;
    playerCount?: number;
    eventCount?: number;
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
  invite_wrong_address: "This invite is for a different email address.",
  invite_no_email: "This invite was made for a phone number. Ask for a new invite.",
  validation_failed: "Some fields are not valid.",
  invalid_dob: "The date of birth is not valid.",
  rate_limited: "Too many requests. Try again later.",
  not_admin: "Only an organization admin can do this.",
  admin_limit: "An organization can have at most 10 admins and open invites.",
  last_admin: "An organization needs at least one admin.",
  edit_conflict: "Someone else changed this first.",
  gone: "This was deleted or removed by another admin.",
  name_taken: "That name is already used.",
  division_limit: "A season can have at most 30 divisions.",
  season_archived: "Restore this season before changing it.",
  season_not_empty: "Remove this season's divisions before deleting it.",
  team_limit: "A division can have at most 20 teams.",
  division_not_empty: "Move or delete this division's teams before removing it.",
  team_archived: "Restore this team before changing it.",
  team_has_staff: "Remove this team's staff first, or archive it.",
  staff_limit: "An organization can have up to 100 staff and pending staff invites.",
  team_staff_limit: "A team can have up to 6 people in this role, pending invites included.",
  position_taken: "Someone already holds that position.",
  role_retired: "That role is no longer offered.",
  already_on_team: "They are already on this team.",
  division_has_registrations: "Move or remove this division's registrations before removing it.",
  registration_closed: "Registration for this season is closed.",
  already_registered: "This child is already registered for this season.",
  season_started: "The season has started. Ask the organization to withdraw.",
  no_divisions: "Add a division before opening registration.",
  season_ended: "This season has ended.",
  season_has_registrations: "This season has registrations. Archive it instead.",
  team_has_players: "Take this team's players off it first.",
  team_has_events: "Cancel or delete this team's events to come first.",
  season_events_outside: "Some events fall outside these dates.",
  event_ended: "This event has ended.",
  event_cancelled: "This event was cancelled.",
  chat_post_removed: "This message was removed.",
  chat_edit_window_closed: "This message can't be edited any more.",
  chat_already_reported: "You've already reported this message.",
  fee_already_paid: "This fee is already paid.",
  fee_not_owed: "This season has no fee to pay.",
  card_payments_unavailable: "Card payments aren't available for this organization right now.",
  fee_already_marked: "This fee is already marked paid.",
  address_hidden: "This address is hidden under a court order.",
  own_child: "Another admin must do this: you are this child's guardian.",
  waiver_not_opened: "Open this paper before you sign it.",
  waiver_damaged: "This file no longer matches what was signed.",
  division_full: "This division is full.",
  waitlist_off: "The waitlist is not taking new children.",
  already_waiting: "This child is already on the waitlist for this season.",
  division_open: "This division has places. Sign up instead.",
  division_has_waitlist: "Clear this division's waitlist before removing it.",
  not_approved: "This opens after our check.",
  waiting_limit: "You already have 3 leagues or clubs waiting for our check.",
  club_limit: "A league can have at most 50 clubs.",
  already_approved: "This is already approved. Ask us to change the name.",
  payment_provider_failed: "The payment service didn't answer. Try again.",
  internal: "Something went wrong.",
};

const SCHEDULE_DETAIL =
  /^(kind|date|startTime|endTime|arriveTime|location|opponent|homeAway|notes|firstDate|untilDate|weekdays|reason|reasonText):([a-z_]+)(?::([0-9]+))?$/;

/** 047: the item or answer a details save or a sign-up refused. The name only, never the value. */
const DETAIL_FIELDS: ReadonlySet<string> = new Set([
  ...SIGNUP_ITEMS,
  ...Object.keys(SeasonAnswers.shape),
  "items",
  "details",
  "seen",
  "addressWithheld",
  "orderDate",
  "holdsOrder",
  // 049: a waiver setting or a signature.
  "kind",
  "file",
  "fileId",
  "name",
  "childSigns",
  "signatures",
  "answer",
  "typedName",
  "childTypedName",
  // 050: limits, the season's switches and offers.
  "placeLimit",
  "on",
  "afterClose",
  "offerDays",
  "entries",
  "status",
]);

/** 012: `<field>:<reason>` (contracts "Errors"); no count. 011's `notes` is a different field, so the two lists never overlap. */
const CHAT_DETAIL =
  /^(postId|text|quotePostId|eventId|mentions|reportId|note|through|around):([a-z_]+)$/;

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
  // 047: what changed under a sign-up or a details save. Other SM022 details (an event, a post) are ids: not returned.
  if (
    code === "SM022" &&
    (err.detail === "questions" ||
      err.detail === "details" ||
      err.detail === "waivers" ||
      err.detail === "waitlist")
  ) {
    return problem("edit_conflict", m.status, { [err.detail]: "changed" });
  }
  // 050: the field the app marks; a placement or an offer over the limit names it too.
  if (code === "SM064") return problem("division_full", m.status, { divisionId: "full" });
  if (code === "SM068") {
    const base = problem("division_has_waitlist", m.status);
    const n = err.detail !== undefined && /^[0-9]+$/.test(err.detail) ? Number(err.detail) : 0;
    return n >= 1 ? { ...base, error: { ...base.error, waitlistCount: n } } : base;
  }
  // 049: which paper.
  if (code === "SM062" && (WAIVER_KINDS as readonly string[]).includes(err.detail ?? "")) {
    return problem("waiver_not_opened", m.status, { [err.detail as string]: "not_opened" });
  }
  // A move target, a person picked or an invite's team that is gone: the same 410, with the field the app marks.
  if (
    code === "SM023" &&
    (err.detail === "divisionId" ||
      err.detail === "adultId" ||
      err.detail === "teamId" ||
      err.detail === "guardianId")
  ) {
    return problem("gone", m.status, { [err.detail]: "gone" });
  }
  if (code === "SM032") {
    const base = problem("team_has_staff", m.status);
    const n = err.detail !== undefined && /^[0-9]+$/.test(err.detail) ? Number(err.detail) : 0;
    return n >= 1 ? { ...base, error: { ...base.error, staffCount: n } } : base;
  }
  if (code === "SM039") {
    const base = problem("division_has_registrations", m.status);
    const n = err.detail !== undefined && /^[0-9]+$/.test(err.detail) ? Number(err.detail) : 0;
    return n >= 1 ? { ...base, error: { ...base.error, registrationCount: n } } : base;
  }
  if (code === "SM046") {
    const base = problem("team_has_players", m.status);
    const n = err.detail !== undefined && /^[0-9]+$/.test(err.detail) ? Number(err.detail) : 0;
    return n >= 1 ? { ...base, error: { ...base.error, playerCount: n } } : base;
  }
  if (code === "SM047" || code === "SM048") {
    const base = problem(m.code, m.status);
    const n = err.detail !== undefined && /^[1-9][0-9]*$/.test(err.detail) ? Number(err.detail) : 0;
    return n >= 1 ? { ...base, error: { ...base.error, eventCount: n } } : base;
  }
  if (code === "SM029") {
    const base = problem("division_not_empty", m.status);
    const n = err.detail !== undefined && /^[0-9]+$/.test(err.detail) ? Number(err.detail) : 0;
    return n >= 1 ? { ...base, error: { ...base.error, teamCount: n } } : base;
  }
  // No invitable, live, org-scoped role holds staff.manage: an invite with no roleKey has nothing to default to.
  if (code === "SM009" && err.detail === "no_default_role") {
    return problem("validation_failed", m.status, { roleKey: "unavailable" });
  }
  // 025: an invite contact that is not an email (the API's zod check normally answers first).
  if (code === "SM009" && err.detail === "contact") {
    return problem("validation_failed", m.status, { contact: "email_only" });
  }
  if (code === "SM009" && err.detail === "needsDivision") {
    return problem("validation_failed", m.status, { divisionId: "required" });
  }
  // 049: the club has stored as many PDFs as it may.
  if (code === "SM009" && err.detail === "file_room") {
    return problem("validation_failed", m.status, { file: "no_room" });
  }
  // 013: a fee outside $1 to $2,000 (`app.set_season_fee`).
  if (code === "SM009" && err.detail === "amountCents") {
    return problem("validation_failed", m.status, { amountCents: "range" });
  }
  if (code === "SM009" && err.detail === "closeDate") {
    return problem("validation_failed", m.status, { closeDate: "invalid" });
  }
  if (code === "SM009" && err.detail === "already_open") {
    return problem("validation_failed", m.status, { state: "already_open" });
  }
  // 046: the listing commands and the club search name the field.
  if (
    code === "SM009" &&
    (err.detail === "city" ||
      err.detail === "state" ||
      err.detail === "isPublic" ||
      err.detail === "query" ||
      DETAIL_FIELDS.has(err.detail ?? ""))
  ) {
    return problem("validation_failed", m.status, { [err.detail as string]: "invalid" });
  }
  // 011: `<field>:<reason>[:<n>]`, after 010's exact details above (none of them has a colon).
  if (code === "SM009" && err.detail !== undefined) {
    const f = SCHEDULE_DETAIL.exec(err.detail);
    if (f?.[1] !== undefined && f[2] !== undefined) {
      const base = problem("validation_failed", m.status, { [f[1]]: f[2] });
      const n = f[3] !== undefined ? Number(f[3]) : 0;
      return n >= 1 ? { ...base, error: { ...base.error, eventCount: n } } : base;
    }
  }
  if (code === "SM009" && err.detail !== undefined) {
    const f = CHAT_DETAIL.exec(err.detail);
    if (f?.[1] !== undefined && f[2] !== undefined) {
      return problem("validation_failed", m.status, { [f[1]]: f[2] });
    }
  }
  if (code === "SM024") return problem("name_taken", m.status, { name: "taken" });
  return problem(m.code, m.status);
}
