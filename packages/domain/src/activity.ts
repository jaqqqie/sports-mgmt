/**
 * Plain-language rendering of activity items (FR-027). Structurally typed so this package
 * does not depend on the API contracts. Date-of-birth values are never rendered, even if
 * an item carries them; contact fields are never rendered.
 */
import { openedLater } from "./activityParts.js";

export type ActivityActorInput =
  | { kind: "adult"; name: string; isMe: boolean }
  | { kind: "system" }
  | { kind: "org"; name: string };

export type ActivityChangeInput = {
  field: string;
  before?: string | null | undefined;
  after?: string | null | undefined;
  changed?: boolean | undefined;
};

export type ActivityItemInput = {
  actor: ActivityActorInput;
  action: string;
  changes?: readonly ActivityChangeInput[] | undefined;
  subject?: { name: string } | null | undefined;
  /** 009: read from the audit payload's `registration` snapshot. */
  registration?:
    | {
        orgName: string;
        seasonName: string;
        divisionName?: string | null | undefined;
        fromDivisionName?: string | null | undefined;
        /** 010: from the audit payload's team names. */
        teamName?: string | null | undefined;
        fromTeamName?: string | null | undefined;
        /** 048: when an emergency page was opened. */
        openedAt?: string | null | undefined;
      }
    | null
    | undefined;
  /** When the server recorded the entry. */
  at?: string | undefined;
};

export type ActivityContext = {
  /** The child's first name (or preferred name) for wording. */
  childName?: string | undefined;
};

/** Plain-language names of the child fields an activity item or notice can name (FR-027). */
export const FIELD_LABELS: Record<string, string> = {
  firstName: "first name",
  lastName: "last name",
  preferredName: "preferred name",
  dateOfBirth: "date of birth",
  relationship: "relationship",
  // 047: a child's details. The item is named, its content never is.
  address: "home address",
  contact_1: "first emergency contact",
  contact_2: "second emergency contact",
  health: "health note",
  doctor: "doctor",
  insurance: "insurance",
  school: "school",
};

const SENSITIVE_FIELDS = new Set(["dateofbirth", "date_of_birth"]);
const HIDDEN_FIELDS = new Set([
  "phone",
  "phone_e164",
  "phonee164",
  "email",
  "contact",
  "contact_value",
  "contactvalue",
  "contact_kind",
  "contactkind",
  "token",
]);

function key(field: string): string {
  return field.toLowerCase();
}

export function possessive(name: string): string {
  return /s$/i.test(name) ? `${name}’` : `${name}’s`;
}

function actorName(actor: ActivityActorInput): string {
  if (actor.kind === "system") return "The app";
  if (actor.kind === "org") return actor.name;
  return actor.isMe ? "You" : actor.name;
}

function childRef(ctx: ActivityContext): string {
  return ctx.childName?.trim() ? ctx.childName.trim() : "the child";
}

function changeLine(who: string, c: ActivityChangeInput, ctx: ActivityContext): string | null {
  const k = key(c.field);
  if (HIDDEN_FIELDS.has(k)) return null;
  const label = FIELD_LABELS[c.field] ?? FIELD_LABELS[k] ?? null;
  if (SENSITIVE_FIELDS.has(k)) {
    return `${who} changed ${possessive(childRef(ctx))} date of birth`;
  }
  if (label === null) return `${who} changed ${possessive(childRef(ctx))} details`;
  const hasBefore = typeof c.before === "string" && c.before !== "";
  const hasAfter = typeof c.after === "string" && c.after !== "";
  if (c.changed === true || (!hasBefore && !hasAfter && c.after === undefined)) {
    return `${who} changed ${possessive(childRef(ctx))} ${label}`;
  }
  if (hasBefore && hasAfter) return `${who} changed ${label} from ${c.before} to ${c.after}`;
  if (hasAfter) return `${who} set ${label} to ${c.after}`;
  if (hasBefore) return `${who} removed ${label} (was ${c.before})`;
  return `${who} cleared ${label}`;
}

