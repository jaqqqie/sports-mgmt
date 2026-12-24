import { possessive } from "./activity.js";
import {
  listingChanged,
  methodPhrase,
  OPERATOR_NAME,
  openedLater,
  renamed,
  str,
  who,
} from "./activityParts.js";
import { formatMoney } from "./fees.js";
import { scheduleActivitySentence } from "./schedule.js";
import {
  type DivisionBasis,
  formatShortDate,
  rangeLabel,
  SPORT_LABELS,
  type Sport,
} from "./season.js";
import { type StaffPositionKey, withArticle } from "./staff.js";

export { OPERATOR_NAME };

/**
 * Plain-language rendering of org activity items (002 FR-022). Structurally typed so this package
 * does not depend on the API contracts. Contact values, tokens and secrets are never rendered, even
 * if an item carries extra fields: only the actor, subject name, renames and the MFA method are read.
 */
export type OrgActivityActorInput =
  | { kind: "adult"; name: string; isMe: boolean }
  | { kind: "operator" }
  | { kind: "system" }
  | { kind: "elsewhere" };

export type OrgActivityChangeValue =
  | string
  | number
  | { basis: DivisionBasis; from: number; to: number }
  | null;

export type OrgActivityChangeInput = {
  field: string;
  before?: OrgActivityChangeValue | undefined;
  after?: OrgActivityChangeValue | undefined;
};

export type OrgActivityStaffInput = {
  role: { key: string; label: string };
  position: { key: StaffPositionKey; label: string } | null;
  swappedWith: { name: string; position: { key: StaffPositionKey; label: string } } | null;
  /** `roleKey` (007) says which of `roles` a team belongs to; absent (006 entries) means the single role. */
  teams: readonly { name: string; roleKey?: string | undefined }[];
  /** 007: the roles a `staff.removed` entry ended, in role order. Absent or empty: the 006 single `role`. */
  roles?: readonly { key: string; label: string; scope: "org" | "team" }[] | undefined;
  noTeam: boolean;
  isAdminRole: boolean;
  /** The role has positions (head and assistant labels): read from role data, never from its name. */
  hasPositions: boolean;
  /** From role data: an org-scoped role is held for the whole organization and never names a team. */
  scope: "org" | "team";
};

export type OrgActivityItemInput = {
  actor: OrgActivityActorInput;
  action: string;
  /** When the server recorded the entry. */
  at?: string | undefined;
  subject?: { name: string } | null | undefined;
  changes?: readonly OrgActivityChangeInput[] | undefined;
  method?: string | null | undefined;
  season?: { name: string } | null | undefined;
  division?: { name: string } | null | undefined;
  team?: { name: string } | null | undefined;
  /** Staff events and invites of a non-admin role (006); `null`/absent reads as the admin role. */
  staff?: OrgActivityStaffInput | null | undefined;
  /** 011: a `team_event.*` action's snapshot. */
  schedule?:
    | {
        teamName: string;
        eventKind: "game" | "practice";
        eventCount: number;
        eventDate: string;
        reason: string | null;
        reasonText: string | null;
      }
    | null
    | undefined;
  /** 009: names from the audit payload snapshot; dates are YYYY-MM-DD. */
  registration?:
    | {
        childName?: string | null | undefined;
        divisionName?: string | null | undefined;
        fromDivisionName?: string | null | undefined;
        closeDate?: string | null | undefined;
        /** 010 */
        teamName?: string | null | undefined;
        fromTeamName?: string | null | undefined;
        /** 048: when an emergency page was opened. */
        openedAt?: string | null | undefined;
      }
    | null
    | undefined;
  /** 013: a `fee.*` action's snapshot (names from the audit payload). */
  fee?:
    | {
        childName: string | null;
        amountCents: number | null;
        fromAmountCents: number | null;
        method: "cash" | "cheque" | null;
      }
    | null
    | undefined;
  copied?:
    | { fromName: string; divisionCount: number; teamCount?: number | undefined }
    | null
    | undefined;
};

export type OrgActivityContext = {
  /** The org's current name, for wording. */
  orgName?: string | undefined;
};

function orgRef(ctx: OrgActivityContext): string {
  return ctx.orgName?.trim() ? ctx.orgName.trim() : "the organization";
}

/** Subject name for the third person; the subject being "You" is up to the caller (we only get a name). */
function person(item: OrgActivityItemInput, fallback: string): string {
  const name = item.subject?.name;
  return name ? name : fallback;
}

