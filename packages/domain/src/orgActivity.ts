import {
  type DivisionBasis,
  formatShortDate,
  rangeLabel,
  SPORT_LABELS,
  type Sport,
} from "./season.js";

/**
 * Plain-language rendering of org activity items (002 FR-022). Structurally typed so this package
 * does not depend on the API contracts. Contact values, tokens and secrets are never rendered, even
 * if an item carries extra fields: only the actor, subject name, renames and the MFA method are read.
 */
export type OrgActivityActorInput =
  | { kind: "adult"; name: string; isMe: boolean }
  | { kind: "operator" }
  | { kind: "system" };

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

export type OrgActivityItemInput = {
  actor: OrgActivityActorInput;
  action: string;
  subject?: { name: string } | null | undefined;
  changes?: readonly OrgActivityChangeInput[] | undefined;
  method?: string | null | undefined;
  season?: { name: string } | null | undefined;
  division?: { name: string } | null | undefined;
  team?: { name: string } | null | undefined;
  copied?:
    | { fromName: string; divisionCount: number; teamCount?: number | undefined }
    | null
    | undefined;
};

export type OrgActivityContext = {
  /** The org's current name, for wording. */
  orgName?: string | undefined;
};

/** What the operator is called wherever a person is shown (FR-015). */
export const OPERATOR_NAME = "The Sports app team";

function who(actor: OrgActivityActorInput): string {
  switch (actor.kind) {
    case "system":
      return "The app";
    case "operator":
      return OPERATOR_NAME;
    case "adult":
      return actor.isMe ? "You" : actor.name;
  }
}

function orgRef(ctx: OrgActivityContext): string {
  return ctx.orgName?.trim() ? ctx.orgName.trim() : "the organization";
}

function renamed(
  noun: string,
  actor: string,
  changes: readonly OrgActivityChangeInput[] | undefined,
): string {
  const c = (changes ?? []).find((x) => x.field === "name");
  const before = typeof c?.before === "string" && c.before !== "" ? c.before : null;
  const after = typeof c?.after === "string" && c.after !== "" ? c.after : null;
  if (before !== null && after !== null) {
    return `${actor} renamed the ${noun} from ${before} to ${after}`;
  }
  if (after !== null) return `${actor} renamed the ${noun} to ${after}`;
  return `${actor} renamed the ${noun}`;
}

function methodPhrase(method: string | null | undefined): string {
  switch (method) {
    case "passkey":
      return " with a passkey";
    case "totp":
      return " with an authenticator app";
    default:
      return "";
  }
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
    if (c.field === "range") {
      const r = isRange(c.after) ? c.after : isRange(c.before) ? c.before : null;
      return r ? (r.basis === "grade" ? "grades" : "ages") : "range";
    }
    return c.field;
  };
  if (only?.field === "weightLimitLb") {
    return `${actor} changed ${possessive} weight limit ${weightPhrase(only.before, only.after)}${where}`;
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

function str(v: OrgActivityChangeValue | undefined): string | null {
  return typeof v === "string" && v !== "" ? v : null;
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

/** One sentence per event. The subject of MFA events is the adult the event concerns. */
export function orgActivitySentence(
  item: OrgActivityItemInput,
  ctx: OrgActivityContext = {},
): string {
  const actor = who(item.actor);
  const org = orgRef(ctx);
  switch (item.action) {
    case "league.created":
      return `${actor} created the league`;
    case "league.renamed":
      return renamed("league", actor, item.changes);
    case "org.created":
      return `${actor} created ${org}`;
    case "org.renamed":
      return renamed("organization", actor, item.changes);
    case "admin_invite.created":
      return item.subject
        ? `${actor} invited ${item.subject.name} to be an admin`
        : `${actor} invited an admin`;
    case "admin_invite.link_reissued":
      return `${actor} shared an admin invite link again`;
    case "admin_invite.revoked":
      return item.subject
        ? `${actor} cancelled the admin invite for ${item.subject.name}`
        : `${actor} cancelled an admin invite`;
    case "admin_invite.declined":
      return `${actor} declined an admin invite`;
    case "admin_invite.accepted":
      return `${actor} accepted an admin invite and is waiting for confirmation`;
    case "admin_invite.accepted_direct":
      return `${actor} joined as an admin`;
    case "admin_invite.closed_already_admin":
      return `${actor} opened an admin invite and was already an admin`;
    case "admin_invite.confirmed":
      return item.subject
        ? `${actor} confirmed ${item.subject.name} as an admin`
        : `${actor} confirmed a new admin`;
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
    default:
      return `${actor} made a change`;
  }
}
