/**
 * Plain-language rendering of org activity items (002 FR-022). Structurally typed so this package
 * does not depend on the API contracts. Contact values, tokens and secrets are never rendered, even
 * if an item carries extra fields: only the actor, subject name, renames and the MFA method are read.
 */
export type OrgActivityActorInput =
  | { kind: "adult"; name: string; isMe: boolean }
  | { kind: "operator" }
  | { kind: "system" };

export type OrgActivityChangeInput = {
  field: string;
  before?: string | null | undefined;
  after?: string | null | undefined;
};

export type OrgActivityItemInput = {
  actor: OrgActivityActorInput;
  action: string;
  subject?: { name: string } | null | undefined;
  changes?: readonly OrgActivityChangeInput[] | undefined;
  method?: string | null | undefined;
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
    default:
      return `${actor} made a change`;
  }
}