const SEASON_FIELD_LABELS: Record<string, string> = {
  sport: "sport",
  startDate: "start date",
  endDate: "end date",
  ageAsOf: "“as of” date",
};

function listAnd(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

function isRange(v: OrgActivityChangeValue | undefined): v is {
  basis: DivisionBasis;
  from: number;
  to: number;
} {
  return typeof v === "object" && v !== null;
}

function plural(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

function seasonValue(field: string, v: OrgActivityChangeValue | undefined): string {
  if (typeof v !== "string") return "none";
  if (field === "sport") return SPORT_LABELS[v as Sport] ?? v;
  if (field === "startDate" || field === "endDate" || field === "ageAsOf")
    return formatShortDate(v);
  return v;
}

function seasonUpdated(actor: string, item: OrgActivityItemInput): string {
  const name = item.season?.name;
  const changes = item.changes ?? [];
  const only = changes.length === 1 ? changes[0] : undefined;
  if (only?.field === "name" && typeof only.after === "string") {
    return typeof only.before === "string"
      ? `${actor} renamed ${only.before} to ${only.after}`
      : `${actor} renamed a season to ${only.after}`;
  }
  const possessive = name ? `${name}'s` : "a season's";
  if (only) {
    const label = SEASON_FIELD_LABELS[only.field] ?? only.field;
    return `${actor} changed ${possessive} ${label} from ${seasonValue(only.field, only.before)} to ${seasonValue(only.field, only.after)}`;
  }
  if (changes.length === 0) return `${actor} changed ${name ?? "a season"}`;
  const labels = changes.map((c) =>
    c.field === "name" ? "name" : (SEASON_FIELD_LABELS[c.field] ?? c.field),
  );
  return `${actor} changed ${possessive} ${listAnd(labels)}`;
}

function weightPhrase(
  before: OrgActivityChangeValue | undefined,
  after: OrgActivityChangeValue | undefined,
) {
  const b = typeof before === "number" ? before : null;
  const a = typeof after === "number" ? after : null;
  if (b !== null && a !== null) return `from ${b} to ${a} lb`;
  if (b === null && a !== null) return `from no limit to ${a} lb`;
  if (b !== null) return `from ${b} lb to no limit`;
  return "";
}

function divisionUpdated(actor: string, item: OrgActivityItemInput): string {
  const where = item.season?.name ? ` (${item.season.name})` : "";
  const name = item.division?.name;
  const changes = item.changes ?? [];
  const only = changes.length === 1 ? changes[0] : undefined;
  if (only?.field === "name" && typeof only.after === "string") {
    return typeof only.before === "string"
      ? `${actor} renamed ${only.before} to ${only.after}${where}`
      : `${actor} renamed a division to ${only.after}${where}`;
  }
  const possessive = name ? `${name}'s` : "a division's";
  const label = (c: OrgActivityChangeInput): string => {
    if (c.field === "weightLimitLb") return "weight limit";
    if (c.field === "placeLimit") return "places";
    if (c.field === "range") {
      const r = isRange(c.after) ? c.after : isRange(c.before) ? c.before : null;
      return r ? (r.basis === "grade" ? "grades" : "ages") : "range";
    }
    return c.field;
  };
  if (only?.field === "weightLimitLb") {
    return `${actor} changed ${possessive} weight limit ${weightPhrase(only.before, only.after)}${where}`;
  }
  if (only?.field === "placeLimit") {
    const places = (v: unknown) => (typeof v === "number" ? String(v) : "no limit");
    return `${actor} changed ${possessive} places from ${places(only.before)} to ${places(only.after)}${where}`;
  }
  if (only?.field === "range" && isRange(only.before) && isRange(only.after)) {
    const from = rangeLabel(only.before.basis, only.before.from, only.before.to);
    const to = rangeLabel(only.after.basis, only.after.from, only.after.to);
    return `${actor} changed ${possessive} ${label(only)} from ${from} to ${to}${where}`;
  }
  if (changes.length === 0) return `${actor} changed ${name ?? "a division"}${where}`;
  return `${actor} changed ${possessive} ${listAnd(changes.map(label))}${where}`;
}

function seasonWhere(item: OrgActivityItemInput): string {
  return item.season?.name ? ` (${item.season.name})` : "";
}

function teamUpdated(actor: string, item: OrgActivityItemInput, where: string): string {
  const team = item.team?.name ?? "a team";
  const changes = item.changes ?? [];
  const name = changes.find((c) => c.field === "name");
  const division = changes.find((c) => c.field === "division");
  const newName = str(name?.after);
  const oldName = str(name?.before) ?? team;
  const from = str(division?.before);
  const to = str(division?.after);
  const move =
    to !== null ? ` from ${from ?? "a division"} to ${to}` : from !== null ? ` from ${from}` : "";
  if (newName !== null && division) {
    return `${actor} renamed ${oldName} to ${newName} and moved it${move}${where}`;
  }
  if (newName !== null) return `${actor} renamed ${oldName} to ${newName}${where}`;
  if (division) return `${actor} moved ${team}${move}${where}`;
  return `${actor} changed ${team}${where}`;
}

/** The staff part when the item is about a non-admin role; else null (002's sentences apply). */
function teamRole(item: OrgActivityItemInput): OrgActivityStaffInput | null {
  return item.staff && !item.staff.isAdminRole ? item.staff : null;
}

/** "admin" for 002's invites; otherwise the role's noun ("coach"). */
function roleNoun(item: OrgActivityItemInput): string {
  const st = teamRole(item);
  return st ? st.role.label.toLowerCase() : "admin";
}

/** `positionLabel.toLowerCase()`, or the role label when the role has no positions. */
function positionOf(st: OrgActivityStaffInput): string {
  return (st.position?.label ?? st.role.label).toLowerCase();
}

/** "head coach of 3rd–4th White (Fall 2027)"; an org-scoped role has no place: just "registrar". */
function placeIn(item: OrgActivityItemInput, st: OrgActivityStaffInput): string {
  if (st.scope === "org") return positionOf(st);
  return `${positionOf(st)} of ${item.team?.name ?? "a team"}${seasonWhere(item)}`;
}

/** "A, and B" / "A, B, and C": the roles a person was removed from (a part may itself hold "and"). */
function joinRoles(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
}

/** `staff.removed` with `roles[]` (007); each team belongs to its own role. */
function rolesRemoved(
  actor: string,
  target: string,
  st: OrgActivityStaffInput,
  roles: NonNullable<OrgActivityStaffInput["roles"]>,
): string {
  const only = roles.length === 1;
  // One role: exactly 006's line (a team role with no teams is bare).
  const first = roles[0];
  if (first && only && first.scope === "team" && st.teams.length === 0) {
    return `${actor} removed ${target} from staff`;
  }
  const parts = roles.map((r) => {
    const word = r.label.toLowerCase();
    if (r.scope === "org") return word;
    const teams = st.teams.filter((t) => only || t.roleKey === r.key);
    return teams.length === 0 ? word : `${word} of ${listAnd(teams.map((t) => t.name))}`;
  });
  return `${actor} removed ${target} from staff (was ${joinRoles(parts)})`;
}

/** Staff sentences (006); `null` when this action isn't one of them. */
function staffSentence(
  actor: string,
  item: OrgActivityItemInput,
  st: OrgActivityStaffInput,
): string | null {
  const name = item.subject?.name;
  const target = name ?? "someone";
  switch (item.action) {
    case "admin_invite.created":
      return `${actor} invited ${target} to be ${placeIn(item, st)}`;
    case "admin_invite.accepted":
      return `${actor} accepted the invite to be ${placeIn(item, st)}`;
    case "admin_invite.confirmed":
      if (st.scope === "org") return `${name ?? "Someone"} joined as ${placeIn(item, st)}`;
      return st.noTeam
        ? `${name ?? "Someone"} joined as ${withArticle(st.role.label.toLowerCase())}`
        : `${name ?? "Someone"} joined as ${placeIn(item, st)}`;
    case "admin_invite.rejected":
      return `${actor} declined to add ${target} as ${placeIn(item, st)}`;
    case "admin_invite.closed_already_on_team":
      return `${actor} opened ${withArticle(roleNoun(item))} invite for ${item.team?.name ?? "a team"} and was already on the team`;
    case "staff.assigned":
      return `${actor} added ${target} as ${placeIn(item, st)}`;
    case "staff.position_changed": {
      const tail = st.swappedWith
        ? `; ${st.swappedWith.name} is now ${withArticle(st.swappedWith.position.label.toLowerCase())}`
        : "";
      return `${actor} made ${target} ${placeIn(item, st)}${tail}`;
    }
    case "staff.unassigned":
      return `${actor} removed ${target} from ${item.team?.name ?? "a team"}${seasonWhere(item)}`;
    case "staff.stepped_down":
      return `${actor} stepped down from ${item.team?.name ?? "a team"}${seasonWhere(item)}`;
    case "admin_invite.closed_already_admin":
      // A non-admin org-wide role (registrar, treasurer); everything else keeps 002's admin sentence.
      return st.scope === "org"
        ? `${actor} opened ${withArticle(roleNoun(item))} invite and was already ${withArticle(roleNoun(item))}`
        : null;
    case "staff.role_removed": {
      const role = st.role.label.toLowerCase();
      if (st.scope === "org" || st.teams.length === 0) {
        return `${actor} removed ${target} as ${role}`;
      }
      return `${actor} removed ${target} as ${role} (was ${role} of ${listAnd(st.teams.map((t) => t.name))})`;
    }
    case "staff.removed": {
      if (st.roles && st.roles.length > 0) return rolesRemoved(actor, target, st, st.roles);
      if (st.scope === "org") {
        return `${actor} removed ${target} from staff (was ${st.role.label.toLowerCase()})`;
      }
      if (st.teams.length === 0) return `${actor} removed ${target} from staff`;
      // The role's own word: "(was coach of A and B)", "(was team manager of A)".
      return `${actor} removed ${target} from staff (was ${st.role.label.toLowerCase()} of ${listAnd(st.teams.map((t) => t.name))})`;
    }
    default:
      return null;
  }
}

/** One sentence per event. The subject of MFA events is the adult the event concerns. */
export function orgActivitySentence(
  item: OrgActivityItemInput,
  ctx: OrgActivityContext = {},
): string {
  const actor = who(item.actor);
  const org = orgRef(ctx);
  const st = item.staff ?? null;
  if (st && (!st.isAdminRole || item.action.startsWith("staff."))) {
    const text = staffSentence(actor, item, st);
    if (text !== null) return text;
  }
  const noun = roleNoun(item);
  switch (item.action) {
    case "league.created":
      return `${actor} created the league`;
    case "league.renamed":
      return renamed("league", actor, item.changes);
    case "org.created":
      return `${actor} created ${org}`;
    case "org.renamed":
      return renamed("organization", actor, item.changes);
    case "org.sent_again":
      return `${actor} sent ${org} again for our check`;
    case "org.approved":
      return `${actor} approved ${org}`;
    case "org.declined":
      return `${actor} declined ${org}`;
    case "org.listing_changed":
      return listingChanged(org, actor, item.changes);
    case "org.league_changed": {
      const c = (item.changes ?? []).find((x) => x.field === "league");
      const before = str(c?.before);
      const after = str(c?.after);
      if (before !== null && after !== null)
        return `${actor} moved ${org} from ${before} to ${after}`;
      if (after !== null) return `${actor} added ${org} to ${after}`;
      if (before !== null) return `${actor} took ${org} out of ${before}`;
      return `${actor} changed the league of ${org}`;
    }
    case "admin_invite.created":
      return item.subject
        ? `${actor} invited ${item.subject.name} to be an admin`
        : `${actor} invited an admin`;
    case "admin_invite.link_reissued":
      return `${actor} shared ${withArticle(noun)} invite link again`;
    case "admin_invite.revoked":
      return item.subject
        ? `${actor} cancelled the ${noun} invite for ${item.subject.name}`
        : `${actor} cancelled ${withArticle(noun)} invite`;
    case "admin_invite.declined":
      return `${actor} declined ${withArticle(noun)} invite`;
    case "admin_invite.closed_already_on_team":
      return `${actor} opened ${withArticle(noun)} invite and was already on the team`;
    case "admin_invite.accepted":
      return `${actor} accepted an admin invite`;
    case "admin_invite.accepted_direct":
      return `${actor} joined as an admin`;
    case "admin_invite.closed_already_admin":
      return `${actor} opened an admin invite and was already an admin`;
    case "admin_invite.confirmed":
      return item.subject ? `${item.subject.name} joined as an admin` : "A new admin joined";
    case "admin_invite.rejected":
      return item.subject
        ? `${actor} declined to add ${item.subject.name} as an admin`
        : `${actor} declined to add an admin`;
    case "admin.removed":
      return item.subject
        ? `${actor} removed ${item.subject.name} as an admin`
        : `${actor} removed an admin`;
    case "admin.left":
      return `${actor} stopped being an admin`;
    case "admin.restored":
      return item.subject
        ? `${actor} restored ${item.subject.name} as an admin`
        : `${actor} restored an admin`;
    case "admin.mfa_enrolled":
      return `${actor} set up a second sign-in step${methodPhrase(item.method)}`;
    case "admin.mfa_reset":
      return item.actor.kind === "adult" && item.actor.isMe
        ? `You reset the second sign-in step for ${person(item, "an admin")}`
        : item.subject
          ? `${actor} reset the second sign-in step for ${item.subject.name}`
          : `${actor} reset an admin’s second sign-in step`;
    case "admin.mfa_locked_out":
      return `${actor} was locked out of Admin for a few minutes after too many wrong tries`;
    case "season.created": {
      const name = item.season?.name ?? "a season";
      const teamCount = item.copied?.teamCount ?? 0;
      const copied = item.copied
        ? ` (copied ${plural(item.copied.divisionCount, "division")}${
            teamCount > 0 ? ` and ${plural(teamCount, "team")}` : ""
          } from ${item.copied.fromName})`
        : "";
      return `${actor} created ${name}${copied}`;
    }
    case "season.updated":
      return seasonUpdated(actor, item);
    case "season.archived":
      return `${actor} archived ${item.season?.name ?? "a season"}`;
    case "season.restored":
      return `${actor} restored ${item.season?.name ?? "a season"}`;
    case "season.deleted":
      return `${actor} deleted ${item.season?.name ?? "a season"}`;
    case "division.added":
      return `${actor} added ${item.division?.name ?? "a division"} to ${item.season?.name ?? "a season"}`;
    case "division.updated":
      return divisionUpdated(actor, item);
    case "division.removed":
      return `${actor} removed ${item.division?.name ?? "a division"} from ${item.season?.name ?? "a season"}`;
    case "team.added":
      return `${actor} added ${item.team?.name ?? "a team"} to ${item.division?.name ?? "a division"}${seasonWhere(item)}`;
    case "team.updated":
      return teamUpdated(actor, item, seasonWhere(item));
    case "team.archived":
      return `${actor} archived ${item.team?.name ?? "a team"}${seasonWhere(item)}`;
    case "team.restored":
      return `${actor} restored ${item.team?.name ?? "a team"}${seasonWhere(item)}`;
    case "team.deleted":
      return `${actor} deleted ${item.team?.name ?? "a team"}${seasonWhere(item)}`;
    case "registration_window.opened": {
      const date = item.registration?.closeDate;
      return `${actor} opened registration for ${item.season?.name ?? "a season"}${date ? `, closing ${formatShortDate(date)}` : ""}`;
    }
    case "registration_window.closed":
      return `${actor} closed registration for ${item.season?.name ?? "a season"}`;
    case "registration_window.close_date_changed": {
      const date = item.registration?.closeDate;
      const season = item.season?.name ?? "a season";
      return date
        ? `${actor} changed the registration close date for ${season} to ${formatShortDate(date)}`
        : `${actor} removed the registration close date for ${season}`;
    }
    case "registration.created": {
      const child = item.registration?.childName ?? "a child";
      const division = item.registration?.divisionName;
      return division
        ? `${actor} registered ${child} in ${division}`
        : `${actor} registered ${child} for ${item.season?.name ?? "a season"}, needing a division`;
    }
    case "registration.withdrawn":
      return `${actor} withdrew ${item.registration?.childName ?? "a child"} from ${item.season?.name ?? "a season"}`;
    case "registration.placed":
      return `${actor} placed ${item.registration?.childName ?? "a child"} in ${item.registration?.divisionName ?? "a division"}`;
    case "registration.moved":
      return `${actor} moved ${item.registration?.childName ?? "a child"} from ${item.registration?.fromDivisionName ?? "a division"} to ${item.registration?.divisionName ?? "a division"}`;
    case "registration.removed":
      return `${actor} removed ${possessive(item.registration?.childName ?? "a child")} registration for ${item.season?.name ?? "a season"}`;
    case "registration.team_put_on":
      return `${actor} put ${item.registration?.childName ?? "a child"} on ${item.registration?.teamName ?? "a team"}`;
    case "registration.team_moved":
      return `${actor} moved ${item.registration?.childName ?? "a child"} from ${item.registration?.fromTeamName ?? "a team"} to ${item.registration?.teamName ?? "a team"}`;
    case "registration.team_taken_off":
      return `${actor} took ${item.registration?.childName ?? "a child"} off ${item.registration?.teamName ?? "a team"}`;
    case "season.questions_changed":
      return `${actor} changed the sign-up questions for ${item.season?.name ?? "a season"}`;
    case "registration.emergency_sent":
      return `${actor} downloaded ${possessive(item.registration?.childName ?? "a child")} emergency details`;
    case "registration.emergency_opened":
      return `${actor} opened ${possessive(item.registration?.childName ?? "a child")} emergency details${openedLater(item.registration?.openedAt, item.at)}`;
    case "registration.private_opened":
      return `${actor} opened ${possessive(item.registration?.childName ?? "a child")} private details`;
    case "registration.waitlist_joined":
      return `${actor} put ${item.registration?.childName ?? "a child"} on the waitlist for ${item.registration?.divisionName ?? "a division"}`;
    case "registration.waitlist_left":
      return `${actor} took ${item.registration?.childName ?? "a child"} off the waitlist`;
    case "registration.waitlist_offered":
      return `${actor} offered ${item.registration?.childName ?? "a child"} a place in ${item.registration?.divisionName ?? "a division"}`;
    case "registration.waitlist_offer_taken_back":
      return `${actor} took back the place offered to ${item.registration?.childName ?? "a child"}`;
    case "registration.waitlist_removed":
      return `${actor} removed ${item.registration?.childName ?? "a child"} from the waitlist`;
    case "season.waitlist_changed":
      return `${actor} changed the waitlist settings for ${item.season?.name ?? "a season"}`;
    case "season.waivers_changed":
      return `${actor} changed the waivers for ${item.season?.name ?? "a season"}`;
    case "registration.waivers_signed":
      return `${actor} completed the waivers for ${item.registration?.childName ?? "a child"}`;
    case "registration.waiver_opened":
      return `${actor} opened a signed waiver of ${possessive(item.registration?.childName ?? "a child")}`;
    case "registration.address_hidden":
      return `${actor} hid ${possessive(item.registration?.childName ?? "a child")} address from ${item.subject?.name ?? "a guardian"}`;
    case "registration.address_shown":
      return `${actor} stopped hiding ${possessive(item.registration?.childName ?? "a child")} address from ${item.subject?.name ?? "a guardian"}`;
    case "team_event.added":
    case "team_event.changed":
    case "team_event.cancelled":
    case "team_event.deleted": {
      const text = item.schedule
        ? scheduleActivitySentence(actor, item.action, item.schedule)
        : null;
      return text ?? `${actor} made a change`;
    }
    case "fee.amount_changed": {
      const fee = `the ${item.season?.name ?? "season"} fee`;
      const to = item.fee?.amountCents ?? null;
      const from = item.fee?.fromAmountCents ?? null;
      if (to === null) return `${actor} removed ${fee}`;
      return from === null
        ? `${actor} set ${fee} to ${formatMoney(to)}`
        : `${actor} changed ${fee} from ${formatMoney(from)} to ${formatMoney(to)}`;
    }
    case "fee.stripe_connected":
      return `${actor} connected ${org} to Stripe`;
    case "fee.marked_paid": {
      const method = item.fee?.method ? ` (${item.fee.method})` : "";
      return `${actor} marked ${childFee(item)} paid${method}`;
    }
    case "fee.mark_undone":
      return `${actor} undid the paid mark on ${childFee(item)}`;
    case "fee.card_paid": {
      const amount = item.fee?.amountCents;
      return `Card payment${amount == null ? "" : ` of ${formatMoney(amount)}`} for ${childFee(item)}`;
    }
    case "fee.card_refunded": {
      const amount = item.fee?.amountCents;
      return `Refund${amount == null ? "" : ` of ${formatMoney(amount)}`} on ${childFee(item)}`;
    }
    default:
      return `${actor} made a change`;
  }
}

/** "Leo Ortega's Fall 2027 fee". */
function childFee(item: OrgActivityItemInput): string {
  return `${item.fee?.childName ?? "a child"}'s ${item.season?.name ?? "season"} fee`;
}