function registrationLine(
  item: ActivityItemInput,
  who: string,
  child: string,
  subject: string | undefined,
): string {
  const r = item.registration;
  const season = r?.seasonName ?? "a season";
  const org = r?.orgName ?? "the organization";
  const division = r?.divisionName ?? "a division";
  switch (item.action) {
    case "registration.created":
      return `${who} registered ${child} for ${season} with ${org}`;
    case "registration.withdrawn":
      return `${who} withdrew ${child} from ${season} with ${org}`;
    case "registration.placed":
      return `${who} placed ${child} in ${division} for ${season}`;
    case "registration.moved":
      return r?.fromTeamName
        ? `${who} moved ${child} to ${division} for ${season}. ${child} is no longer on ${r.fromTeamName}`
        : `${who} moved ${child} to ${division} for ${season}`;
    case "registration.team_put_on":
      return `${who} put ${child} on ${r?.teamName ?? "a team"} for ${season}`;
    case "registration.team_moved":
      return `${who} moved ${child} from ${r?.fromTeamName ?? "a team"} to ${r?.teamName ?? "a team"} for ${season}`;
    case "registration.team_taken_off":
      return `${who} took ${child} off ${r?.teamName ?? "a team"} for ${season}`;
    case "registration.emergency_sent":
      return `${who} downloaded ${possessive(child)} emergency details for ${season}`;
    case "registration.emergency_opened":
      return `${who} opened ${possessive(child)} emergency details for ${season}${openedLater(r?.openedAt, item.at)}`;
    case "registration.private_opened":
      return `${who} opened ${possessive(child)} private details for ${season}`;
    case "registration.waivers_signed":
      return `${who} completed the waivers for ${child} for ${season}`;
    case "registration.waiver_opened":
      return `${who} opened a signed waiver of ${possessive(child)} for ${season}`;
    case "registration.address_hidden":
      return `${who} hid ${possessive(child)} address from ${subject ?? "a guardian"} under a court order`;
    case "registration.address_shown":
      return `${who} stopped hiding ${possessive(child)} address from ${subject ?? "a guardian"}`;
    case "registration.waitlist_joined":
      return `${who} put ${child} on the waitlist for ${season} with ${org}`;
    case "registration.waitlist_left":
      return `${who} took ${child} off the waitlist for ${season}`;
    case "registration.waitlist_offered":
      return `${who} offered ${child} a place for ${season}`;
    case "registration.waitlist_offer_taken_back":
      return `${who} took back the place offered to ${child} for ${season}`;
    case "registration.waitlist_removed":
      return `${who} removed ${child} from the waitlist for ${season}`;
    default:
      return `${who} removed ${possessive(child)} registration for ${season}`;
  }
}

/** One line per event, or per changed field for `child.updated` and `child.details_changed`. */
export function activityLines(item: ActivityItemInput, ctx: ActivityContext = {}): string[] {
  const who = actorName(item.actor);
  const subject = item.subject?.name;
  const child = childRef(ctx);
  switch (item.action) {
    case "child.created":
      return [`${who} added ${child}`];
    case "child.updated":
    case "child.details_changed": {
      const lines = (item.changes ?? [])
        .map((c) => changeLine(who, c, ctx))
        .filter((l): l is string => l !== null);
      return lines.length > 0 ? lines : [`${who} updated ${possessive(child)} details`];
    }
    case "invite.created":
      return [subject ? `${who} invited ${subject} to be a guardian` : `${who} invited a guardian`];
    case "invite.link_reissued":
      return [`${who} shared an invite link again`];
    case "invite.revoked":
      return [
        subject ? `${who} cancelled the invite for ${subject}` : `${who} cancelled an invite`,
      ];
    case "invite.accepted":
      return [`${who} accepted an invite`];
    case "invite.declined":
      return [`${who} declined an invite`];
    case "invite.closed_already_guardian":
      return [`${who} opened an invite and was already a guardian`];
    case "invite.confirmed":
      return [subject ? `${subject} joined as a guardian` : "A new guardian joined"];
    case "invite.rejected":
      return [subject ? `${who} declined to add ${subject}` : `${who} declined to add a guardian`];
    case "guardian.removed":
      return [subject ? `${who} removed ${subject} as a guardian` : `${who} removed a guardian`];
    case "guardian.left":
      return [`${who} stopped being a guardian`];
    case "guardian.managing_handed_off":
      return [
        subject
          ? `${who} made ${subject} the managing guardian`
          : `${who} handed off the managing role`,
      ];
    case "registration.created":
    case "registration.withdrawn":
    case "registration.placed":
    case "registration.moved":
    case "registration.removed":
    case "registration.team_put_on":
    case "registration.team_moved":
    case "registration.team_taken_off":
    case "registration.private_opened":
    case "registration.address_hidden":
    case "registration.address_shown":
    case "registration.emergency_sent":
    case "registration.emergency_opened":
    case "registration.waivers_signed":
    case "registration.waiver_opened":
    case "registration.waitlist_joined":
    case "registration.waitlist_left":
    case "registration.waitlist_offered":
    case "registration.waitlist_offer_taken_back":
    case "registration.waitlist_removed":
      return [registrationLine(item, who, child, subject)];
    default:
      return [`${who} made a change`];
  }
}

export function activityText(item: ActivityItemInput, ctx: ActivityContext = {}): string {
  return activityLines(item, ctx).join(". ");
}
