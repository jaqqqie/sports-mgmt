import { listingChanged, methodPhrase, renamed, str, who } from "./activityParts.js";
import type { OrgActivityActorInput, OrgActivityChangeInput } from "./orgActivity.js";
import { withArticle } from "./staff.js";

/**
 * Plain-language rendering of league activity items (008b FR-012, data-model §4). Structurally typed
 * like `orgActivitySentence`. Only the actor, subject name, role label, org name, league names and
 * the MFA method are read: never a contact, token or id, even if an item carries extra fields.
 */
export type LeagueActivityItemInput = {
  actor: OrgActivityActorInput;
  action: string;
  subject?: { name: string } | null | undefined;
  /** org.created / org.league_changed: the org's name from the entry. */
  org?: { name: string } | null | undefined;
  changes?: readonly OrgActivityChangeInput[] | undefined;
  method?: string | null | undefined;
  /** league_invite.*: the role snapshot's label. */
  role?: { label: string } | null | undefined;
};

export type LeagueActivityContext = {
  /** The league's current name, for wording. */
  leagueName?: string | undefined;
};

export function leagueActivitySentence(
  item: LeagueActivityItemInput,
  ctx: LeagueActivityContext = {},
): string {
  const actor = who(item.actor);
  const roleLabel = item.role?.label.toLowerCase() ?? null;
  const org = item.org?.name ?? "an organization";
  switch (item.action) {
    case "league_invite.created":
      if (roleLabel === null) {
        return item.subject ? `${actor} invited ${item.subject.name}` : `${actor} sent an invite`;
      }
      return item.subject
        ? `${actor} invited ${item.subject.name} to be ${withArticle(roleLabel)}`
        : `${actor} invited ${withArticle(roleLabel)}`;
    case "league_invite.accepted":
      return roleLabel === null
        ? `${actor} joined the league’s admins`
        : `${actor} joined as ${withArticle(roleLabel)}`;
    case "league_invite.declined":
      return roleLabel === null
        ? `${actor} declined an invite`
        : `${actor} declined ${withArticle(roleLabel)} invite`;
    case "league_invite.revoked":
      if (roleLabel === null) {
        return item.subject
          ? `${actor} cancelled the invite for ${item.subject.name}`
          : `${actor} cancelled an invite`;
      }
      return item.subject
        ? `${actor} cancelled the ${roleLabel} invite for ${item.subject.name}`
        : `${actor} cancelled ${withArticle(roleLabel)} invite`;
    case "admin.mfa_enrolled":
      return `${actor} set up a second sign-in step${methodPhrase(item.method)}`;
    case "admin.mfa_locked_out":
      return `${actor} was locked out of Admin for a few minutes after too many wrong tries`;
    case "admin.mfa_reset":
      return item.subject
        ? `${actor} reset the second sign-in step for ${item.subject.name}`
        : `${actor} reset an admin’s second sign-in step`;
    case "league.created":
      return `${actor} created the league`;
    case "league.renamed":
      return renamed("league", actor, item.changes);
    case "league.sent_again":
      return `${actor} sent the league again for our check`;
    case "league.approved":
      return `${actor} approved the league`;
    case "league.declined":
      return `${actor} declined the league`;
    case "league.listing_changed":
      return listingChanged("the league", actor, item.changes);
    case "org.created":
    case "org.league_changed": {
      const c = (item.changes ?? []).find((x) => x.field === "league");
      const before = str(c?.before);
      const after = str(c?.after);
      if (before !== null && after !== null) {
        return `${actor} moved ${org} from ${before} to ${after}`;
      }
      if (after !== null) return `${actor} added ${org} to ${after}`;
      if (before !== null) return `${actor} took ${org} out of ${before}`;
      return `${actor} changed the league of ${org}`;
    }
    default:
      return `${actor} changed ${ctx.leagueName?.trim() ? ctx.leagueName.trim() : "the league"}`;
  }
}
