/**
 * Plain-language rendering of activity items (FR-027). Structurally typed so this package
 * does not depend on the API contracts. Date-of-birth values are never rendered, even if
 * an item carries them; contact fields are never rendered.
 */
export type ActivityActorInput =
  | { kind: "adult"; name: string; isMe: boolean }
  | { kind: "system" };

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

/** One line per event, or per changed field for `child.updated`. */
export function activityLines(item: ActivityItemInput, ctx: ActivityContext = {}): string[] {
  const who = actorName(item.actor);
  const subject = item.subject?.name;
  const child = childRef(ctx);
  switch (item.action) {
    case "child.created":
      return [`${who} added ${child}`];
    case "child.updated": {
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
      return [`${who} accepted an invite and is waiting for confirmation`];
    case "invite.declined":
      return [`${who} declined an invite`];
    case "invite.closed_already_guardian":
      return [`${who} opened an invite and was already a guardian`];
    case "invite.confirmed":
      return [
        subject ? `${who} confirmed ${subject} as a guardian` : `${who} confirmed a new guardian`,
      ];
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
    default:
      return [`${who} made a change`];
  }
}

export function activityText(item: ActivityItemInput, ctx: ActivityContext = {}): string {
  return activityLines(item, ctx).join(". ");
}
